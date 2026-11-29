import type { AnnualCellState, AnnualExpenseRow, CardInvoiceGridItem } from "@/types/orion";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDay(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shift(year: number, month: number, n: number): { year: number; month: number } {
  const t = year * 12 + (month - 1) + n;
  return { year: Math.floor(t / 12), month: (t % 12) + 1 };
}

/**
 * Fatura (mês de vencimento) em que uma compra cai.
 * A compra feita no dia do fechamento ou depois vai para o fechamento seguinte;
 * o vencimento é o primeiro dia de vencimento após esse fechamento.
 */
export function cardInvoiceForPurchase(
  purchaseDate: string,
  closingDay: number,
  dueDay: number,
): { period: string; closingDate: string; dueDate: string } {
  const [y = 1970, m = 1, d = 1] = purchaseDate.split("-").map(Number);
  const closing = d < closingDay ? { year: y, month: m } : shift(y, m, 1);
  const due = dueDay > closingDay ? closing : shift(closing.year, closing.month, 1);
  const cDay = Math.min(closingDay, lastDay(closing.year, closing.month));
  const dDay = Math.min(dueDay, lastDay(due.year, due.month));
  return {
    period: `${due.year}-${pad(due.month)}`,
    closingDate: `${closing.year}-${pad(closing.month)}-${pad(cDay)}`,
    dueDate: `${due.year}-${pad(due.month)}-${pad(dDay)}`,
  };
}

/** Datas de fechamento/vencimento de uma fatura identificada pelo mês de vencimento. */
export function cardInvoiceDates(
  period: string,
  closingDay: number,
  dueDay: number,
): { closingDate: string; dueDate: string } {
  const [y = 1970, m = 1] = period.split("-").map(Number);
  const closing = dueDay > closingDay ? { year: y, month: m } : shift(y, m, -1);
  return {
    closingDate: `${closing.year}-${pad(closing.month)}-${pad(Math.min(closingDay, lastDay(closing.year, closing.month)))}`,
    dueDate: `${y}-${pad(m)}-${pad(Math.min(dueDay, lastDay(y, m)))}`,
  };
}

export type CardPurchaseInput = {
  purchaseId: string;
  description: string;
  category: string;
  amountCents: number;
  purchaseDate: string;
  installments: number;
  closingDay: number;
  dueDay: number;
};

/** Divide a compra em parcelas (centavos exatos, ajuste na última) e as distribui pelas faturas. */
export function planCardPurchase(input: CardPurchaseInput): CardInvoiceGridItem[] {
  const total = Math.max(1, Math.trunc(input.installments));
  const amount = Math.max(0, Math.trunc(input.amountCents));
  const each = Math.floor(amount / total);
  const first = cardInvoiceForPurchase(input.purchaseDate, input.closingDay, input.dueDay);
  const [fy = 1970, fm = 1] = first.period.split("-").map(Number);
  const items: CardInvoiceGridItem[] = [];
  for (let i = 1; i <= total; i++) {
    const p = shift(fy, fm, i - 1);
    items.push({
      id: `${input.purchaseId}-${i}`,
      purchaseId: input.purchaseId,
      description: input.description,
      category: input.category,
      purchaseDate: input.purchaseDate,
      amountCents: i === total ? amount - each * (total - 1) : each,
      installmentNumber: i,
      totalInstallments: total,
      period: `${p.year}-${pad(p.month)}`,
    });
  }
  return items;
}

/**
 * Acrescenta itens à linha anual do cartão (sem duplicar pelo id) e recalcula o
 * previsto de cada mês afetado como a soma das compras daquela fatura.
 */
export function mergeCardItemsIntoRow(
  row: Pick<AnnualExpenseRow, "year" | "months" | "invoiceItems">,
  items: CardInvoiceGridItem[],
): { months: Record<string, AnnualCellState>; invoiceItems: Record<string, CardInvoiceGridItem[]> } {
  const months: Record<string, AnnualCellState> = { ...row.months };
  const invoiceItems: Record<string, CardInvoiceGridItem[]> = { ...(row.invoiceItems ?? {}) };
  const touched = new Set<string>();
  for (const item of items) {
    if (Number(item.period.slice(0, 4)) !== row.year) continue;
    const mm = item.period.slice(5, 7);
    const list = (invoiceItems[mm] ?? []).filter((x) => x.id !== item.id);
    list.push(item);
    invoiceItems[mm] = list;
    touched.add(mm);
  }
  for (const mm of touched) {
    const sum = (invoiceItems[mm] ?? []).reduce((s, x) => s + x.amountCents, 0);
    const prev = months[mm] ?? { expectedCents: 0, paidCents: null, paidDate: null, isSettled: false };
    months[mm] = { ...prev, expectedCents: sum };
  }
  return { months, invoiceItems };
}

export function cardGridRowId(cardId: string, year: number): string {
  return `cardgrid_${cardId}_${year}`.replace(/[^A-Za-z0-9_-]/g, "_");
}
