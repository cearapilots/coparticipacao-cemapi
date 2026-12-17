import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import {
  Upload,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  ChevronDown,
  Loader2,
  Inbox,
  ArrowRight,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { centsToMoney } from "@/lib/calc/money";
import { addMonths, formatMonthPtBR, toMonthISO } from "@/lib/calc/date";
import { extractPdfText, sha256Hex } from "@/lib/pdf-client";
import { parseUnimedText } from "@/lib/unimed-parser";
import { createImportBatchFromPdf, listImportBatches, getImportMarker, deleteImportBatch } from "@/lib/imports.functions";
import { getMyRoles } from "@/lib/settings.functions";

export const Route = createFileRoute("/_authenticated/importacoes/")({
  component: ImportsPage,
});

type SubmitOpts = { confirmReprocess?: boolean; overrideReason?: string };
type Duplicate = {
  reason: string;
  existing: Array<{ id: string; status: string; source_file_name: string }>;
  opts: SubmitOpts;
};

function currentMonthInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function ImportsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const listFn = useServerFn(listImportBatches);
  const createFn = useServerFn(createImportBatchFromPdf);
  const markerFn = useServerFn(getImportMarker);
  const rolesFn = useServerFn(getMyRoles);
  const deleteFn = useServerFn(deleteImportBatch);

  const { data: batches = [], isLoading: batchesLoading } = useQuery({
    queryKey: ["import-batches"],
    queryFn: () => listFn(),
  });
  const { data: marker } = useQuery({ queryKey: ["import-marker"], queryFn: () => markerFn() });
  const { data: myRoles = [] } = useQuery({ queryKey: ["my-roles"], queryFn: () => rolesFn() });
  const isAdmin = myRoles.includes("admin");
  const canImport = isAdmin || myRoles.includes("rh");

  const deleteMut = useMutation({
    mutationFn: (batchId: string) => deleteFn({ data: { batch_id: batchId } }),
    onSuccess: () => {
      toast.success("Lote apagado.");
      qc.invalidateQueries({ queryKey: ["import-batches"] });
      qc.invalidateQueries({ queryKey: ["month-center"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [competence, setCompetence] = useState(currentMonthInput);
  const [competenceTouched, setCompetenceTouched] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [extracted, setExtracted] = useState<string>("");
  const [extracting, setExtracting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const extractSeq = useRef(0);

  // Prévia calculada no navegador com o mesmo parser usado no servidor.
  const parsed = useMemo(
    () => (extracted.trim().length >= 20 ? parseUnimedText(extracted) : null),
    [extracted],
  );
  // Padrão de todos os lotes: o PDF de um mês traz a competência do mês anterior.
  const suggestedCompetence = parsed?.billing_month
    ? addMonths(parsed.billing_month, -1).substring(0, 7)
    : null;

  useEffect(() => {
    if (suggestedCompetence && !competenceTouched) setCompetence(suggestedCompetence);
  }, [suggestedCompetence, competenceTouched]);

  async function handleFile(f: File | null | undefined) {
    if (!f) return;
    const isPdf = f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      toast.error("Escolha um arquivo PDF.");
      return;
    }
    const seq = ++extractSeq.current;
    setFile(f);
    setExtracted("");
    setCompetenceTouched(false);
    setExtracting(true);
    try {
      const text = await extractPdfText(f);
      if (seq !== extractSeq.current) return;
      if (!text || text.trim().length < 20) {
        toast.error('Não consegui ler o texto deste PDF. Abra "Avançado" e cole o texto manualmente.');
        setAdvancedOpen(true);
      } else {
        setExtracted(text);
      }
    } catch (e) {
      console.error(e);
      if (seq !== extractSeq.current) return;
      toast.error('Falha ao ler o PDF. Abra "Avançado" e cole o texto manualmente.');
      setAdvancedOpen(true);
    } finally {
      if (seq === extractSeq.current) setExtracting(false);
    }
  }

  function clearFile() {
    extractSeq.current++;
    setFile(null);
    setExtracted("");
    setExtracting(false);
    setCompetenceTouched(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  const competenceISO = competence ? toMonthISO(competence) : "";
  const markerISO = marker?.first_unimed_import_month ?? "2026-08-01";
  const isBeforeMarker = !!competenceISO && competenceISO < markerISO;
  const pendingBatches = batches.filter((b) => b.status === "pending_review");

  async function submit(opts: SubmitOpts = {}) {
    const rawText = extracted;
    if (!rawText.trim()) { toast.error("Nenhum texto para processar."); return; }
    if (!competence) { toast.error("Escolha a competência."); return; }

    // Bloqueio de competência anterior ao marco operacional
    if (isBeforeMarker && !opts.overrideReason) {
      if (!isAdmin) {
        toast.error(
          "Esta competência já foi coberta pela carga inicial de saldo devedor. Importação bloqueada para RH — solicite a um administrador.",
        );
        return;
      }
      const reason = window.prompt(
        `Atenção: a competência ${competenceISO.substring(0, 7)} é anterior ao marco operacional (${markerISO.substring(0, 7)}) e já foi coberta pela carga inicial de saldo devedor.\n\nImportar aqui pode DUPLICAR valores.\n\nInforme uma justificativa (mín. 10 caracteres) para prosseguir:`,
        "",
      );
      if (!reason || reason.trim().length < 10) {
        toast.error("Justificativa obrigatória (mínimo 10 caracteres). Importação cancelada.");
        return;
      }
      return submit({ ...opts, overrideReason: reason.trim() });
    }

    setBusy(true);
    try {
      let hash: string;
      let storagePath: string | null = null;
      let fileName = "colado.txt";

      if (file) {
        hash = await sha256Hex(file);
        fileName = file.name;
        const path = `${new Date().toISOString().slice(0, 7)}/${hash}-${encodeURIComponent(file.name)}`;
        const up = await supabase.storage.from("unimed-pdfs").upload(path, file, {
          upsert: true, contentType: file.type || "application/pdf",
        });
        if (up.error) {
          console.warn("Upload storage falhou (seguindo assim mesmo):", up.error.message);
        } else {
          storagePath = up.data?.path ?? null;
        }
      } else {
        const enc = new TextEncoder().encode(rawText);
        const h = await crypto.subtle.digest("SHA-256", enc);
        hash = Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
      }

      const res = await createFn({ data: {
        raw_text: rawText,
        source_file_name: fileName,
        source_file_hash: hash,
        source_file_storage_path: storagePath,
        competence_month: toMonthISO(competence),
        confirm_reprocess: opts.confirmReprocess,
        pre_marker_override_reason: opts.overrideReason,
      }});

      if (res.duplicate) {
        setDuplicate({
          reason: res.reason,
          existing: (res.existing ?? []) as Duplicate["existing"],
          opts,
        });
        return;
      }

      toast.success("Lote criado. Revise os itens antes de confirmar.");
      qc.invalidateQueries({ queryKey: ["import-batches"] });
      qc.invalidateQueries({ queryKey: ["month-center"] });
      router.navigate({ to: "/importacoes/$id", params: { id: res.batch_id! } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const diffOk = parsed?.diff_cents === 0;
  const hasTotal = parsed?.total_charged_company_cents != null;
  // Avisos de mês e total já aparecem nos quadros acima; aqui ficam só os demais.
  const otherWarnings = (parsed?.warnings ?? []).filter(
    (w) => !w.includes("Total Cobrado") && !w.includes("Mês/Ano"),
  );

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        eyebrow="Rotina do mês · etapa 1"
        title="Importar PDF da Unimed"
        description="Arraste o PDF mensal da Unimed. O sistema lê os titulares e os valores e cria um lote para você revisar antes de virar desconto."
      />

      {pendingBatches.length > 0 && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            {pendingBatches.length === 1
              ? "Há um lote aguardando revisão"
              : `Há ${pendingBatches.length} lotes aguardando revisão`}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {pendingBatches.map((b) => (
              <Link
                key={b.id}
                to="/importacoes/$id"
                params={{ id: b.id }}
                className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
              >
                {b.competence_month ? `Competência ${formatMonthPtBR(toMonthISO(b.competence_month))}` : b.source_file_name}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {canImport && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2"><Upload className="h-4 w-4" /> Novo lote</CardTitle>
            <CardDescription>
              Nada vira desconto automaticamente: o lote sempre passa pela sua revisão.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Área de arrastar e soltar */}
            {!file ? (
              <label
                htmlFor="pdf-input"
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFile(e.dataTransfer.files?.[0]);
                }}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors",
                  "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
                  dragging ? "border-primary bg-accent" : "border-border hover:border-primary/50 hover:bg-accent/50",
                )}
              >
                <div className="rounded-full bg-accent p-3 text-primary">
                  <Upload className="h-5 w-5" />
                </div>
                <div className="text-sm font-medium">Arraste o PDF da Unimed aqui</div>
                <div className="text-xs text-muted-foreground">ou clique para escolher o arquivo</div>
                <input
                  id="pdf-input"
                  ref={fileRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  onChange={(e) => void handleFile(e.target.files?.[0])}
                />
              </label>
            ) : (
              <div className="flex items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3">
                <FileText className="h-5 w-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{file.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {extracting ? "Lendo o PDF…" : `${(file.size / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} KB`}
                  </div>
                </div>
                {extracting && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                <Button variant="ghost" size="sm" onClick={clearFile} disabled={busy}>
                  <X className="h-4 w-4 mr-1" /> Trocar arquivo
                </Button>
              </div>
            )}

            {/* Prévia do que foi lido */}
            {parsed && (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <PreviewTile
                    label="Mês do relatório"
                    value={parsed.billing_month ? formatMonthPtBR(parsed.billing_month) : "Não encontrado"}
                    warn={!parsed.billing_month}
                  />
                  <PreviewTile label="Titulares encontrados" value={String(parsed.items.length)} warn={parsed.items.length === 0} />
                  <PreviewTile label="Soma dos titulares" value={centsToMoney(parsed.sum_items_cents)} />
                </div>

                {hasTotal && diffOk && (
                  <Alert variant="success">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertTitle>A soma confere com o "Total Cobrado Empresa"</AlertTitle>
                    <AlertDescription>
                      {centsToMoney(parsed.total_charged_company_cents ?? 0)} no PDF, {centsToMoney(parsed.sum_items_cents)} somando os titulares.
                    </AlertDescription>
                  </Alert>
                )}
                {hasTotal && !diffOk && (
                  <Alert variant="warning">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>A soma não bate com o "Total Cobrado Empresa"</AlertTitle>
                    <AlertDescription>
                      PDF: {centsToMoney(parsed.total_charged_company_cents ?? 0)} · titulares: {centsToMoney(parsed.sum_items_cents)} ·
                      diferença de {centsToMoney(Math.abs(parsed.diff_cents ?? 0))}. Dá para criar o lote e conferir na revisão.
                    </AlertDescription>
                  </Alert>
                )}
                {!hasTotal && (
                  <Alert variant="warning">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>"Total Cobrado Empresa" não encontrado no PDF</AlertTitle>
                    <AlertDescription>Não foi possível conferir a soma automaticamente.</AlertDescription>
                  </Alert>
                )}
                {otherWarnings.length > 0 && (
                  <Alert variant="warning">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Avisos da leitura</AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {otherWarnings.map((w, i) => <li key={i}>{w}</li>)}
                      </ul>
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-[minmax(0,240px)_1fr] sm:items-end">
              <div>
                <Label htmlFor="competence">Competência</Label>
                <Input
                  id="competence"
                  type="month"
                  value={competence}
                  onChange={(e) => { setCompetence(e.target.value); setCompetenceTouched(true); }}
                />
              </div>
              <p className="text-xs text-muted-foreground sm:pb-2.5">
                {suggestedCompetence && competence === suggestedCompetence ? (
                  <>Preenchida pelo PDF: o relatório de {formatMonthPtBR(parsed!.billing_month!)} é a competência {formatMonthPtBR(toMonthISO(suggestedCompetence))}, descontada na folha de {formatMonthPtBR(toMonthISO(suggestedCompetence))}.</>
                ) : suggestedCompetence ? (
                  <span className="text-warning font-medium">
                    Atenção: pelo PDF, a competência esperada seria {formatMonthPtBR(toMonthISO(suggestedCompetence))}.
                  </span>
                ) : (
                  <>Mês da folha em que estes valores serão descontados.</>
                )}
              </p>
            </div>

            {isBeforeMarker && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Competência anterior ao marco operacional</AlertTitle>
                <AlertDescription>
                  Este mês ({competenceISO.substring(0, 7)}) já está coberto pela carga inicial
                  de saldo devedor. Importar este arquivo pode duplicar valores. A primeira
                  importação operacional da UNIMED deve ser a partir de {markerISO.substring(0, 7)}.
                  {isAdmin
                    ? " Como administrador, você pode prosseguir informando uma justificativa obrigatória."
                    : " Importação bloqueada para usuários RH — solicite a um administrador."}
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="lg"
                onClick={() => submit()}
                disabled={busy || extracting || !extracted.trim() || (isBeforeMarker && !isAdmin)}
              >
                {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ArrowRight className="h-4 w-4 mr-2" />}
                {busy ? "Criando lote…" : "Criar lote"}
              </Button>
              {parsed && (
                <span className="text-sm text-muted-foreground">
                  {parsed.items.length} titulares · {centsToMoney(parsed.sum_items_cents)} · competência{" "}
                  {competence ? formatMonthPtBR(toMonthISO(competence)) : "—"}
                </span>
              )}
            </div>

            <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", advancedOpen && "rotate-180")} />
                  Avançado: ver ou colar o texto do PDF
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-3 space-y-2">
                <Label htmlFor="raw-text">Texto do PDF</Label>
                <Textarea
                  id="raw-text"
                  value={extracted}
                  onChange={(e) => setExtracted(e.target.value)}
                  placeholder="Se o PDF não puder ser lido, cole aqui o texto copiado do relatório da Unimed."
                  className="min-h-48 font-mono text-xs"
                />
                <p className="text-xs text-muted-foreground">
                  A prévia acima é atualizada conforme o texto. Use só se a leitura automática falhar.
                </p>
              </CollapsibleContent>
            </Collapsible>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Lotes recentes</CardTitle></CardHeader>
        <CardContent>
          {batchesLoading ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : batches.length === 0 ? (
            <EmptyState icon={Inbox} title="Nenhum lote ainda" description="Os PDFs importados aparecem aqui." />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Competência</TableHead>
                  <TableHead>Relatório</TableHead>
                  <TableHead>Arquivo</TableHead>
                  <TableHead className="text-right">Itens</TableHead>
                  <TableHead className="text-right">Soma</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {batches.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="font-medium whitespace-nowrap">
                        {b.competence_month ? formatMonthPtBR(toMonthISO(b.competence_month)) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {b.billing_month ? formatMonthPtBR(toMonthISO(b.billing_month)) : "—"}
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground" title={b.source_file_name ?? undefined}>
                        {b.source_file_name}
                      </TableCell>
                      <TableCell className="text-right">{b.total_items ?? 0}</TableCell>
                      <TableCell className="text-right">{centsToMoney(b.total_amount_cents ?? 0)}</TableCell>
                      <TableCell><StatusBadge kind="batch" status={b.status} /></TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="sm" asChild>
                          <Link to="/importacoes/$id" params={{ id: b.id }}>Abrir</Link>
                        </Button>
                        {b.status !== "confirmed" && canImport && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            disabled={deleteMut.isPending}
                            onClick={() => {
                              if (confirm(`Apagar definitivamente o lote "${b.source_file_name}"? Esta ação não pode ser desfeita.`)) {
                                deleteMut.mutate(b.id);
                              }
                            }}
                            title="Apagar lote"
                            aria-label="Apagar lote"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!duplicate} onOpenChange={(o) => { if (!o) setDuplicate(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {duplicate?.reason === "hash"
                ? "Este arquivo já foi importado"
                : "Já existe um lote confirmado para esta competência"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>
                  {duplicate?.reason === "hash"
                    ? "O mesmo PDF já entrou no sistema antes. Importar de novo cria um segundo lote com os mesmos valores."
                    : `A competência ${competence ? formatMonthPtBR(toMonthISO(competence)) : ""} já tem um lote confirmado. Um novo lote pode duplicar os descontos.`}
                </p>
                {duplicate && duplicate.existing.length > 0 && (
                  <ul className="list-disc pl-4 text-sm">
                    {duplicate.existing.slice(0, 5).map((e) => (
                      <li key={e.id}>
                        {e.source_file_name} ·{" "}
                        <StatusBadge kind="batch" status={e.status} />
                      </li>
                    ))}
                  </ul>
                )}
                <p>Só continue se tiver certeza de que precisa reprocessar.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const opts = duplicate?.opts ?? {};
                setDuplicate(null);
                void submit({ ...opts, confirmReprocess: true });
              }}
            >
              Reprocessar mesmo assim
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PreviewTile({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={cn("rounded-lg border px-4 py-3", warn && "border-warning/50 bg-warning/10")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 text-lg font-semibold", warn && "text-warning")}>{value}</div>
    </div>
  );
}
