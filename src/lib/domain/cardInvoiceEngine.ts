import type {
  CardInvoiceItem,
  CardInvoiceParameters,
  CardInvoiceProjection,
  CardPurchaseRegistration,
  InvoiceReconciliationResult,
  SimulatedProvision,
} from "@/types/cardInvoice";
import { todayBR } from "@/lib/domain/money";

function parseYm(period: string): { year: number; month: number } {
  const [y, m] = period.split("-").map(Number);
  return { year: y || 1970, month: m || 1 };
}

function addMonths(period: string, n: number): string {
  const { year, month } = parseYm(period);
  const total = year * 12 + (month - 1) + n;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Calcula o período de referência (ano-mês de vencimento) de uma fatura com base
 * na data de compra e nos parâmetros do cartão (dia de fechamento e vencimento).
 *
 * Regra de corte: compras efetuadas no dia do corte ou após ele são alocadas
 * automaticamente para o ciclo subsequente.
 */
export function invoicePeriodForPurchase(
  purchaseDate: string,
  params: CardInvoiceParameters,
): string {
  const [y, m, d] = purchaseDate.split("-").map(Number);
  const purchase = new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));

  // A fatura do ciclo atual fecha em closingDay. Se a compra for no dia do corte
  // ou depois, ela já pertence ao próximo ciclo.
  const isAfterOrOnClosing = (d || 1) >= params.closingDay;

  // Período de referência = mês de vencimento da fatura.
  // Se o dia de vencimento for antes do dia de fechamento, a fatura que vence no
  // mês M fecha no mês M-1 (ex.: vencimento 10, fechamento 5: fatura de jan/26
  // fecha em 05/jan e vence em 10/jan).
  let refYear = purchase.getUTCFullYear();
  let refMonth = purchase.getUTCMonth() + 1;

  if (isAfterOrOnClosing) {
    // Compra no/after closing -> vai para o ciclo seguinte
    refMonth += 1;
    if (refMonth > 12) { refMonth = 1; refYear += 1; }
  }

  // Se a compra ocorre antes do fechamento, mas o vencimento da fatura de refMonth
  // já passou, a compra ainda pertence à fatura que vence em refMonth (já fechada
  // ou prestes a fechar). Ajuste simples: o período de referência é o mês em que
  // a compra "cai" na fatura.
  return `${refYear}-${String(refMonth).padStart(2, "0")}`;
}

/**
 * Calcula a data de fechamento e vencimento para um dado período de referência.
 */
export function invoiceDatesForPeriod(
  period: string,
  params: CardInvoiceParameters,
): { closingDate: string; dueDate: string } {
  const { year, month } = parseYm(period);

  // A fatura que vence em `period` fecha no mês anterior (ou mesmo mês se
  // vencimento >= fechamento). Modelagem padrão: fechamento ocorre no closingDay
  // do mês de referência quando vencimento >= fechamento, senão fecha no mês
  // anterior.
  let closingYear = year;
  let closingMonth = month;

  if (params.dueDay >= params.closingDay) {
    // Vencimento no mesmo mês ou depois do fechamento: fecha no mês de referência
    closingYear = year;
    closingMonth = month;
  } else {
    // Vencimento antes do fechamento: fecha no mês anterior
    closingMonth = month - 1;
    if (closingMonth < 1) { closingMonth = 12; closingYear -= 1; }
  }

  const closingDay = Math.min(params.closingDay, lastDayOfMonth(closingYear, closingMonth));
  const closingDate = `${closingYear}-${String(closingMonth).padStart(2, "0")}-${String(closingDay).padStart(2, "0")}`;
  const dueDay = Math.min(params.dueDay, lastDayOfMonth(year, month));
  const dueDate = `${year}-${String(month).padStart(2, "0")}-${String(dueDay).padStart(2, "0")}`;

  return { closingDate, dueDate };
}

/**
 * Gera as provisões simuladas de uma compra parcelada, distribuindo as parcelas
 * nos meses futuros dentro do credor do cartão.
 */
