import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Download, FileStack, FileText, Users2, XCircle } from "lucide-react";
import {
  generateEmployeeStatementPdf, getEmployeeStatementDownloadUrl, listStatementCandidates,
} from "@/lib/employee-statements.functions";
import { getMonthCenter } from "@/lib/month-center.functions";
import { getMyRoles } from "@/lib/settings.functions";
import { centsToMoney } from "@/lib/calc/money";
import { formatMonthPtBR, toMonthISO } from "@/lib/calc/date";
import { downloadFromUrl, fileNameFromPath, mergePdfsFromUrls, saveBlob } from "@/lib/download";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loading } from "@/components/ui/spinner";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

type Search = { mes?: string };

export const Route = createFileRoute("/_authenticated/demonstrativos")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    mes: typeof s.mes === "string" && /^\d{4}-\d{2}$/.test(s.mes) ? s.mes : undefined,
  }),
  component: StatementsPage,
});

type GenProgress = { done: number; total: number; current: string; errors: { name: string; msg: string }[] };

function StatementsPage() {
  const { mes } = Route.useSearch();
  const navigate = useNavigate({ from: "/demonstrativos" });
  const qc = useQueryClient();

  const fetchRoles = useServerFn(getMyRoles);
  const fetchCenter = useServerFn(getMonthCenter);
  const fetchCandidates = useServerFn(listStatementCandidates);
  const genStatement = useServerFn(generateEmployeeStatementPdf);
  const getStatementUrl = useServerFn(getEmployeeStatementDownloadUrl);

  const { data: roles = [], isLoading: rolesLoading } = useQuery({ queryKey: ["my-roles"], queryFn: () => fetchRoles() });
  const canAct = roles.includes("admin") || roles.includes("rh");

  // Sem ?mes=, usa o mês em foco da Central do mês (o último fechado/em andamento).
  const centerQ = useQuery({
    queryKey: ["month-center", "auto"],
    queryFn: () => fetchCenter({ data: { month: null } }),
    enabled: !mes,
  });
  const month = mes ?? centerQ.data?.focus_month.slice(0, 7) ?? null;
  const monthISO = month ? toMonthISO(month) : null;

  const candQ = useQuery({
    queryKey: ["statement-candidates", monthISO],
    queryFn: () => fetchCandidates({ data: { reference_month: monthISO! } }),
    enabled: !!monthISO && canAct,
  });
  const rows = candQ.data?.rows ?? [];

  const [section, setSection] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<GenProgress | null>(null);
  const [merging, setMerging] = useState(false);

  // Seleção inicial: quem recebeu no mês anterior e ainda não tem o deste mês.
  // Se ninguém recebeu no anterior, sugere quem tem desconto no mês.
  useEffect(() => {
    if (!candQ.data) return;
    const prevRecipients = candQ.data.rows.filter((r) => r.received_prev && !r.statement);
    const initial = candQ.data.rows.some((r) => r.received_prev)
      ? prevRecipients
      : candQ.data.rows.filter((r) => r.amount_cents > 0 && !r.statement);
    setSelected(new Set(initial.map((r) => r.id)));
    // só na carga do mês, não a cada refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candQ.data?.month]);

  const sections = useMemo(
    () => Array.from(new Set(rows.map((r) => r.section_name).filter(Boolean))) as string[],
    [rows],
  );
  const visible = rows.filter(
    (r) =>
      (section === "all" || r.section_name === section) &&
      (!search || r.full_name.toLowerCase().includes(search.toLowerCase())),
  );
  const generatedRows = rows.filter((r) => r.statement);
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const prevLabel = candQ.data ? formatMonthPtBR(candQ.data.prev_month) : "";
  const monthLabel = monthISO ? formatMonthPtBR(monthISO) : "";
  const busy = !!progress && progress.done < progress.total;

  function toggle(id: string, on: boolean) {
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id); else n.delete(id);
      return n;
    });
  }
  function selectWhere(pred: (r: (typeof rows)[number]) => boolean) {
    setSelected(new Set(rows.filter(pred).map((r) => r.id)));
  }

  async function generateSelected() {
    if (!monthISO || selectedRows.length === 0) return;
    const list = selectedRows;
    const errors: GenProgress["errors"] = [];
    setProgress({ done: 0, total: list.length, current: list[0].full_name, errors });
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      setProgress({ done: i, total: list.length, current: r.full_name, errors: [...errors] });
      try {
        await genStatement({ data: { employee_id: r.id, reference_month: monthISO } });
      } catch (e) {
        errors.push({ name: r.full_name, msg: (e as Error).message });
      }
    }
    setProgress({ done: list.length, total: list.length, current: "", errors: [...errors] });
    await candQ.refetch();
    qc.invalidateQueries({ queryKey: ["month-center"] });
    setSelected(new Set());
    if (errors.length === 0) toast.success(`${list.length} demonstrativo(s) gerado(s).`);
    else toast.error(`${errors.length} demonstrativo(s) com erro. Veja a lista abaixo.`);
  }

  async function downloadMerged() {
    if (!monthISO || generatedRows.length === 0) return;
    setMerging(true);
    try {
      const urls: string[] = [];
      for (const r of generatedRows) {
        const { download_url } = await getStatementUrl({ data: { export_id: r.statement!.id } });
        urls.push(download_url);
      }
      const blob = await mergePdfsFromUrls(urls);
      const [y, m] = monthISO.split("-");
      saveBlob(blob, `demonstrativos_${y}_${m}.pdf`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMerging(false);
    }
  }

  async function downloadOne(r: (typeof rows)[number]) {
    try {
      const { download_url } = await getStatementUrl({ data: { export_id: r.statement!.id } });
      await downloadFromUrl(download_url, fileNameFromPath(r.statement!.file_storage_path, "demonstrativo.pdf"));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (!rolesLoading && !canAct) {
    return (
      <EmptyState
        icon={FileText}
        title="Demonstrativos são gerados pelo RH"
        description="Seu acesso é de leitura. Peça a alguém do RH para gerar os demonstrativos."
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Rotina do mês · etapa 5"
        title="Demonstrativos"
        description="Gere os demonstrativos do mês de uma vez e baixe tudo em um único PDF para imprimir ou enviar."
        actions={
          <div>
            <Label className="text-xs">Mês de referência</Label>
            <Input
              type="month"
              value={month ?? ""}
              onChange={(e) => e.target.value && navigate({ search: { mes: e.target.value } })}
              className="w-44"
            />
          </div>
        }
      />

      {!monthISO || candQ.isLoading ? (
        <Loading />
      ) : candQ.isError ? (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>Não foi possível carregar</AlertTitle>
          <AlertDescription>{(candQ.error as Error)?.message}</AlertDescription>
        </Alert>
      ) : (
        <>
          {generatedRows.length > 0 && (
            <Card className="border-success/30">
              <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="rounded-lg bg-success/10 p-2.5 text-success"><CheckCircle2 className="h-5 w-5" /></div>
                  <div>
                    <div className="font-semibold">{generatedRows.length} demonstrativo(s) de {monthLabel} já gerado(s)</div>
                    <div className="text-sm text-muted-foreground">Baixe todos juntos em um único PDF, na ordem da lista.</div>
                  </div>
                </div>
                <Button onClick={downloadMerged} disabled={merging || busy}>
                  <FileStack className="h-4 w-4" />
                  {merging ? "Juntando PDFs..." : "Baixar todos em um PDF"}
                </Button>
              </CardContent>
            </Card>
          )}

          {progress && (
            <Card>
              <CardContent className="space-y-3 p-5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">
                    {busy ? `Gerando ${progress.done + 1} de ${progress.total}: ${progress.current}` : `Concluído: ${progress.total - progress.errors.length} de ${progress.total}`}
                  </span>
                  {!busy && (
                    <Button variant="ghost" size="sm" onClick={() => setProgress(null)}>Fechar</Button>
                  )}
                </div>
                <Progress value={(progress.done / Math.max(progress.total, 1)) * 100} />
                {progress.errors.length > 0 && (
                  <ul className="space-y-1 text-sm text-destructive">
                    {progress.errors.map((e) => <li key={e.name}>{e.name}: {e.msg}</li>)}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Quem vai receber</CardTitle>
                  <CardDescription>
                    Já vêm marcados os que receberam em {prevLabel} e ainda não têm o de {monthLabel}.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Select value={section} onValueChange={setSection}>
                    <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todas as seções</SelectItem>
                      {sections.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Input placeholder="Buscar colaborador" value={search} onChange={(e) => setSearch(e.target.value)} className="w-52" />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => selectWhere((r) => r.received_prev)}>
                  Quem recebeu em {prevLabel}
                </Button>
                <Button variant="outline" size="sm" onClick={() => selectWhere((r) => r.amount_cents > 0)}>
                  Todos com desconto
                </Button>
                {section !== "all" && (
                  <Button variant="outline" size="sm" onClick={() => selectWhere((r) => r.section_name === section)}>
                    Toda a seção {section}
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Limpar seleção</Button>
              </div>
            </CardHeader>
            <CardContent>
              {visible.length === 0 ? (
                <EmptyState icon={Users2} title="Ninguém nesta seleção" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10" />
                      <TableHead>Colaborador</TableHead>
                      <TableHead>Seção</TableHead>
                      <TableHead className="text-right">Desconto no mês</TableHead>
                      <TableHead className="text-right">Saldo em aberto</TableHead>
                      <TableHead>Demonstrativo de {monthLabel}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visible.map((r) => (
                      <TableRow key={r.id} data-state={selected.has(r.id) ? "selected" : undefined}>
                        <TableCell>
                          <Checkbox
                            checked={selected.has(r.id)}
                            onCheckedChange={(v) => toggle(r.id, !!v)}
                            aria-label={`Selecionar ${r.full_name}`}
                            disabled={busy}
                          />
                        </TableCell>
                        <TableCell className="font-medium">
                          <Link to="/colaboradores/$id" params={{ id: r.id }} className="hover:underline">{r.full_name}</Link>
                          {r.status !== "active" && <Badge variant="outline" className="ml-2">inativo</Badge>}
                          {r.received_prev && !r.statement && (
                            <span className="ml-2 text-xs text-muted-foreground">recebeu em {prevLabel}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{r.section_name ?? "—"}</TableCell>
                        <TableCell className="text-right">{r.amount_cents > 0 ? centsToMoney(r.amount_cents) : "—"}</TableCell>
                        <TableCell className="text-right">{r.open_balance_cents > 0 ? centsToMoney(r.open_balance_cents) : "—"}</TableCell>
                        <TableCell>
                          {r.statement ? (
                            <div className="flex items-center gap-2">
                              <Badge variant="success"><CheckCircle2 className="mr-1 h-3 w-3" />gerado em {new Date(r.statement.generated_at).toLocaleDateString("pt-BR")}</Badge>
                              <Button variant="ghost" size="sm" onClick={() => downloadOne(r)} title="Baixar este PDF">
                                <Download className="h-4 w-4" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">não gerado</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <div className="sticky bottom-4 z-10">
            <Card className="shadow-lg">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="text-sm">
                  <b>{selectedRows.length}</b> selecionado(s)
                  {selectedRows.some((r) => r.statement) && (
                    <span className="ml-2 text-muted-foreground">(quem já tem o de {monthLabel} ganha uma nova versão)</span>
                  )}
                </div>
                <Button onClick={generateSelected} disabled={busy || selectedRows.length === 0}>
                  <FileText className="h-4 w-4" />
                  {busy ? "Gerando..." : `Gerar ${selectedRows.length} demonstrativo(s)`}
                </Button>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
