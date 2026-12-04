import type {
  AnnualExpenseRow,
  CardInvoiceGridItem,
  CreditCardAccount,
  RevenueContract,
  RevenueEntry,
  RevenueSource,
} from "@/types/orion";
import { cardInvoiceDates } from "./cardGrid";

const pad = (n: number) => String(n).padStart(2, "0");
function shift(period: string, n: number): string {
  const [y = 1970, m = 1] = period.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

/** Uma linha da previsão: de onde vem (entrada) ou para onde vai (saída) o dinheiro. */
export type ForecastLine = {
  id: string;
  direction: "in" | "out";
  /** Tipo da origem/destino: contrato, fonte de receita, credor da grade, cartão. */
  originKind: "contract" | "source" | "revenue" | "expense" | "card";
  /** Nome da origem (entrada) ou destino (saída). */
  origin: string;
  label: string;
  amountCents: number;
  status: "realizado" | "previsto";
};

export type ForecastMonth = {
  period: string;
  lines: ForecastLine[];
  inCents: number;
  outCents: number;
  balanceCents: number;
};

export type ForecastInput = {
  year: number;
  revenueEntries: RevenueEntry[];
  revenueSources: RevenueSource[];
  contracts: RevenueContract[];
  annualRows: AnnualExpenseRow[];
};

/**
 * Previsão mês a mês unificando receitas (contratos, fontes, lançamentos)
 * e despesas (grade anual, inclusive linhas de cartão). Cada linha guarda a origem/destino.
 * Realizado usa o valor recebido/pago; previsto usa o esperado.
 */
export function buildForecast(input: ForecastInput): ForecastMonth[] {
  const contractById = new Map(input.contracts.map((c) => [c.id, c]));
  const sourceById = new Map(input.revenueSources.map((s) => [s.id, s]));
  const months: ForecastMonth[] = [];
  for (let i = 0; i < 12; i++) {
    const mm = pad(i + 1);
    const period = `${input.year}-${mm}`;
    const lines: ForecastLine[] = [];
    const entries = input.revenueEntries.filter((e) => e.dueDate.startsWith(period));
    for (const e of entries) {
      const contract = e.contractId ? contractById.get(e.contractId) : undefined;
      const source = e.sourceId ? sourceById.get(e.sourceId) : undefined;
      const received = e.receivedCents !== null && e.receivedCents !== undefined && !!e.receivedDate;
      lines.push({
        id: `rev-${e.id}`,
        direction: "in",
        originKind: contract ? "contract" : source ? "source" : "revenue",
        origin: contract ? `${contract.title} · ${contract.buyer}` : source ? source.title : e.title,
        label: contract && e.installmentNumber ? `Parcela ${e.installmentNumber}` : e.title,
        amountCents: Math.max(0, received ? (e.receivedCents ?? 0) : e.expectedCents),
        status: received ? "realizado" : "previsto",
      });
    }
    const usedSources = new Set(entries.map((e) => e.sourceId).filter(Boolean));
    for (const s of input.revenueSources) {
      if (!s.active || usedSources.has(s.id)) continue;
      const first = s.firstDue?.slice(0, 7);
      const applies = s.recurrence === "monthly" ? !first || first <= period : first === period;
      if (!applies) continue;
      lines.push({
        id: `src-${s.id}-${period}`,
        direction: "in",
        originKind: "source",
        origin: s.title,
        label: s.recurrence === "monthly" ? "Recorrente" : "Única",
        amountCents: Math.max(0, s.expectedCents),
        status: "previsto",
      });
    }
    for (const r of input.annualRows) {
      if (r.year !== input.year) continue;
      const cell = r.months[mm];
      if (!cell) continue;
      const paid = cell.isSettled || (cell.paidCents ?? 0) > 0;
      const amount = paid ? (cell.paidCents ?? cell.expectedCents ?? 0) : (cell.expectedCents ?? 0);
      if (amount <= 0) continue;
      const isCard = r.expenseSource === "card";
      lines.push({
        id: `exp-${r.id}-${mm}`,
        direction: "out",
        originKind: isCard ? "card" : "expense",
        origin: r.creditor,
        label: isCard ? `Fatura · ${(r.invoiceItems?.[mm] ?? []).length} compra(s)` : r.category,
        amountCents: amount,
        status: paid ? "realizado" : "previsto",
      });
    }
    const inCents = lines.filter((l) => l.direction === "in").reduce((s, l) => s + l.amountCents, 0);
    const outCents = lines.filter((l) => l.direction === "out").reduce((s, l) => s + l.amountCents, 0);
    months.push({ period, lines, inCents, outCents, balanceCents: inCents - outCents });
  }
  return months;
}

/** Compra parcelada já em andamento numa fatura informada pelo usuário. */
export type OpenInstallment = {
  id: string;
  description: string;
  installmentCents: number;
  /** Parcela que está na fatura atual (1-based). */
  currentInstallment: number;
  totalInstallments: number;
};

export type SimulatedInvoice = {
  period: string;
  closingDate: string;
  dueDate: string;
  /** Parcelas restantes das compras informadas na fatura cadastrada. */
  fromRegistered: CardInvoiceGridItem[];
  /** Compras já lançadas na grade anual para esta fatura. */
  fromGrid: CardInvoiceGridItem[];
  totalCents: number;
};

/**
 * Simula as faturas a partir da fatura atual cadastrada: no mês atual vale o total informado;
 * nos meses seguintes soma as parcelas restantes com o que já existe na grade, sem duplicar
 * itens cujo id já está na grade.
 */
export function simulateCardInvoices(input: {
  card: Pick<CreditCardAccount, "id" | "closingDay" | "dueDay">;
  currentPeriod: string;
  currentInvoiceCents: number;
  installments: OpenInstallment[];
  gridRows: AnnualExpenseRow[];
  months: number;
}): SimulatedInvoice[] {
  const registered = registeredInstallmentItems(input.currentPeriod, input.installments);
  const gridIds = new Set<string>();
  const gridByPeriod = new Map<string, CardInvoiceGridItem[]>();
  for (const r of input.gridRows) {
    if (r.cardId !== input.card.id) continue;
    for (const [mm, list] of Object.entries(r.invoiceItems ?? {})) {
      const p = `${r.year}-${mm}`;
      gridByPeriod.set(p, [...(gridByPeriod.get(p) ?? []), ...list]);
      for (const it of list) gridIds.add(it.id);
    }
  }
  const out: SimulatedInvoice[] = [];
  for (let i = 0; i < Math.max(1, input.months); i++) {
    const period = shift(input.currentPeriod, i);
    const dates = cardInvoiceDates(period, input.card.closingDay, input.card.dueDay);
    const fromRegistered = registered.filter((x) => x.period === period && !gridIds.has(x.id));
    const fromGrid = gridByPeriod.get(period) ?? [];
    const sum = (l: CardInvoiceGridItem[]) => l.reduce((s, x) => s + x.amountCents, 0);
    const totalCents = i === 0 ? Math.max(input.currentInvoiceCents, sum(fromGrid)) : sum(fromRegistered) + sum(fromGrid);
    out.push({ period, ...dates, fromRegistered: i === 0 ? [] : fromRegistered, fromGrid, totalCents });
  }
  return out;
}

/** Parcelas futuras (após a fatura atual) das compras informadas. */
export function registeredInstallmentItems(currentPeriod: string, installments: OpenInstallment[]): CardInvoiceGridItem[] {
  const items: CardInvoiceGridItem[] = [];
  for (const inst of installments) {
    const total = Math.max(1, Math.trunc(inst.totalInstallments));
    const cur = Math.min(total, Math.max(1, Math.trunc(inst.currentInstallment)));
    for (let n = cur + 1; n <= total; n++) {
      items.push({
        id: `${inst.id}-${n}`,
        purchaseId: inst.id,
        description: inst.description,
        category: "Cartão de crédito",
        purchaseDate: `${currentPeriod}-01`,
        amountCents: Math.max(0, Math.trunc(inst.installmentCents)),
        installmentNumber: n,
        totalInstallments: total,
        period: shift(currentPeriod, n - cur),
      });
    }
  }
  return items;
}
