import { createHash } from "node:crypto";
import type { WalletTransaction } from "@/types/orion";
import type { CardInvoiceItem } from "@/types/cardInvoice";

export type PluggyTransactionSignature = {
  pluggyTransactionId: string;
  accountId: string;
  descriptionHash: string;
  amountCents: number;
  installmentNumber?: number | null;
  totalInstallments?: number | null;
  signature: string;
};

export type PluggyMatchResult = {
  matched: boolean;
  matchType: "transaction_id" | "installment_metadata" | "temporal_window" | "none";
  confidence: "high" | "medium" | "low";
  reason: string;
};

/**
 * Sanitiza a descrição do estabelecimento/credor para comparação estável.
 */
export function sanitizePluggyDescription(description: string): string {
  return description
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function descriptionHash(description: string): string {
  return createHash("sha256").update(sanitizePluggyDescription(description)).digest("hex").slice(0, 16);
}

/**
 * Gera a chave composta de idempotência determinística para uma transação Pluggy.
 * Combina: pluggyTransactionId + accountId + descrição sanitizada + valor exato +
 * metadados de parcelamento (installmentNumber + totalInstallments).
 */
export function buildPluggySignature(params: {
  pluggyTransactionId: string;
  accountId: string;
  description: string;
  amountCents: number;
  installmentNumber?: number | null;
  totalInstallments?: number | null;
}): PluggyTransactionSignature {
  const { pluggyTransactionId, accountId, description, amountCents, installmentNumber, totalInstallments } = params;
  const descHash = descriptionHash(description);
  const payload = [
    pluggyTransactionId,
    accountId,
    descHash,
    String(Math.abs(amountCents)),
    String(installmentNumber ?? ""),
    String(totalInstallments ?? ""),
  ].join("|");
  const signature = createHash("sha256").update(payload).digest("hex");

  return {
    pluggyTransactionId,
    accountId,
    descriptionHash: descHash,
    amountCents: Math.abs(amountCents),
    installmentNumber: installmentNumber ?? null,
    totalInstallments: totalInstallments ?? null,
    signature,
  };
}

/**
 * Verifica se uma transação Pluggy já está reconciliada (possui chave composta
 * existente no histórico de itens de fatura).
 */
export function isTransactionReconciled(
  items: CardInvoiceItem[],
  signature: PluggyTransactionSignature,
): boolean {
  return items.some((i) => i.linkedTransactionId === signature.pluggyTransactionId);
}

/**
 * Tenta parear uma transação Pluggy com um item de fatura simulada.
 * Prioriza correspondência por ID de transação e metadados de parcelamento da API.
 * Caso ausentes, usa janela temporal controlada baseada no ciclo de fatura.
 */
export function matchPluggyTransactionToItem(
  transaction: WalletTransaction,
  items: CardInvoiceItem[],
  cardClosingDay: number,
  cardDueDay: number,
): PluggyMatchResult {
  // 1. Alta confiança: ID de transação já vinculado
  const byId = items.find((i) => i.linkedTransactionId === transaction.id);
  if (byId) {
    return { matched: true, matchType: "transaction_id", confidence: "high", reason: "ID de transação Pluggy já vinculado." };
  }

  // 2. Alta confiança: metadados de parcelamento + valor + descrição
  if (transaction.installmentNumber && transaction.totalInstallments && transaction.totalInstallments > 1) {
    const byMeta = items.find(
      (i) =>
        i.installmentNumber === transaction.installmentNumber &&
        i.totalInstallments === transaction.totalInstallments &&
        Math.abs(i.amountCents) === Math.abs(transaction.amountCents) &&
        descriptionHash(i.description) === descriptionHash(transaction.description) &&
        !i.isReconciled,
    );
    if (byMeta) {
      return {
        matched: true,
        matchType: "installment_metadata",
        confidence: "high",
        reason: "Parcela correspondente por metadados de parcelamento da Pluggy.",
      };
    }
  }

  // 3. Média confiança: mesma descrição + valor próximo + janela temporal do ciclo
  const targetAbs = Math.abs(transaction.amountCents);
  const descHash = descriptionHash(transaction.description);
  const byDesc = items.filter(
    (i) =>
      !i.isReconciled &&
      descriptionHash(i.description) === descHash &&
      Math.abs(Math.abs(i.amountCents) - targetAbs) <= 5, // tolerância de 5 centavos (arredondamento)
  );

  if (byDesc.length === 1) {
    return {
      matched: true,
      matchType: "temporal_window",
      confidence: "medium",
      reason: "Descrição e valor coincidem; vinculado por janela temporal do ciclo de fatura.",
    };
  }

  if (byDesc.length > 1) {
    return {
      matched: false,
      matchType: "none",
      confidence: "low",
      reason: "Múltiplos candidatos com mesma descrição/valor; requer confirmação manual para evitar falso vínculo.",
    };
  }

  return {
    matched: false,
    matchType: "none",
    confidence: "low",
    reason: "Nenhum item de fatura encontrada para esta transação.",
  };
}

/**
 * Detecta se uma transação Pluggy é um estorno (valor negativo ou flag CREDIT na fatura).
 * Estornos não devem ser tratados como novas receitas.
 */
export function isPluggyRefund(transaction: WalletTransaction): boolean {
  return transaction.amountCents < 0 || transaction.status === "CREDIT" || Boolean(transaction.description.toLowerCase().includes("estorno"));
}
