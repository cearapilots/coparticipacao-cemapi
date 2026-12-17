import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Info, Lock, LockOpen, RefreshCw, Wallet,
  ArrowDownToLine, ArrowRightLeft, ShieldAlert,
} from "lucide-react";
import {
  previewMonthClosing, closeMonth, reopenMonth, getMonthComposition, listPayrollExports,
} from "@/lib/closing.functions";
import { getMonthCenter, getClosingChecklist, suggestedClosingMonth } from "@/lib/month-center.functions";
import { getMyRoles } from "@/lib/settings.functions";
import { statusLabel } from "@/lib/labels";
import { generatePayrollXlsx, getPayrollExportDownloadUrl } from "@/lib/payroll-exports.functions";
import { centsToMoney } from "@/lib/calc/money";
import { formatMonthPtBR, toMonthISO } from "@/lib/calc/date";
import { downloadFromUrl, fileNameFromPath } from "@/lib/download";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Loading } from "@/components/ui/spinner";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";

type Search = { mes?: string };

export const Route = createFileRoute("/_authenticated/fechamento")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    mes: typeof s.mes === "string" && /^\d{4}-\d{2}$/.test(s.mes) ? s.mes : undefined,
  }),
  component: ClosingPage,
});

type Filter = "all" | "with_deduct" | "no_deduct" | "capped" | "with_carryover";

