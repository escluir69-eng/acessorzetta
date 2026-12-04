import { describe, expect, it } from "vitest";
import { buildForecast, registeredInstallmentItems, simulateCardInvoices } from "../budgetForecast";
import type { AnnualExpenseRow } from "@/types/orion";

describe("simulação de faturas", () => {
  it("parcela 2/4 de 50 gera 3ª e 4ª nas duas faturas seguintes", () => {
    const items = registeredInstallmentItems("2026-12", [
      { id: "a", description: "TV", installmentCents: 5000, currentInstallment: 2, totalInstallments: 4 },
    ]);
    expect(items.map((i) => [i.period, i.installmentNumber])).toEqual([["2027-01", 3], ["2027-02", 4]]);
  });

  it("soma parcelas informadas com as compras já existentes na grade", () => {
    const grid: AnnualExpenseRow = {
      id: "cardgrid_c1_2027", year: 2027, creditor: "Cartão", category: "", dueDay: 10, months: {}, cardId: "c1",
      expenseSource: "card",
      invoiceItems: { "01": [{ id: "g-1", purchaseId: "g", description: "Mercado", category: "", purchaseDate: "2026-12-20", amountCents: 3000, installmentNumber: 1, totalInstallments: 1, period: "2027-01" }] },
    };
    const sim = simulateCardInvoices({
      card: { id: "c1", closingDay: 3, dueDay: 10 },
      currentPeriod: "2026-12",
      currentInvoiceCents: 120000,
      installments: [{ id: "a", description: "TV", installmentCents: 5000, currentInstallment: 2, totalInstallments: 4 }],
      gridRows: [grid],
      months: 4,
    });
    expect(sim.map((s) => s.totalCents)).toEqual([120000, 8000, 5000, 0]);
  });
});

describe("previsão com origem e destino", () => {
  it("entrada de contrato mostra o contrato como origem e despesa mostra o credor como destino", () => {
    const months = buildForecast({
      year: 2026,
      contracts: [{ id: "k", title: "Venda do carro", buyer: "João" } as never],
      revenueSources: [],
      revenueEntries: [{ id: "e", contractId: "k", installmentNumber: 3, title: "x", category: "", dueDate: "2026-03-10", expectedCents: 100000, receivedDate: null, receivedCents: null }],
      annualRows: [{ id: "r", year: 2026, creditor: "Aluguel", category: "Moradia", dueDay: 5, months: { "03": { expectedCents: 40000, paidCents: null, paidDate: null, isSettled: false } } }],
    });
    const mar = months[2]!;
    expect(mar.lines.find((l) => l.direction === "in")?.origin).toBe("Venda do carro · João");
    expect(mar.lines.find((l) => l.direction === "out")?.origin).toBe("Aluguel");
    expect(mar.balanceCents).toBe(60000);
  });
});
