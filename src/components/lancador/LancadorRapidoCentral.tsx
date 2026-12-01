"use client";

import { useCallback, useMemo, useState } from "react";
import { Barcode, CarFront, FileText, Fuel, ImagePlus, Plus, Receipt, ScanText } from "lucide-react";
import { toast } from "sonner";
import { parseFiscalInput, parseAccessKey44 } from "@/lib/fiscalDocuments";
import { parseNfeXml } from "@/lib/fiscalDocuments";
import { useOrion } from "@/store/orionContext";
import type { FiscalDocType, FiscalReceipt } from "@/lib/receiptAnalysis";
import type { GarageFuelType } from "@/types/orion";
import { FiscalQrScannerModal } from "@/components/FiscalQrScannerModal";
import { formatBRL, formatDateBR, parseBRL, todayBR } from "@/lib/domain/money";
import { EXPENSE_CATEGORIES } from "@/lib/domain/contracts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type LancadorTab = "anual" | "avulso" | "nota";

type FuelAnnotation = {
  vehicleId: string;
  vehicleName: string;
  odometer: number;
  fuelType: GarageFuelType;
  quantityLiters: number;
  unitPriceCents: number;
  stationName: string;
};

export function LancadorRapidoCentral() {
  const {
    state,
    addQuickMovement,
    addCardPurchase,
    updateAnnualCell,
    addGarageFueling,
    saveFiscalReceipt,
  } = useOrion();

  const today = todayBR();
  const [activeTab, setActiveTab] = useState<LancadorTab>("anual");

  /* ======================== ABA ANUAL ======================== */
  const [annualTitle, setAnnualTitle] = useState("");
  const [annualCategory, setAnnualCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [annualAmount, setAnnualAmount] = useState("");
  const [annualDate, setAnnualDate] = useState(today);
  const [annualAccountId, setAnnualAccountId] = useState(state.banks[0]?.id ?? "");
  const [annualSettled, setAnnualSettled] = useState(true);
  const [annualProcessing, setAnnualProcessing] = useState(false);

  /* ======================== COMPRA NO CARTÃO ======================== */
  const [cpTitle, setCpTitle] = useState("");
  const [cpCategory, setCpCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [cpAmount, setCpAmount] = useState("");
  const [cpDate, setCpDate] = useState(today);
  const [cpCardId, setCpCardId] = useState(state.cards[0]?.id ?? "");
  const [cpInstallments, setCpInstallments] = useState("1");
  const [cpProcessing, setCpProcessing] = useState(false);

  /* ======================== ABA AVULSO ======================== */
  const [avulsoTitle, setAvulsoTitle] = useState("");
  const [avulsoCategory, setAvulsoCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [avulsoAmount, setAvulsoAmount] = useState("");
  const [avulsoDate, setAvulsoDate] = useState(today);
  const [avulsoAccountId, setAvulsoAccountId] = useState(state.banks[0]?.id ?? "");
  const [avulsoSettled, setAvulsoSettled] = useState(true);
  const [avulsoProcessing, setAvulsoProcessing] = useState(false);

  /* ======================== ABA NOTA FISCAL ======================== */
  const [scannerOpen, setScannerOpen] = useState(false);
  const [fiscalParsed, setFiscalParsed] = useState<{
    docType: FiscalDocType;
    store: string;
    cnpj: string;
    totalCents: number;
    issuedAt: string;
    accessKey: string;
    paymentMethod: string;
    isFuel: boolean;
    items: Array<{ description: string; totalCents: number; quantity: number; unit: string }>;
  } | null>(null);
  const [fiscalProcessing, setFiscalProcessing] = useState(false);
  const [fuelStep, setFuelStep] = useState<"none" | "select_vehicle" | "fill_data" | "confirm">("none");
  const [selectedVehicleForFuel, setSelectedVehicleForFuel] = useState("");
  const [fuelOdometer, setFuelOdometer] = useState("");
  const [fuelLiters, setFuelLiters] = useState("");
  const [fuelUnitPrice, setFuelUnitPrice] = useState("");
  const [fuelStation, setFuelStation] = useState("");
  const [fuelAnnotation, setFuelAnnotation] = useState<FuelAnnotation | null>(null);

  /* ======================== Helpers ======================== */
  const bankOptions = useMemo(
    () => state.banks.map((b) => ({ id: b.id, label: `${b.institution} · ${b.name}` })),
    [state.banks],
  );
  const vehicleOptions = useMemo(
    () => state.vehicles.map((v) => ({ id: v.id, label: `${v.name} — ${v.plate}` })),
    [state.vehicles],
  );

  const isFuelReceipt = useMemo(() => {
    if (!fiscalParsed) return false;
    const text = `${fiscalParsed.store} ${fiscalParsed.items.map((i) => i.description).join(" ")}`.toLowerCase();
    const fuelKw = ["posto", "combustível", "combustivel", "gasolina", "etanol", "diesel", "gnv"];
    return fuelKw.some((kw) => text.includes(kw));
  }, [fiscalParsed]);

  function resetFiscalFlow() {
    setScannerOpen(false);
    setFiscalParsed(null);
    setFuelStep("none");
    setSelectedVehicleForFuel("");
    setFuelOdometer("");
    setFuelLiters("");
    setFuelUnitPrice("");
    setFuelStation("");
    setFuelAnnotation(null);
  }

  /* ======================== ABA ANUAL ======================== */
  const handleAnnualSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseBRL(annualAmount);
    if (!annualTitle.trim() || !cents || cents <= 0) {
      toast.error("Informe descrição e valor válido.");
      return;
    }
    setAnnualProcessing(true);
    try {
      const monthKey = annualDate.slice(5, 7);
      const year = Number(annualDate.slice(0, 4));
      const row = state.annualExpenses.find((r) => r.creditor === annualTitle.trim() && r.year === year);

      if (row) {
        await updateAnnualCell(row.id, monthKey, {
          expectedCents: row.months[monthKey]?.expectedCents ?? cents,
          paidCents: annualSettled ? cents : null,
          paidDate: annualSettled ? annualDate : null,
          isSettled: annualSettled,
          note: `Baixa rápida · ${annualCategory}`,
        });
        toast.success(`Baixa lançada na grade anual de ${annualTitle.trim()}.`);
      } else {
        await addQuickMovement({
          kind: "expense",
          title: annualTitle.trim(),
          category: annualCategory,
          amountCents: cents,
          date: annualDate,
          accountId: annualAccountId || undefined,
          settled: annualSettled,
        });
        toast.success("Lançamento avulso registrado (não encontrado na grade anual).");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao lançar baixa anual.");
    } finally {
      setAnnualProcessing(false);
    }
  }, [annualTitle, annualCategory, annualAmount, annualDate, annualAccountId, annualSettled, state.annualExpenses, updateAnnualCell, addQuickMovement]);

  const handleCardPurchase = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseBRL(cpAmount);
    const n = Math.trunc(Number(cpInstallments));
    const cardId = cpCardId || state.cards[0]?.id || "";
    if (!cpTitle.trim() || !cents || cents <= 0 || !cardId || !Number.isFinite(n) || n < 1 || n > 48) {
      toast.error("Informe descrição, valor, cartão e de 1 a 48 parcelas.");
      return;
    }
    setCpProcessing(true);
    try {
      const items = await addCardPurchase({
        cardId,
        description: cpTitle.trim(),
        category: cpCategory,
        amountCents: cents,
        purchaseDate: cpDate,
        installments: n,
      });
      const first = items[0]?.period ?? "";
      const last = items[items.length - 1]?.period ?? "";
      toast.success(
        `${n}x de ${formatBRL(items[0]?.amountCents ?? cents)} lançadas na fatura do cartão (${first.slice(5)}/${first.slice(0, 4)}${n > 1 ? ` a ${last.slice(5)}/${last.slice(0, 4)}` : ""}).`,
      );
      setCpTitle("");
      setCpAmount("");
      setCpInstallments("1");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao lançar compra no cartão.");
    } finally {
      setCpProcessing(false);
    }
  }, [cpTitle, cpCategory, cpAmount, cpDate, cpCardId, cpInstallments, state.cards, addCardPurchase]);

  /* ======================== ABA AVULSO ======================== */
  const handleAvulsoSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseBRL(avulsoAmount);
    if (!avulsoTitle.trim() || !cents || cents <= 0) {
      toast.error("Informe descrição e valor válido.");
      return;
    }
    setAvulsoProcessing(true);
    try {
      await addQuickMovement({
        kind: "expense",
        title: avulsoTitle.trim(),
        category: avulsoCategory,
        amountCents: cents,
        date: avulsoDate,
        accountId: avulsoAccountId || undefined,
        settled: avulsoSettled,
      });
      toast.success("Lançamento avulso registrado no Livro Razão / Fluxo de Caixa.");
      setAvulsoTitle("");
      setAvulsoAmount("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao registrar lançamento avulso.");
    } finally {
      setAvulsoProcessing(false);
    }
  }, [avulsoTitle, avulsoCategory, avulsoAmount, avulsoDate, avulsoAccountId, avulsoSettled, addQuickMovement]);

  /* ======================== ABA NOTA FISCAL ======================== */
  const handleFiscalDecoded = useCallback((rawValue: string) => {
    try {
      const parsed = parseFiscalInput(rawValue);
      const accessKey = parsed.accessKey;
      const keyInfo = accessKey ? parseAccessKey44(accessKey) : null;
      if (!keyInfo?.valid) {
        toast.error("Chave de acesso inválida. Confira os 44 dígitos.");
        return;
      }
      setFiscalParsed({
        docType: parsed.docType,
        store: keyInfo.formattedCnpj || "Estabelecimento",
        cnpj: keyInfo.formattedCnpj,
        totalCents: 0,
        issuedAt: keyInfo.yearMonth ? `${keyInfo.yearMonth}-01` : today,
        accessKey: keyInfo.accessKey,
        paymentMethod: "Não informado",
        isFuel: false,
        items: [],
      });
      toast.success("Chave de acesso identificada. Confirme os dados antes de lançar.");
    } catch {
      toast.error("Não foi possível identificar a chave informada.");
    }
  }, [today]);

  const handleFileSelected = useCallback(
    async (file: File, detectedQrText?: string) => {
      setFiscalProcessing(true);
      try {
        const name = file.name.toLowerCase();
        if (name.endsWith(".xml")) {
          const text = await file.text();
          const parsed = parseNfeXml(text);
          setFiscalParsed({
            docType: parsed.docType,
            store: parsed.store,
            cnpj: parsed.cnpj,
            totalCents: parsed.totalCents,
            issuedAt: parsed.issuedAt,
            accessKey: parsed.accessKey,
            paymentMethod: parsed.paymentMethod,
            isFuel: /posto|combust[ií]vel|gasolina|etanol|diesel/i.test(
              `${parsed.store} ${parsed.items.map((i) => i.description).join(" ")}`,
            ),
            items: parsed.items.map((i) => ({
              description: i.description,
              totalCents: i.totalCents,
              quantity: i.quantity,
              unit: i.unit,
            })),
          });
          toast.success("Nota fiscal XML lida com sucesso.");
        } else if (detectedQrText) {
          const parsed = parseFiscalInput(detectedQrText);
          setFiscalParsed({
            docType: parsed.docType,
            store: parsed.cnpj || "Estabelecimento",
            cnpj: parsed.cnpj,
            totalCents: 0,
            issuedAt: today,
            accessKey: parsed.accessKey,
            paymentMethod: "Não informado",
            isFuel: false,
            items: [],
          });
          toast.success("QR Code lido da imagem. Informe o valor manualmente.");
        } else {
          toast.warning("Arquivo anexado. Use leitura de chave ou preencha os dados manualmente.");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao ler arquivo fiscal.");
      } finally {
        setFiscalProcessing(false);
      }
    },
    [today],
  );

  const handleManualKey = useCallback((rawValue: string) => {
    handleFiscalDecoded(rawValue);
  }, [handleFiscalDecoded]);

  const handleConfirmFuelAnnotation = useCallback(() => {
    if (!fiscalParsed) return;
    const vehicle = state.vehicles.find((v) => v.id === selectedVehicleForFuel);
    if (!vehicle) {
      toast.error("Selecione um veículo.");
      return;
    }
    const od = parseBRL(fuelOdometer);
    const lit = parseBRL(fuelLiters);
    const price = parseBRL(fuelUnitPrice);
    if (!od || !lit || !price) {
      toast.error("Informe hodômetro, litros e preço unitário.");
      return;
    }
    setFuelAnnotation({
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      odometer: od,
      fuelType: vehicle.fuelType || "GASOLINA",
      quantityLiters: lit,
      unitPriceCents: price,
      stationName: fuelStation.trim() || fiscalParsed.store,
    });
    setFuelStep("confirm");
  }, [fiscalParsed, selectedVehicleForFuel, fuelOdometer, fuelLiters, fuelUnitPrice, fuelStation, state.vehicles]);

  const handleLaunchFiscal = useCallback(async () => {
    if (!fiscalParsed) return;
    setFiscalProcessing(true);
    try {
      const amountCents = fiscalParsed.totalCents > 0 ? fiscalParsed.totalCents : 0;
      if (!amountCents || amountCents <= 0) {
        toast.error("Informe um valor válido para a nota.");
        return;
      }

      let receiptId = "";
      if (fiscalParsed.accessKey) {
        receiptId = await saveFiscalReceipt({
          id: `nf-${fiscalParsed.accessKey}`,
          docType: fiscalParsed.docType,
          store: fiscalParsed.store,
          cnpj: fiscalParsed.cnpj,
          issuedAt: fiscalParsed.issuedAt,
          accessKey: fiscalParsed.accessKey,
          totalCents: amountCents,
          paymentMethod: fiscalParsed.paymentMethod,
          items: fiscalParsed.items.map((i) => ({
            description: i.description,
            quantity: i.quantity,
            unit: i.unit,
            unitPriceCents: Math.round(i.totalCents / Math.max(1, i.quantity)),
            totalCents: i.totalCents,
          })),
          sourceOrigin: "manual",
        } as FiscalReceipt);
      }

      // Se for combustível e houver anotação, despacha para a Garagem
      if (isFuelReceipt && fuelAnnotation) {
        await addGarageFueling({
          vehicleId: fuelAnnotation.vehicleId,
          date: today,
          odometer: fuelAnnotation.odometer,
          fuelType: fuelAnnotation.fuelType,
          quantity: fuelAnnotation.quantityLiters,
          unitPrice: fuelAnnotation.unitPriceCents / 100,
          totalCost: amountCents / 100,
          fullTank: true,
          stationName: fuelAnnotation.stationName,
          nfceKey: fiscalParsed.accessKey,
          notes: `NF-e vinculada · ${fiscalParsed.store}`,
        });
        toast.success("Abastecimento registrado na Garagem e vinculado à nota fiscal.");
      }

      // Registra despesa no financeiro (lançamento avulso vinculado à nota)
      await addQuickMovement({
        kind: "expense",
        title: fiscalParsed.store,
        category: isFuelReceipt ? "Transporte" : EXPENSE_CATEGORIES[0],
        amountCents,
        date: today,
        settled: true,
        note: `Nota fiscal ${fiscalParsed.accessKey.slice(-8)} · ${fiscalParsed.paymentMethod}`,
      });

      toast.success("Nota fiscal lançada no financeiro.");
      resetFiscalFlow();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao lançar nota fiscal.");
    } finally {
      setFiscalProcessing(false);
    }
  }, [fiscalParsed, isFuelReceipt, fuelAnnotation, today, saveFiscalReceipt, addGarageFueling, addQuickMovement]);

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button className="w-full" variant="default">
          <Plus size={18} width={18} height={18} />
          Lançamento Rápido
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full max-w-[720px] p-0">
        <SheetHeader className="pb-2">
          <SheetTitle className="text-base font-semibold">Lançamento Rápido Central</SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Baixe previsões anuais, registre lançamentos avulsos ou importe notas fiscais.
          </SheetDescription>
        </SheetHeader>
        <Card className="border-none bg-transparent p-0 shadow-none">
          <CardContent className="p-0 pt-4">
            <Tabs
              value={activeTab}
              onValueChange={(value) => setActiveTab(value as LancadorTab)}
              className="border-b"
            >
              <TabsList className="grid w-full grid-cols-3 border-b bg-background">
                <TabsTrigger value="anual" className="h-10 px-2 text-xs font-medium">
                  <Barcode size={14} width={14} height={14} /> Baixa Anual
                </TabsTrigger>
                <TabsTrigger value="avulso" className="h-10 px-2 text-xs font-medium">
                  <Receipt size={14} width={14} height={14} /> Lançamento Avulso
                </TabsTrigger>
                <TabsTrigger value="nota" className="h-10 px-2 text-xs font-medium">
                  <FileText size={14} width={14} height={14} /> Nota Fiscal
                </TabsTrigger>
              </TabsList>

            {/* ===== ABA ANUAL ===== */}
            <TabsContent value="anual" className="mt-4 space-y-4">
              <Card className="border rounded-xl bg-card">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Compra no cartão</CardTitle>
                  <CardDescription className="text-xs text-muted-foreground">
                    Entra na linha do cartão na grade anual, com as parcelas distribuídas pelas faturas conforme o dia de fechamento.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  {state.cards.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Cadastre um cartão na Carteira para lançar compras.</p>
                  ) : (
                    <form onSubmit={handleCardPurchase} className="grid gap-4 sm:grid-cols-3">
                      <div className="flex flex-col gap-1 sm:col-span-2">
                        <Label htmlFor="cp-desc" className="text-xs">Descrição da compra</Label>
                        <Input id="cp-desc" value={cpTitle} onChange={(e) => setCpTitle(e.target.value)} placeholder="Ex.: Loja de eletrônicos" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label className="text-xs">Categoria</Label>
                        <Select value={cpCategory} onValueChange={setCpCategory}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {EXPENSE_CATEGORIES.map((c) => (
                              <SelectItem key={c} value={c}>{c}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="cp-amount" className="text-xs">Valor total (R$)</Label>
                        <Input id="cp-amount" value={cpAmount} onChange={(e) => setCpAmount(e.target.value)} placeholder="0,00" className="tabular-nums" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="cp-inst" className="text-xs">Parcelas</Label>
                        <Input id="cp-inst" type="number" min={1} max={48} value={cpInstallments} onChange={(e) => setCpInstallments(e.target.value)} />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="cp-date" className="text-xs">Data da compra</Label>
                        <Input id="cp-date" type="date" value={cpDate} onChange={(e) => setCpDate(e.target.value)} />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-3">
                        <Label className="text-xs">Cartão</Label>
                        <Select value={cpCardId || state.cards[0]?.id} onValueChange={setCpCardId}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {state.cards.map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                {c.institution} · {c.name} (fecha dia {c.closingDay}, vence dia {c.dueDay})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button type="submit" className="sm:col-span-3" disabled={cpProcessing}>
                        {cpProcessing ? "Lançando..." : "Lançar compra no cartão"}
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>
              <Card className="border rounded-xl bg-card">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Baixa de Previsão Anual</CardTitle>
                  <CardDescription className="text-xs text-muted-foreground">
                    Dá baixa no item existente da grade anual do mês selecionado. Se não houver item na grade, registra como avulso sem duplicar.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <form onSubmit={handleAnnualSubmit} className="grid gap-3 sm:grid-cols-3 gap-4">
                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Descrição / Credor</Label>
                      <Input value={annualTitle} onChange={(e) => setAnnualTitle(e.target.value)} placeholder="Ex.: Academia, Escola, IPVA" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Categoria</Label>
                      <Select value={annualCategory} onValueChange={setAnnualCategory}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {EXPENSE_CATEGORIES.map((c) => (
                            <SelectItem key={c} value={c}>{c}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Valor (R$)</Label>
                      <Input type="text" value={annualAmount} onChange={(e) => setAnnualAmount(e.target.value)} placeholder="0,00" className="tabular-nums" />
                    </div>
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <Label className="text-xs">Mês de referência</Label>
                      <Input type="month" value={annualDate} onChange={(e) => setAnnualDate(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <Label className="text-xs">Conta</Label>
                      <Select value={annualAccountId} onValueChange={setAnnualAccountId}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {bankOptions.map((b) => (
                            <SelectItem key={b.id} value={b.id}>{b.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-end col-span-3">
                      <Label className="flex items-center gap-1.5 text-xs">
                        <input type="checkbox" checked={annualSettled} onChange={(e) => setAnnualSettled(e.target.checked)} className="accent-primary" />
                        Já pago / quitado
                      </Label>
                    </div>
                    <Button type="submit" className="col-span-3" disabled={annualProcessing} variant="default">
                      {annualProcessing ? "Processando..." : "Dar Baixa na Grade Anual"}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ===== ABA AVULSO ===== */}
            <TabsContent value="avulso" className="mt-4 space-y-4">
              <Card className="border rounded-xl bg-card">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">Lançamento Avulso (Único)</CardTitle>
                  <CardDescription className="text-xs text-muted-foreground">
                    Movimentação que não pertence ao planejamento anual fixo. Entra no Livro Razão / Histórico Unificado, Fluxo de Caixa e DRE sem poluir a tabela anual de previsões.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <form onSubmit={handleAvulsoSubmit} className="grid gap-3 sm:grid-cols-3 gap-4">
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <Label className="text-xs">Descrição</Label>
                      <Input value={avulsoTitle} onChange={(e) => setAvulsoTitle(e.target.value)} placeholder="Ex.: Material de escritório avulso" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Categoria</Label>
                      <Select value={avulsoCategory} onValueChange={setAvulsoCategory}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {EXPENSE_CATEGORIES.map((c) => (
                            <SelectItem key={c} value={c}>{c}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Valor (R$)</Label>
                      <Input type="text" value={avulsoAmount} onChange={(e) => setAvulsoAmount(e.target.value)} placeholder="0,00" className="tabular-nums" />
                    </div>
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <Label className="text-xs">Data</Label>
                      <Input type="date" value={avulsoDate} onChange={(e) => setAvulsoDate(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <Label className="text-xs">Conta</Label>
                      <Select value={avulsoAccountId} onValueChange={setAvulsoAccountId}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {bankOptions.map((b) => (
                            <SelectItem key={b.id} value={b.id}>{b.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-end col-span-3">
                      <Label className="flex items-center gap-1.5 text-xs">
                        <input type="checkbox" checked={avulsoSettled} onChange={(e) => setAvulsoSettled(e.target.checked)} className="accent-primary" />
                        Já pago / quitado
                      </Label>
                    </div>
                    <Button type="submit" className="col-span-3" disabled={avulsoProcessing} variant="default">
                      {avulsoProcessing ? "Registrando..." : "Registrar Lançamento Avulso"}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ===== ABA NOTA FISCAL ===== */}
            <TabsContent value="nota" className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Button onClick={() => setScannerOpen(true)} variant="outline" className="w-full">
                  <ScanText size={16} width={16} height={16} /> Ler QR Code / Chave da Nota
                </Button>
                <Button onClick={() => setScannerOpen(true)} variant="outline" className="w-full">
                  <ImagePlus size={16} width={16} height={16} /> Enviar Imagem / PDF / XML
                </Button>
              </div>

              {fiscalParsed && (
                <Card className="border rounded-xl bg-card">
                  <CardHeader>
                    <CardTitle className="text-sm font-semibold">Nota Fiscal Identificada</CardTitle>
                    <CardDescription className="text-xs text-muted-foreground">
                      Confirme os dados antes de lançar no financeiro.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="space-y-3 text-xs">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Estabelecimento</span>
                        <span className="font-medium">{fiscalParsed.store}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">CNPJ</span>
                        <span className="font-medium">{fiscalParsed.cnpj}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Tipo / Chave</span>
                        <span className="font-medium">{fiscalParsed.docType} · {fiscalParsed.accessKey.slice(-8)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Valor total</span>
                        <span className="font-medium tabular-nums">{formatBRL(fiscalParsed.totalCents)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Emissão</span>
                        <span className="font-medium">{formatDateBR(fiscalParsed.issuedAt)}</span>
                      </div>
                      {fiscalParsed.isFuel && (
                        <div className="flex items-center gap-2 rounded-lg bg-amber-50 p-2">
                          <Fuel size={14} width={14} height={14} className="text-amber-600" />
                          <span className="text-sm text-amber-800 font-medium">
                            Nota identificada como COMBUSTÍVEL · dados operacionais solicitados
                          </span>
                        </div>
                      )}
                    </div>
                  </CardContent>

                  {fiscalParsed.isFuel && fuelStep === "none" && (
                    <div className="p-4">
                      <Button onClick={() => setFuelStep("select_vehicle")} variant="outline" size="sm" className="w-full mb-3">
                        <CarFront size={14} width={14} height={14} /> Informar dados do abastecimento (Garagem)
                      </Button>
                    </div>
                  )}

                  {fuelStep === "select_vehicle" && (
                    <Card className="border rounded-xl p-3">
                      <CardHeader><CardTitle className="text-sm font-semibold">Selecionar Veículo</CardTitle></CardHeader>
                      <CardContent className="pt-0">
                        <Select value={selectedVehicleForFuel} onValueChange={setSelectedVehicleForFuel}>
                          <SelectTrigger className="mb-3 h-8 w-full text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {vehicleOptions.map((v) => (
                              <SelectItem key={v.id} value={v.id}>{v.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="grid gap-2 sm:grid-cols-3 text-xs">
                          <div className="flex flex-col gap-1">
                            <Label className="text-xs">Hodômetro (km)</Label>
                            <Input type="text" value={fuelOdometer} onChange={(e) => setFuelOdometer(e.target.value)} />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label className="text-xs">Litros</Label>
                            <Input type="text" value={fuelLiters} onChange={(e) => setFuelLiters(e.target.value)} />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label className="text-xs">Preço unit. (R$)</Label>
                            <Input type="text" value={fuelUnitPrice} onChange={(e) => setFuelUnitPrice(e.target.value)} />
                          </div>
                          <div className="flex flex-col gap-1 sm:col-span-2">
                            <Label className="text-xs">Posto</Label>
                            <Input value={fuelStation} onChange={(e) => setFuelStation(e.target.value)} placeholder="Nome do posto" />
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button variant="outline" size="sm" onClick={() => setFuelStep("none")}>Cancelar</Button>
                          <Button size="sm" onClick={handleConfirmFuelAnnotation}>Próximo</Button>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {fuelStep === "confirm" && fuelAnnotation && (
                    <Card className="border rounded-xl p-3">
                      <CardHeader><CardTitle className="text-sm font-semibold">Confirmar Abastecimento</CardTitle></CardHeader>
                      <CardContent className="pt-0">
                        <div className="space-y-2 text-xs">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Veículo</span>
                            <span className="font-medium">{fuelAnnotation.vehicleName}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Hodômetro</span>
                            <span className="font-medium">{fuelAnnotation.odometer.toLocaleString("pt-BR")} km</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Combustível</span>
                            <span className="font-medium">{fuelAnnotation.fuelType}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Litros / Preço</span>
                            <span className="font-medium">{fuelAnnotation.quantityLiters.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} L · {formatBRL(fuelAnnotation.unitPriceCents)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Posto</span>
                            <span className="font-medium">{fuelAnnotation.stationName}</span>
                          </div>
                        </div>
                        <div className="flex gap-2 mt-4">
                          <Button variant="outline" size="sm" onClick={() => setFuelStep("fill_data")}>Editar</Button>
                          <Button size="sm" onClick={handleLaunchFiscal}>Confirmar e Lançar Tudo</Button>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {!fiscalParsed.isFuel || fuelStep === "confirm" || fuelAnnotation ? (
                    <div className="pt-4">
                      <Button disabled={fiscalProcessing} onClick={handleLaunchFiscal} className="w-full" variant="default">
                        {fiscalProcessing ? "Lançando..." : "Lançar Nota no Financeiro"}
                      </Button>
                    </div>
                  ) : null}
                </Card>
              )}

              <FiscalQrScannerModal
                open={scannerOpen}
                onClose={() => setScannerOpen(false)}
                onQrDecoded={(payload) => handleFiscalDecoded(payload.rawValue)}
                onFileSelected={handleFileSelected}
                onManualKeyOrUrl={handleManualKey}
              />
            </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </SheetContent>
    </Sheet>
  );
}