export function generateInstallmentProvisions(
  registration: CardPurchaseRegistration,
  params: CardInvoiceParameters,
): SimulatedProvision[] {
  const total = Math.max(1, Math.trunc(registration.installments));
  const amountCents = Math.max(0, Math.trunc(registration.amountCents));
  const perInstallment = total <= 1 ? amountCents : Math.floor(amountCents / total);
  const remainder = total <= 1 ? 0 : amountCents - perInstallment * (total - 1);

  const [pY, pM, pD] = registration.purchaseDate.split("-").map(Number);
  const anchorDate = new Date(Date.UTC(pY || 1970, (pM || 1) - 1, pD || 1));

  const provisions: SimulatedProvision[] = [];

  for (let i = 1; i <= total; i++) {
    const date = new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), anchorDate.getUTCDate()));
    date.setUTCMonth(date.getUTCMonth() + (i - 1));
    date.setUTCDate(Math.min(date.getUTCDate(), lastDayOfMonth(date.getUTCFullYear(), date.getUTCMonth() + 1)));

    const period = invoicePeriodForPurchase(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`, params);
    const { dueDate } = invoiceDatesForPeriod(period, params);

    provisions.push({
      period,
      dueDate,
      amountCents: i === total ? perInstallment + remainder : perInstallment,
      installmentNumber: i,
      totalInstallments: total,
    });
  }

  return provisions;
}

/**
 * Constrói a projeção da fatura de um cartão para um período, reunindo itens de
 * compra, provisões de parcelas, ajustes e estornos.
 */
export function buildCardInvoiceProjection(
  cardId: string,
  cardName: string,
  period: string,
  params: CardInvoiceParameters,
  items: CardInvoiceItem[],
): CardInvoiceProjection {
  const { closingDate, dueDate } = invoiceDatesForPeriod(period, params);

  const invoiceItems = items.filter((i) => i.period === period && i.cardId === cardId);
  const projectedCents = invoiceItems.reduce((s, i) => s + i.amountCents, 0);
  const settledCents = invoiceItems.filter((i) => i.isReconciled).reduce((s, i) => s + i.amountCents, 0);

  return {
    cardId,
    cardName,
    period,
    closingDate,
    dueDate,
    projectedCents,
    settledCents,
    openBalanceCents: projectedCents - settledCents,
    items: invoiceItems,
  };
}

/**
 * Registra uma compra (avista ou parcelada) criando os itens da fatura.
 * Retorna os itens criados e as provisões simuladas para meses futuros.
 */
export function registerCardPurchase(
  registration: CardPurchaseRegistration,
  params: CardInvoiceParameters,
): { items: CardInvoiceItem[]; provisions: SimulatedProvision[] } {
  const nowIso = new Date().toISOString();
  const items: CardInvoiceItem[] = [];
  const provisions = generateInstallmentProvisions(registration, params);

  const total = Math.max(1, Math.trunc(registration.installments));
  const amountCents = Math.max(0, Math.trunc(registration.amountCents));
  const perInstallment = total <= 1 ? amountCents : Math.floor(amountCents / total);
  const remainder = total <= 1 ? 0 : amountCents - perInstallment * (total - 1);

  for (let i = 1; i <= total; i++) {
    const period = provisions[i - 1]?.period ?? invoicePeriodForPurchase(registration.purchaseDate, params);
    items.push({
      id: `invitem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}-${i}`,
      description: registration.description,
      amountCents: i === total ? perInstallment + remainder : perInstallment,
      purchaseDate: registration.purchaseDate,
      installmentNumber: total > 1 ? i : undefined,
      totalInstallments: total > 1 ? total : undefined,
      period,
      source: total > 1 ? "installment_provision" : "purchase",
      linkedTransactionId: undefined,
      isReconciled: false,
      note: registration.note,
    });
  }

  return { items, provisions };
}

/**
 * Aplica um estorno (refund/chargeback) vinculado a uma fatura de cartão,
 * abatendo o saldo devedor do ciclo. Não é tratado como nova receita.
 */
export function applyRefundToInvoice(
  items: CardInvoiceItem[],
  refundAmountCents: number,
  description: string,
  period: string,
  linkedTransactionId?: string,
): CardInvoiceItem[] {
  const amount = Math.abs(Math.trunc(refundAmountCents));
  if (amount <= 0) return items;

  const nowIso = new Date().toISOString();
  const refundItem: CardInvoiceItem = {
    id: `invrefund-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    description: `ESTORNO: ${description}`,
    amountCents: -amount,
    purchaseDate: todayBR(),
    period,
    source: "refund",
    linkedTransactionId,
    isReconciled: false,
    note: "Estorno / chargeback vinculado à fatura do cartão",
  };

  return [...items, refundItem];
}

/**
 * Concilia a projeção simulada com a fatura oficial sincronizada do Pluggy,
 * calculando divergências de arredondamento, juros, IOF ou encargos.
 */
export function reconcileInvoiceWithOfficial(
  cardId: string,
  period: string,
  projection: CardInvoiceProjection,
  officialCents: number,
  matchedTransactions: Array<{ transactionId: string; itemId: string; amountCents: number }>,
  unmatchedTransactions: Array<{ transactionId: string; description: string; amountCents: number }>,
): InvoiceReconciliationResult {
  const projected = projection.projectedCents;
  const differenceCents = officialCents - projected;

  const adjustments: Array<{ description: string; amountCents: number; reason: string }> = [];

  if (differenceCents !== 0) {
    adjustments.push({
      description: `Ajuste conciliação fatura ${period}`,
      amountCents: differenceCents,
      reason:
        differenceCents > 0
          ? "Encargos, juros ou IOF identificados na fatura oficial não previstos na projeção."
          : "Diferença a favor (crédito) identificada na fatura oficial vs projeção.",
    });
  }

  return {
    cardId,
    period,
    projectedCents: projected,
    officialCents: Math.max(0, officialCents),
    differenceCents,
    matchedItems: matchedTransactions,
    unmatchedTransactions,
    adjustments,
  };
}
