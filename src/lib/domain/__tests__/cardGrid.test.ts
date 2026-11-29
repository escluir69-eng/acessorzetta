import { describe, expect, it } from "vitest";
import { cardInvoiceForPurchase, mergeCardItemsIntoRow, planCardPurchase } from "@/lib/domain/cardGrid";

const base = { purchaseId: "p1", description: "Loja", category: "Compras", amountCents: 20000, installments: 4, purchaseDate: "2026-11-29" };

describe("compras no cartão na grade anual", () => {
  it("fechamento hoje: parcelas de janeiro a abril", () => {
    const items = planCardPurchase({ ...base, closingDay: 29, dueDay: 8 });
    expect(items.map((i) => i.period)).toEqual(["2027-01", "2027-02", "2027-03", "2027-04"]);
    expect(items.every((i) => i.amountCents === 5000)).toBe(true);
  });
  it("fechamento daqui a 5 dias: parcelas de dezembro a março", () => {
    const items = planCardPurchase({ ...base, closingDay: 4, dueDay: 11 });
    expect(items.map((i) => i.period)).toEqual(["2026-12", "2027-01", "2027-02", "2027-03"]);
  });
  it("vencimento antes do fechamento cai no mês seguinte ao fechamento", () => {
    expect(cardInvoiceForPurchase("2026-11-10", 25, 5).period).toBe("2026-12");
  });
  it("compras se acumulam na mesma fatura sem duplicar", () => {
    const row = { year: 2026, months: {}, invoiceItems: {} };
    const a = planCardPurchase({ ...base, installments: 1, closingDay: 4, dueDay: 11 });
    const b = planCardPurchase({ ...base, purchaseId: "p2", amountCents: 3000, installments: 1, closingDay: 4, dueDay: 11 });
    const once = mergeCardItemsIntoRow(row, a);
    const twice = mergeCardItemsIntoRow({ year: 2026, ...once }, [...a, ...b]);
    expect(twice.months["12"]?.expectedCents).toBe(23000);
    expect(twice.invoiceItems["12"]).toHaveLength(2);
  });
  it("divide em centavos exatos com ajuste na última parcela", () => {
    const items = planCardPurchase({ ...base, amountCents: 10000, installments: 3, closingDay: 4, dueDay: 11 });
    expect(items.map((i) => i.amountCents)).toEqual([3333, 3333, 3334]);
  });
});
