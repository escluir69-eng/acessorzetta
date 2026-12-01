import { CreditCard } from "lucide-react";
import type { AnnualExpenseRow, CreditCardAccount } from "@/types/orion";
import { cardInvoiceDates } from "@/lib/domain/cardGrid";
import { formatBRL, formatDateBR } from "@/lib/domain/money";

type Props = {
  row: AnnualExpenseRow;
  monthKey: string;
  cards: CreditCardAccount[];
};

/** Fatura do cartão aberta a partir da célula (credor × mês) da grade anual. */
export function CardInvoicePanel({ row, monthKey, cards }: Props) {
  const card =
    cards.find((c) => c.id === row.cardId || c.sourceRecordId === row.cardId) ??
    cards.find((c) => c.linkedAnnualExpenseId === row.id);
  const period = `${row.year}-${monthKey}`;
  const items = [...(row.invoiceItems?.[monthKey] ?? [])].sort((a, b) =>
    a.purchaseDate.localeCompare(b.purchaseDate),
  );
  const total = items.reduce((s, i) => s + i.amountCents, 0);
  const dates = card ? cardInvoiceDates(period, card.closingDay, card.dueDay) : null;
  const limit = card ? (card.manualLimitCents ?? card.creditLimitCents) : 0;
  const used = card ? (card.manualUsedCents ?? Math.max(0, card.creditLimitCents - card.availableCents)) : 0;
  const available = Math.max(0, limit - used);
  const usedPct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return (
    <section aria-label="Fatura do cartão" className="space-y-3 rounded-lg border border-[#dce2e6] bg-[#f7f8fa] p-3 text-xs">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <CreditCard className="size-4 shrink-0 text-[#173d4a]" />
          <span className="truncate font-semibold text-[#0c1928]">
            Fatura {card ? `${card.institution} · ${card.name}` : row.creditor}
          </span>
        </div>
        <span className="tabular-nums text-sm font-bold text-[#0c1928]">{formatBRL(total)}</span>
      </div>

      {dates && (
        <div className="grid grid-cols-2 gap-2 text-[#52616a]">
          <div>Fechamento: <strong className="text-[#0c1928]">{formatDateBR(dates.closingDate)}</strong></div>
          <div>Vencimento: <strong className="text-[#0c1928]">{formatDateBR(dates.dueDate)}</strong></div>
        </div>
      )}

      {card && limit > 0 && (
        <div className="space-y-1">
          <div className="grid grid-cols-3 gap-2 text-[#52616a]">
            <div>Limite<br /><strong className="tabular-nums text-[#0c1928]">{formatBRL(limit)}</strong></div>
            <div>Utilizado<br /><strong className="tabular-nums text-[#0c1928]">{formatBRL(used)}</strong></div>
            <div>Disponível<br /><strong className="tabular-nums text-[#16a34a]">{formatBRL(available)}</strong></div>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#dce2e6]">
            <div className="h-full bg-[#b99555]" style={{ width: `${usedPct}%` }} />
          </div>
        </div>
      )}

      <div>
        <div className="mb-1 font-semibold text-[#0c1928]">Compras nesta fatura ({items.length})</div>
        {items.length === 0 ? (
          <p className="text-[#52616a]">Nenhuma compra lançada pelo Zetta nesta fatura.</p>
        ) : (
          <ul className="max-h-48 divide-y divide-[#e3e8eb] overflow-y-auto">
            {items.map((i) => (
              <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
                <span className="min-w-0">
                  <span className="block truncate text-[#0c1928]">{i.description}</span>
                  <span className="text-[#52616a]">
                    {formatDateBR(i.purchaseDate)} · {i.category}
                    {i.totalInstallments > 1 ? ` · Parcela ${i.installmentNumber}/${i.totalInstallments}` : " · À vista"}
                  </span>
                </span>
                <span className="tabular-nums font-semibold text-[#0c1928]">{formatBRL(i.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