function ClosingPage() {
  const { mes } = Route.useSearch();
  const navigate = useNavigate({ from: "/fechamento" });
  const qc = useQueryClient();

  const preview = useServerFn(previewMonthClosing);
  const close = useServerFn(closeMonth);
  const composition = useServerFn(getMonthComposition);
  const generateXlsx = useServerFn(generatePayrollXlsx);
  const getDownloadUrl = useServerFn(getPayrollExportDownloadUrl);
  const listExports = useServerFn(listPayrollExports);
  const reopen = useServerFn(reopenMonth);
  const fetchRoles = useServerFn(getMyRoles);
  const fetchCenter = useServerFn(getMonthCenter);
  const fetchChecklist = useServerFn(getClosingChecklist);

  const { data: myRoles, isLoading: rolesLoading } = useQuery({ queryKey: ["my-roles"], queryFn: () => fetchRoles() });
  const roles = myRoles ?? [];
  const isAdmin = roles.includes("admin");
  const canAct = isAdmin || roles.includes("rh");

  // Sem ?mes=, abre no mês de trabalho (mês esquecido aberto ou mês em foco).
  const centerQ = useQuery({
    queryKey: ["month-center", "auto"],
    queryFn: () => fetchCenter({ data: { month: null } }),
    enabled: !mes,
  });
  const month: string | null = mes ?? (centerQ.data ? suggestedClosingMonth(centerQ.data).slice(0, 7) : null);
  const monthISO = month ? toMonthISO(month) : null;

  const [manualPreview, setManualPreview] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [compEmp, setCompEmp] = useState<{ id: string; name: string } | null>(null);
  const [reopenReason, setReopenReason] = useState("");

  // A prévia carrega sozinha para admin/RH (é o mesmo cálculo do botão
  // "Gerar prévia"; mês fechado só mostra o snapshot). Leitura usa o botão.
  const previewQ = useQuery({
    queryKey: ["closing-preview", monthISO],
    queryFn: () => preview({ data: { payroll_month: monthISO! } }),
    enabled: !!monthISO && !rolesLoading && (canAct || manualPreview),
  });
  const previewData = previewQ.data;

  const checklistQ = useQuery({
    queryKey: ["closing-checklist", monthISO],
    queryFn: () => fetchChecklist({ data: { payroll_month: monthISO! } }),
    enabled: !!monthISO,
  });

  const exportsQuery = useQuery({ queryKey: ["payroll-exports"], queryFn: () => listExports() });

  const rows: any[] = previewData?.rows ?? [];
  const isClosed = rows.some((r) => r.status === "closed" || r.status === "exported");
  const officialExport = (exportsQuery.data ?? []).find(
    (e: any) => monthISO && e.payroll_month?.slice(0, 7) === monthISO.slice(0, 7) && e.status === "exported" && e.file_storage_path,
  );

  const noCode = rows.filter((r) => r.amount_to_deduct_cents > 0 && !r.payroll_code);
  const checklist = checklistQ.data;
  const checks: { ok: boolean; text: string; warn?: boolean }[] = [];
  if (checklist && month) {
    checks.push(
      checklist.batch?.status === "confirmed"
        ? { ok: true, text: `Lote da Unimed da competência ${formatMonthPtBR(monthISO!)} confirmado` }
        : checklist.batch
          ? { ok: false, warn: true, text: `O lote de ${formatMonthPtBR(monthISO!)} ainda aguarda revisão: confirme antes de fechar` }
          : { ok: false, warn: true, text: `Nenhum lote da Unimed confirmado para ${formatMonthPtBR(monthISO!)}` },
    );
    checks.push(
      checklist.prev_status === "open"
        ? { ok: false, warn: true, text: `${formatMonthPtBR(checklist.prev_month)} ainda está aberto: o ideal é fechar os meses em ordem` }
        : { ok: true, text: checklist.prev_status === "closed" ? `${formatMonthPtBR(checklist.prev_month)} já está fechado` : "Primeiro mês do sistema" },
    );
    checks.push(
      noCode.length === 0
        ? { ok: true, text: "Todos com desconto têm código da folha" }
        : { ok: false, warn: true, text: `Sem código da folha: ${noCode.map((r) => r.full_name).join(", ")} (o código sai em branco no Excel)` },
    );
    if (checklist.inactive_with_deduct.length > 0) {
      checks.push({
        ok: false,
        warn: true,
        text: `Inativo com desconto: ${checklist.inactive_with_deduct.map((p) => p.name).join(", ")} (não entra no Excel)`,
      });
    }
  }
  const warnCount = checks.filter((c) => !c.ok).length;

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["closing-preview"] });
    qc.invalidateQueries({ queryKey: ["closing-checklist"] });
    qc.invalidateQueries({ queryKey: ["payroll-exports"] });
    qc.invalidateQueries({ queryKey: ["month-center"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  // Fecha o mês e já gera + baixa o Excel oficial (mesmos valores da prévia).
  const closeMut = useMutation({
    mutationFn: async () => {
      const closed = await close({ data: { payroll_month: monthISO! } });
      try {
        const x = await generateXlsx({ data: { payroll_month: monthISO!, mode: "closed" } });
        return { closed, xlsx: x, xlsxError: null as string | null };
      } catch (e) {
        return { closed, xlsx: null, xlsxError: (e as Error).message };
      }
    },
    onSuccess: async ({ closed, xlsx, xlsxError }) => {
      toast.success(`${formatMonthPtBR(monthISO!)} fechado. Total: ${centsToMoney(closed.total_amount_cents)}`);
      if (xlsx) {
        await downloadFromUrl(xlsx.download_url, xlsx.file_name);
        if (xlsx.warnings?.length) toast.warning(`${xlsx.warnings.length} aviso(s) no Excel: ${xlsx.warnings.slice(0, 2).join("; ")}`);
      } else {
        toast.error(`O mês foi fechado, mas o Excel não foi gerado: ${xlsxError}. Use "Baixar Excel oficial".`);
      }
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reopenMut = useMutation({
    mutationFn: (reason: string) => reopen({ data: { payroll_month: monthISO!, reason } }),
    onSuccess: (r) => {
      toast.success(`${formatMonthPtBR(r.month)} reaberto. Faça os ajustes e feche o mês novamente.`);
      if (r.had_official_xlsx) {
        toast.warning("O Excel oficial deste mês já tinha sido gerado. Depois de fechar de novo, envie o novo arquivo.");
      }
      setReopenReason("");
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Excel oficial: baixa o arquivo já gerado; se ainda não existe, gera.
  const officialMut = useMutation({
    mutationFn: async () => {
      if (officialExport) {
        const r = await getDownloadUrl({ data: { export_id: officialExport.id } });
        const [y, m] = monthISO!.split("-");
        return { url: r.download_url, name: fileNameFromPath(officialExport.file_storage_path, `coparticipacao_contabilidade_${y}_${m}.xlsx`), warnings: [] as string[] };
      }
      const r = await generateXlsx({ data: { payroll_month: monthISO!, mode: "closed" } });
      return { url: r.download_url, name: r.file_name, warnings: r.warnings ?? [] };
    },
    onSuccess: async (r) => {
      await downloadFromUrl(r.url, r.name);
      if (r.warnings.length) toast.warning(`${r.warnings.length} aviso(s): ${r.warnings.slice(0, 2).join("; ")}`);
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const previewXlsxMut = useMutation({
    mutationFn: () => generateXlsx({ data: { payroll_month: monthISO!, mode: "preview" } }),
    onSuccess: async (r) => {
      await downloadFromUrl(r.download_url, r.file_name);
      if (r.warnings?.length) toast.warning(`${r.warnings.length} aviso(s): ${r.warnings.slice(0, 2).join("; ")}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const filteredRows = useMemo(() => {
    const s = search.toLowerCase();
    return rows.filter((r) => {
      if (s && !r.full_name.toLowerCase().includes(s)) return false;
      if (filter === "with_deduct" && r.amount_to_deduct_cents <= 0) return false;
      if (filter === "no_deduct" && r.amount_to_deduct_cents > 0) return false;
      if (filter === "capped" && !r.capped) return false;
      if (filter === "with_carryover" && r.carryover_out_cents <= 0) return false;
      return true;
    });
  }, [rows, search, filter]);

  const compQuery = useQuery({
    queryKey: ["composition", compEmp?.id, monthISO],
    queryFn: () => composition({ data: { employee_id: compEmp!.id, payroll_month: monthISO! } }),
    enabled: !!compEmp && !!monthISO,
  });

  const monthLabel = monthISO ? formatMonthPtBR(monthISO) : "";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Rotina do mês · etapas 3 e 4"
        title="Fechamento mensal"
        description="Confira a prévia, feche o mês e baixe o Excel oficial para a folha."
        actions={
          <div className="flex items-end gap-2">
            <div>
              <Label className="text-xs">Mês da folha</Label>
              <Input
                type="month"
                value={month ?? ""}
                onChange={(e) => e.target.value && navigate({ search: { mes: e.target.value } })}
                className="w-44"
              />
            </div>
          </div>
        }
      />

      {!month ? (
        <Loading label="Descobrindo o mês de trabalho..." />
      ) : (
        <>
          {!canAct && !previewData && (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
                <div className="text-sm text-muted-foreground">
                  Você tem acesso de leitura. Gere a prévia para ver os valores de {monthLabel}.
                </div>
                <Button onClick={() => setManualPreview(true)} disabled={previewQ.isFetching}>
                  {previewQ.isFetching ? "Calculando..." : "Gerar prévia"}
                </Button>
              </CardContent>
            </Card>
          )}

          {previewQ.isError && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Não foi possível calcular a prévia</AlertTitle>
              <AlertDescription>{(previewQ.error as Error)?.message}</AlertDescription>
            </Alert>
          )}

          {(canAct || manualPreview) && !previewData && previewQ.isFetching && (
            <Loading label={`Calculando ${monthLabel}...`} />
          )}

          {previewData && (
            <>
              <Card className={isClosed ? "border-success/30" : "border-primary/25"}>
                <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-3">
                    <div className={isClosed ? "rounded-lg bg-success/10 p-2.5 text-success" : "rounded-lg bg-primary/10 p-2.5 text-primary"}>
                      {isClosed ? <Lock className="h-5 w-5" /> : <Wallet className="h-5 w-5" />}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-semibold">
                        {monthLabel}
                        <StatusBadge kind="month" status={isClosed ? (officialExport ? "exported" : "closed") : "projected"} />
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {centsToMoney(previewData.totals.total_deduct)} para {previewData.totals.active_count} colaborador(es)
                        {isClosed ? " · valores congelados no fechamento" : " · prévia (nada foi gravado como oficial)"}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {!isClosed && canAct && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button disabled={closeMut.isPending}>
                            <Lock className="h-4 w-4" />
                            {closeMut.isPending ? "Fechando..." : "Fechar mês e baixar Excel oficial"}
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Fechar {monthLabel}?</AlertDialogTitle>
                            <AlertDialogDescription asChild>
                              <div className="space-y-3">
                                <p>
                                  Total: <b>{centsToMoney(previewData.totals.total_deduct)}</b> em{" "}
                                  <b>{previewData.totals.active_count}</b> colaborador(es). Depois de fechado, o mês
                                  não muda mais sozinho; correções viram ajuste em um mês futuro (ou o admin reabre).
                                </p>
                                {warnCount > 0 && (
                                  <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-foreground">
                                    <div className="mb-1 font-medium">Atenção ({warnCount}):</div>
                                    <ul className="list-disc space-y-1 pl-5">
                                      {checks.filter((c) => !c.ok).map((c) => <li key={c.text}>{c.text}</li>)}
                                    </ul>
                                  </div>
                                )}
                                <p>O Excel oficial é gerado e baixado logo em seguida.</p>
                              </div>
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={() => closeMut.mutate()}>Fechar e baixar</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    {!isClosed && canAct && (
                      <Button variant="outline" onClick={() => previewXlsxMut.mutate()} disabled={previewXlsxMut.isPending}>
                        <Download className="h-4 w-4" />
                        {previewXlsxMut.isPending ? "Gerando..." : "Baixar prévia (XLSX)"}
                      </Button>
                    )}
                    {isClosed && canAct && (
                      <Button onClick={() => officialMut.mutate()} disabled={officialMut.isPending}>
                        <FileSpreadsheet className="h-4 w-4" />
                        {officialMut.isPending ? "Preparando..." : officialExport ? "Baixar Excel oficial" : "Gerar Excel oficial"}
                      </Button>
                    )}
                    {isClosed && isAdmin && (
                      <AlertDialog onOpenChange={(o) => { if (!o) setReopenReason(""); }}>
                        <AlertDialogTrigger asChild>
                          <Button variant="outline"><LockOpen className="h-4 w-4" />Reabrir mês</Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Reabrir {monthLabel}?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Os valores do mês voltam a ser <b>projetados</b> e podem ser alterados (ex.: mudar o número
                              de parcelas de um lançamento). O fechamento atual fica no histórico como <b>reaberto</b>.
                              Depois dos ajustes, feche o mês novamente. Se o Excel oficial já foi usado na folha,
                              será preciso enviar o novo.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <div>
                            <Label>Justificativa (obrigatória)</Label>
                            <Textarea
                              value={reopenReason}
                              onChange={(e) => setReopenReason(e.target.value)}
                              placeholder="Ex: RH pediu para parcelar o lançamento da colaboradora em 4x em vez de 3x."
                            />
                          </div>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction
                              disabled={reopenReason.trim().length < 10 || reopenMut.isPending}
                              onClick={() => reopenMut.mutate(reopenReason.trim())}
                            >
                              Reabrir mês
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    <Button variant="ghost" size="icon" title="Recalcular prévia" onClick={() => previewQ.refetch()} disabled={previewQ.isFetching}>
                      <RefreshCw className={previewQ.isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {!isClosed && checks.length > 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm">Antes de fechar</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {checks.map((c) => (
                      <div key={c.text} className="flex gap-2">
                        {c.ok ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                        )}
                        <span className={c.ok ? "text-muted-foreground" : ""}>{c.text}</span>
                      </div>
                    ))}
                    {checklist?.batch && checklist.batch.status !== "confirmed" && (
                      <Button asChild size="sm" variant="outline" className="mt-1">
                        <Link to="/importacoes/$id" params={{ id: checklist.batch.id }}>Abrir o lote</Link>
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )}

              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <StatCard label="Total a descontar" value={centsToMoney(previewData.totals.total_deduct)} icon={Wallet} tone="primary" />
                <StatCard label="Saldo vindo de meses anteriores" value={centsToMoney(previewData.totals.total_carryover_in)} icon={ArrowDownToLine} />
                <StatCard label="Passa para o próximo mês" value={centsToMoney(previewData.totals.total_carryover_out)} icon={ArrowRightLeft} />
                <StatCard
                  label="Atingiram o teto"
                  value={String(previewData.totals.capped_count)}
                  icon={ShieldAlert}
                  tone={previewData.totals.capped_count > 0 ? "warning" : "default"}
                />
              </div>

              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base">Prévia por colaborador · {monthLabel}</CardTitle>
                    <div className="flex flex-wrap gap-2">
                      <Input placeholder="Buscar colaborador" value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
                      <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                        <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos ({rows.length})</SelectItem>
                          <SelectItem value="with_deduct">Com desconto</SelectItem>
                          <SelectItem value="no_deduct">Sem desconto</SelectItem>
                          <SelectItem value="capped">Atingiu o teto</SelectItem>
                          <SelectItem value="with_carryover">Passa saldo adiante</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>Colaborador</TableHead>
                      <TableHead>Cód.</TableHead>
                      <TableHead className="text-right">Parcelas do mês</TableHead>
                      <TableHead className="text-right">Saldo anterior</TableHead>
                      <TableHead className="text-right">Bruto</TableHead>
                      <TableHead className="text-right">A descontar</TableHead>
                      <TableHead className="text-right">Passa adiante</TableHead>
                      <TableHead>Situação</TableHead>
                      <TableHead></TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {filteredRows.length === 0 && (
                        <TableRow><TableCell colSpan={9} className="py-6 text-center text-muted-foreground">Nenhum registro</TableCell></TableRow>
                      )}
                      {filteredRows.map((r) => (
                        <TableRow key={r.employee_id}>
                          <TableCell className="font-medium">
                            <Link to="/colaboradores/$id" params={{ id: r.employee_id }} className="hover:underline">{r.full_name}</Link>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {r.payroll_code ?? (r.amount_to_deduct_cents > 0 ? <Badge variant="warning">sem código</Badge> : "—")}
                          </TableCell>
                          <TableCell className="text-right">{centsToMoney(r.scheduled_amount_cents)}</TableCell>
                          <TableCell className="text-right">{centsToMoney(r.carryover_in_cents)}</TableCell>
                          <TableCell className="text-right">{centsToMoney(r.gross_due_cents)}</TableCell>
                          <TableCell className="text-right font-semibold">{centsToMoney(r.amount_to_deduct_cents)}</TableCell>
                          <TableCell className="text-right">{centsToMoney(r.carryover_out_cents)}</TableCell>
                          <TableCell>
                            {r.capped && <Badge variant="warning" className="mr-1">Teto</Badge>}
                            <StatusBadge kind="month" status={r.status} />
                          </TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="sm" onClick={() => setCompEmp({ id: r.employee_id, name: r.full_name })}>
                              Ver composição
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}

      <Dialog open={!!compEmp} onOpenChange={(o) => { if (!o) setCompEmp(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Composição · {compEmp?.name}</DialogTitle>
            <CardDescription>Mês da folha: {monthLabel}</CardDescription>
          </DialogHeader>
          {compQuery.isLoading && <Loading />}
          {compQuery.data && (
            <div className="space-y-3">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Competência</TableHead>
                  <TableHead>Origem</TableHead>
                  <TableHead className="text-center">Parcela</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {compQuery.data.items.length === 0 && (
                    <TableRow><TableCell colSpan={4} className="py-4 text-center text-muted-foreground">Nenhuma parcela neste mês</TableCell></TableRow>
                  )}
                  {compQuery.data.items.map((it: any) => (
                    <TableRow key={it.id}>
                      <TableCell>{it.competence_month ? formatMonthPtBR(it.competence_month) : "—"}</TableCell>
                      <TableCell><Badge variant="secondary">{it.installment_plans?.source_type ?? "—"}</Badge></TableCell>
                      <TableCell className="text-center">{it.installment_number}/{it.installment_count}</TableCell>
                      <TableCell className="text-right">{centsToMoney(it.scheduled_amount_cents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {compQuery.data.ledger && (
                <div className="space-y-1 rounded-md border bg-muted/30 p-3 text-sm">
                  <div className="flex justify-between"><span>Soma das parcelas:</span><b>{centsToMoney(compQuery.data.ledger.scheduled_amount_cents)}</b></div>
                  <div className="flex justify-between"><span>Saldo vindo de meses anteriores:</span><b>+ {centsToMoney(compQuery.data.ledger.carryover_in_cents)}</b></div>
                  <div className="flex justify-between border-t pt-1"><span>Bruto do mês:</span><b>{centsToMoney(compQuery.data.ledger.gross_due_cents)}</b></div>
                  <div className="flex justify-between text-xs text-muted-foreground"><span>Teto aplicado:</span><span>{centsToMoney(compQuery.data.ledger.cap_cents)}</span></div>
                  <div className="flex justify-between border-t pt-1 text-base font-semibold"><span>A descontar:</span><span>{centsToMoney(compQuery.data.ledger.amount_to_deduct_cents)}</span></div>
                  <div className="flex justify-between"><span>Passa para o próximo mês:</span><b>{centsToMoney(compQuery.data.ledger.carryover_out_cents)}</b></div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico de fechamentos</CardTitle>
          <CardDescription>Baixe de novo qualquer Excel já gerado.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Mês</TableHead>
              <TableHead>Gerado em</TableHead>
              <TableHead className="text-right">Colaboradores</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {(exportsQuery.data ?? []).length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-4 text-center text-muted-foreground">Nenhum fechamento registrado</TableCell></TableRow>
              )}
              {(exportsQuery.data ?? []).map((e: any) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <Link to="/fechamento" search={{ mes: e.payroll_month.slice(0, 7) }} className="hover:underline">
                      {formatMonthPtBR(e.payroll_month)}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs">{new Date(e.generated_at).toLocaleString("pt-BR")}</TableCell>
                  <TableCell className="text-right">{e.total_employees ?? "—"}</TableCell>
                  <TableCell className="text-right">{e.total_amount_cents != null ? centsToMoney(e.total_amount_cents) : "—"}</TableCell>
                  <TableCell><Badge variant="outline">{e.status === "exported" ? "Excel oficial" : statusLabel(e.status)}</Badge></TableCell>
                  <TableCell className="text-right">
                    {e.file_storage_path ? (
                      <Button variant="ghost" size="sm" onClick={async () => {
                        try {
                          const r = await getDownloadUrl({ data: { export_id: e.id } });
                          await downloadFromUrl(r.download_url, fileNameFromPath(e.file_storage_path, "coparticipacao.xlsx"));
                        } catch (err) { toast.error((err as Error).message); }
                      }}><Download className="h-4 w-4" />Baixar</Button>
                    ) : <span className="text-xs text-muted-foreground">sem arquivo</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription className="space-y-1 text-xs text-muted-foreground">
          <div><b>Prévia</b> só calcula e mostra os valores; não grava nada como oficial.</div>
          <div><b>Fechar mês</b> congela os valores. Lançamentos com competência anterior viram <b>ajuste</b> em um mês futuro; o mês fechado nunca é sobrescrito.</div>
          <div><b>Reabrir</b> (só admin, último mês fechado) desfaz o fechamento para corrigir algo; fica registrado na auditoria.</div>
        </AlertDescription>
      </Alert>
    </div>
  );
}
