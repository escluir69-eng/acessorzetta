export type CardInvoiceItemSource = "purchase" | "installment_provision" | "adjustment" | "refund";

export type CardInvoiceItem = {
  id: string;
  description: string;
  amountCents: number; // positivo = débito na fatura, negativo = estorno/estorno
  purchaseDate: string; // YYYY-MM-DD data da compra/lançamento
  installmentNumber?: number; // nº da parcela (1-based)
  totalInstallments?: number; // total de parcelas
  period: string; // YYYY-MM da fatura a que pertence
  source: CardInvoiceItemSource;
  linkedTransactionId?: string; // id da transação Pluggy ou interna
  isReconciled: boolean;
  note?: string;
  cardId?: string;
};

export type CardInvoiceProjection = {
  cardId: string;
  cardName: string;
  period: string; // YYYY-MM referência da fatura (mês de vencimento)
  closingDate: string; // YYYY-MM-DD data de fechamento da fatura
  dueDate: string; // YYYY-MM-DD data de vencimento
  projectedCents: number; // total projetado da fatura
  settledCents: number; // total pago/quitado
  openBalanceCents: number; // saldo em aberto
  items: CardInvoiceItem[];
};

export type CardInvoiceParameters = {
  cardId: string;
  cardName: string;
  closingDay: number; // dia de corte (1-31)
  dueDay: number; // dia de vencimento (1-31)
};

export type SimulatedProvision = {
  period: string; // YYYY-MM
  dueDate: string;
  amountCents: number;
  installmentNumber: number;
  totalInstallments: number;
};

export type CardPurchaseRegistration = {
  cardId: string;
  description: string;
  amountCents: number;
  purchaseDate: string; // YYYY-MM-DD
  installments: number; // 1 = à vista
  category?: string;
  note?: string;
};

export type InvoiceReconciliationResult = {
  cardId: string;
  period: string;
  projectedCents: number;
  officialCents: number;
  differenceCents: number;
  matchedItems: Array<{ itemId: string; transactionId: string; amountCents: number }>;
  unmatchedTransactions: Array<{ transactionId: string; description: string; amountCents: number }>;
  adjustments: Array<{ description: string; amountCents: number; reason: string }>;
};
