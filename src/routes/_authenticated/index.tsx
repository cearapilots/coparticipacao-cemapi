import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { ReactNode } from "react";
import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, CalendarClock, CheckCircle2, Circle, CircleDashed,
  FileDown, FileSpreadsheet, FileText, Info, Lock, Minus, Upload, Users2,
} from "lucide-react";
import { toast } from "sonner";
import { getMonthCenter } from "@/lib/month-center.functions";
import { getDashboard } from "@/lib/dashboard.functions";
import { getMyRoles } from "@/lib/settings.functions";
import { generateEmployeeStatementPdf } from "@/lib/employee-statements.functions";
import { generatePayrollXlsx, getPayrollExportDownloadUrl } from "@/lib/payroll-exports.functions";
import { centsToMoney } from "@/lib/calc/money";
import { addMonths, formatMonthPtBR } from "@/lib/calc/date";
import { monthLong, monthShort } from "@/lib/month-labels";
import { downloadFromUrl } from "@/lib/download";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loading } from "@/components/ui/spinner";
import { Stepper, type Step } from "@/components/stepper";
import { MonthHistoryChart } from "@/components/month-history-chart";
import { EmptyState } from "@/components/empty-state";
import { NauticalChart } from "@/components/brand";
import { cn } from "@/lib/utils";

type Search = { mes?: string };

export const Route = createFileRoute("/_authenticated/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    mes: typeof s.mes === "string" && /^\d{4}-\d{2}$/.test(s.mes) ? s.mes : undefined,
  }),
  component: MonthCenterPage,
});

type Center = Awaited<ReturnType<typeof getMonthCenter>>;
type BtnVariant = NonNullable<ButtonProps["variant"]>;

/** Etapa da tela inicial: texto curto na rota, explicação e botão no "Próximo passo". */
interface HomeStep extends Step {
  detail?: string;
  cta?: (variant: BtnVariant) => ReactNode;
}

const ym = (month: string) => month.slice(0, 7);
const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR") : "";

function MonthCenterPage() {
  const { mes } = Route.useSearch();
  const navigate = useNavigate({ from: "/" });
  const qc = useQueryClient();

  const fetchCenter = useServerFn(getMonthCenter);
  const fetchDashboard = useServerFn(getDashboard);
  const fetchRoles = useServerFn(getMyRoles);
  const genXlsx = useServerFn(generatePayrollXlsx);
  const getXlsxUrl = useServerFn(getPayrollExportDownloadUrl);
  const genStatement = useServerFn(generateEmployeeStatementPdf);

  const { data: roles = [] } = useQuery({ queryKey: ["my-roles"], queryFn: () => fetchRoles() });
  const canAct = roles.includes("admin") || roles.includes("rh");

  const centerQ = useQuery({
    queryKey: ["month-center", mes ?? "auto"],
    queryFn: () => fetchCenter({ data: { month: mes ? `${mes}-01` : null } }),
  });
  const c = centerQ.data;
  const focus = c?.focus_month;

  const dashQ = useQuery({
    queryKey: ["dashboard", focus],
    queryFn: () => fetchDashboard({ data: { month: focus! } }),
    enabled: !!focus,
  });

  const xlsxMut = useMutation({
    mutationFn: async () => {
      if (!c) throw new Error("Dados do mês ainda carregando.");
      const [y, m] = c.focus_month.split("-");
      if (c.official_export) {
        const r = await getXlsxUrl({ data: { export_id: c.official_export.id } });
        return { url: r.download_url, name: `coparticipacao_contabilidade_${y}_${m}.xlsx`, generated: false, warnings: [] as string[] };
      }
      const r = await genXlsx({ data: { payroll_month: c.focus_month, mode: "closed" } });
      return { url: r.download_url, name: r.file_name, generated: true, warnings: r.warnings ?? [] };
    },
    onSuccess: async (r) => {
      await downloadFromUrl(r.url, r.name);
      if (r.generated) toast.success("Excel oficial gerado e baixado.");
      if (r.warnings.length) toast.warning(`${r.warnings.length} aviso(s): ${r.warnings.slice(0, 2).join("; ")}`);
      qc.invalidateQueries({ queryKey: ["month-center"] });
      qc.invalidateQueries({ queryKey: ["payroll-exports"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const statementMut = useMutation({
    mutationFn: (employeeId: string) =>
      genStatement({ data: { employee_id: employeeId, reference_month: focus! } }),
    onSuccess: async (r) => {
      await downloadFromUrl(r.download_url, r.file_name);
      toast.success(`PDF gerado: ${r.file_name}`);
      qc.invalidateQueries({ queryKey: ["month-center"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (centerQ.isError) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Não foi possível carregar o mês</AlertTitle>
        <AlertDescription>{(centerQ.error as Error)?.message ?? "Tente recarregar a página."}</AlertDescription>
      </Alert>
    );
  }
  if (!c) return <Loading label="Carregando o mês..." />;

  const steps = buildSteps(c, canAct, xlsxMut.isPending, () => xlsxMut.mutate());
  const pickMonth = (m: string) =>
    navigate({ search: ym(m) === ym(c.auto_focus_month) ? {} : { mes: ym(m) } });

  return (
    <div className="space-y-6">
      <MonthRail c={c} onPick={pickMonth} onBack={() => navigate({ search: {} })} />

      {c.open_past_months.length > 0 && (
        <Alert variant="warning">
          <CalendarClock className="h-4 w-4" />
          <AlertTitle>
            {c.open_past_months.map(formatMonthPtBR).join(", ")}{" "}
            {c.open_past_months.length > 1 ? "ainda estão abertos" : "ainda está aberto"}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              Os valores já estão calculados; falta só registrar o fechamento para o histórico
              ficar em ordem.
            </span>
            {canAct && (
              <Button asChild size="sm">
                <Link to="/fechamento" search={{ mes: ym(c.open_past_months[0]) }}>
                  Fechar {formatMonthPtBR(c.open_past_months[0])} <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {canAct && c.pending_batches.length > 0 && (
        <Alert>
          <Info className="h-4 w-4" />
          <AlertTitle>Outro lote aguardando revisão</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2">
            {c.pending_batches.map((b) => (
              <Button key={b.id} asChild size="sm" variant="outline">
                <Link to="/importacoes/$id" params={{ id: b.id }}>
                  {b.source_file_name}
                  {b.competence_month ? ` · ${formatMonthPtBR(b.competence_month)}` : ""}
                </Link>
              </Button>
            ))}
          </AlertDescription>
        </Alert>
      )}

      <MonthStatement
        c={c}
        steps={steps}
        canAct={canAct}
        xlsxPending={xlsxMut.isPending}
        onExcel={() => xlsxMut.mutate()}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg">Descontos de {formatMonthPtBR(c.focus_month)}</CardTitle>
                <CardDescription className="mt-1">
                  Quem tem desconto na folha deste mês. O PDF é o demonstrativo individual.
                </CardDescription>
              </div>
              {dashQ.data && (
                <Badge variant="secondary">
                  {dashQ.data.deduct_breakdown.length} colaborador(es) · {centsToMoney(dashQ.data.total_deduct_cents)}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="px-3 sm:px-6">
            {!dashQ.data ? (
              <Loading />
            ) : dashQ.data.deduct_breakdown.length === 0 ? (
              <EmptyState icon={Users2} title="Nenhum colaborador com desconto neste mês" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Colaborador</TableHead>
                    <TableHead className="text-right">Valor a descontar</TableHead>
                    {canAct && (
                      <TableHead className="text-right">
                        <span className="hidden sm:inline">Demonstrativo</span>
                        <span className="sm:hidden">PDF</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dashQ.data.deduct_breakdown.map((r: any) => (
                    <TableRow key={r.employee_id}>
                      <TableCell className="font-medium">
                        <Link to="/colaboradores/$id" params={{ id: r.employee_id }} className="hover:underline">
                          {r.full_name}
                        </Link>
                        {r.payroll_code ? (
                          <>
                            {" "}
                            <span className="text-xs text-muted-foreground">({r.payroll_code})</span>
                          </>
                        ) : (
                          <Badge variant="warning" className="ml-2">sem código folha</Badge>
                        )}
                        {r.has_carryover && (
                          <Badge variant="outline" className="ml-2">
                            <span className="sm:hidden">Saldo anterior</span>
                            <span className="hidden sm:inline">Saldo de mês anterior</span>
                          </Badge>
                        )}
                        {r.capped && <Badge variant="warning" className="ml-1">Atingiu o teto</Badge>}
                      </TableCell>
                      <TableCell className="text-right font-semibold">{centsToMoney(r.amount_to_deduct_cents)}</TableCell>
                      {canAct && (
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="px-2.5 sm:px-3.5"
                            title={`Demonstrativo de ${r.full_name}`}
                            disabled={statementMut.isPending && statementMut.variables === r.employee_id}
                            onClick={() => statementMut.mutate(r.employee_id)}
                          >
                            <FileDown className="h-4 w-4" />
                            <span className="sr-only sm:not-sr-only">
                              {statementMut.isPending && statementMut.variables === r.employee_id ? "Gerando..." : "PDF"}
                            </span>
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
                <tfoot>
                  <TableRow className="border-t-2 hover:bg-transparent">
                    <TableCell className="font-semibold">Total ({dashQ.data.deduct_breakdown.length})</TableCell>
                    <TableCell className="text-right font-semibold">{centsToMoney(dashQ.data.total_deduct_cents)}</TableCell>
                    {canAct && <TableCell />}
                  </TableRow>
                </tfoot>
              </Table>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <AttentionCard c={c} />
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Últimos 6 meses</CardTitle>
              <CardDescription className="mt-1">
                Lançado pela Unimed em cada competência x descontado na folha do mesmo mês.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MonthHistoryChart data={c.history} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Linha do tempo das competências ─────────────────────────

const RAIL: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; tone: string }> = {
  exported: { label: "fechado, Excel gerado", icon: CheckCircle2, tone: "text-success" },
  closed: { label: "fechado", icon: Lock, tone: "text-success" },
  projected: { label: "aberto", icon: CircleDashed, tone: "text-warning" },
  none: { label: "sem lançamentos", icon: Circle, tone: "text-muted-foreground/60" },
  next: { label: "próxima competência", icon: CalendarClock, tone: "text-muted-foreground" },
};

function MonthRail({ c, onPick, onBack }: { c: Center; onPick: (month: string) => void; onBack: () => void }) {
  const months = [
    ...c.history.map((h) => ({ month: h.month, status: h.status as string })),
    { month: addMonths(c.focus_month, 1), status: "next" },
  ];
  // Sem rolagem horizontal (no celular ela fazia o Chrome afastar o zoom da
  // página inteira): os botões quebram linha e, em tela estreita, só os
  // 4 meses mais próximos aparecem.
  return (
    <nav aria-label="Competências" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {months.map((m, i) => {
          const active = m.month === c.focus_month;
          const meta = RAIL[m.status] ?? RAIL.none;
          const short = monthShort(m.month);
          return (
            <button
              key={m.month}
              type="button"
              onClick={() => onPick(m.month)}
              aria-current={active ? "date" : undefined}
              title={`${formatMonthPtBR(m.month)}: ${meta.label}`}
              className={cn(
                "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                i < months.length - 4 && "hidden sm:flex",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground",
              )}
            >
              <meta.icon className={cn("h-3.5 w-3.5", !active && meta.tone)} />
              <span className="font-medium">{short.name}</span>
              <span className="text-xs opacity-70">{short.year}</span>
              <span className="sr-only">: {meta.label}</span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <span className="hidden text-xs text-muted-foreground sm:inline">Outro mês</span>
        {!c.is_auto && (
          <Button variant="ghost" size="sm" onClick={onBack}>
            Voltar ao mês atual
          </Button>
        )}
        <Input
          type="month"
          aria-label="Ver outro mês"
          title="Ver outro mês"
          value={ym(c.focus_month)}
          onChange={(e) => e.target.value && onPick(`${e.target.value}-01`)}
          className="h-8 w-[9.5rem] rounded-full text-sm"
        />
      </div>
    </nav>
  );
}

// ───────────────────────── Painel do mês (verde) + rota ─────────────────────────

const STATUS_PILL: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  exported: { label: "Fechado · Excel gerado", icon: FileSpreadsheet },
  closed: { label: "Fechado", icon: Lock },
  projected: { label: "Aberto", icon: CircleDashed },
  none: { label: "Sem lançamentos", icon: Circle },
};

/** "R$ 3.856,88" com o símbolo menor, para o valor em destaque. */
function BigMoney({ cents }: { cents: number }) {
  const [symbol, ...rest] = centsToMoney(cents).split(/\s/);
  return (
    <>
      <span className="mr-2 align-[0.35em] text-[0.42em] font-medium opacity-75">{symbol}</span>
      {rest.join(" ")}
    </>
  );
}

function DeltaPill({ c }: { c: Center }) {
  const prev = formatMonthPtBR(c.prev_month);
  const base = "inline-flex items-center gap-1 rounded-full bg-hero-foreground/10 px-2.5 py-1 text-xs font-medium";
  if (!c.totals.prev_has_data) return <span className={base}>Sem dados de {prev}</span>;
  const delta = c.totals.total_deduct_cents - c.totals.prev_total_deduct_cents;
  const Icon = delta > 0 ? ArrowUpRight : delta < 0 ? ArrowDownRight : Minus;
  return (
    <span className={base} title={`${prev}: ${centsToMoney(c.totals.prev_total_deduct_cents)}`}>
      <Icon className="h-3.5 w-3.5" />
      {delta === 0
        ? `Igual a ${prev}`
        : `${centsToMoney(Math.abs(delta))} ${delta > 0 ? "a mais" : "a menos"} que ${prev}`}
    </span>
  );
}

function MonthStatement({ c, steps, canAct, xlsxPending, onExcel }: {
  c: Center;
  steps: HomeStep[];
  canAct: boolean;
  xlsxPending: boolean;
  onExcel: () => void;
}) {
  const closed = c.month_status === "closed" || c.month_status === "exported";
  // Próximo passo: a primeira etapa a fazer. Avisos sem ação (ex.: alguém
  // sem código folha) não travam a rotina; aparecem em "Pontos de atenção".
  const next = steps.find((s) => s.state === "current" || (s.state === "warning" && s.cta));
  const nextPdf = monthLong(addMonths(c.focus_month, 2));
  const showExcelShortcut = closed && canAct && next?.key !== "fechamento";
  const doneCount = steps.filter((s) => s.state === "done").length;
  const pill = STATUS_PILL[c.month_status] ?? STATUS_PILL.none;

  return (
    <section aria-labelledby="mes-titulo" className="overflow-hidden rounded-3xl border bg-card shadow-xs">
      <div className="relative overflow-hidden bg-hero px-6 py-7 text-hero-foreground md:px-9 md:py-9">
        <NauticalChart />
        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-hero-foreground/70">
                Competência
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-hero-foreground/10 px-2.5 py-0.5 text-xs font-medium">
                <pill.icon className="h-3.5 w-3.5" />
                {pill.label}
              </span>
            </div>
            <h1 id="mes-titulo" className="mt-2 font-display text-4xl font-semibold tracking-tight md:text-5xl">
              {monthLong(c.focus_month, true)}
            </h1>
            <p className="mt-2 text-sm text-hero-foreground/75">
              Vem no PDF da Unimed de {monthLong(c.expected_billing_month)}.
            </p>

            <div className="mt-8">
              <div className="text-xs font-medium text-hero-foreground/70">Total a descontar na folha</div>
              <div className="mt-1 font-display text-5xl font-semibold leading-none tracking-tight md:text-6xl">
                <BigMoney cents={c.totals.total_deduct_cents} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-hero-foreground/85">
                <span className="inline-flex items-center gap-1.5">
                  <Users2 className="h-4 w-4" />
                  {c.totals.employees_with_deduct} colaborador(es) com desconto
                </span>
                {/* Sem lançamentos ainda (aguardando PDF): comparar com o mês anterior só confunde. */}
                {c.month_status !== "none" && <DeltaPill c={c} />}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-hero-foreground/15 bg-hero-foreground/[0.07] p-5 backdrop-blur-[2px] md:p-6">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-hero-foreground/75">
              <span aria-hidden className="h-2 w-2 rounded-full bg-brand" />
              {next ? "Próximo passo" : "Tudo em dia"}
            </div>
            <div className="mt-2 font-display text-2xl font-semibold leading-tight">
              {next ? next.title : `${formatMonthPtBR(c.focus_month)} concluído`}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-hero-foreground/80">
              {next
                ? next.detail ?? next.description
                : `Agora é aguardar o PDF da Unimed de ${nextPdf}; ele costuma chegar por volta do dia 20.`}
            </p>
            {canAct && (
              <div className="mt-5 flex flex-wrap gap-2">
                {next?.cta?.("brand")}
                {!next && (
                  <Button asChild variant="brand">
                    <Link to="/importacoes">
                      <Upload className="h-4 w-4" />Importar PDF de {formatMonthPtBR(addMonths(c.focus_month, 2))}
                    </Link>
                  </Button>
                )}
                {showExcelShortcut && (
                  <Button variant="onDark" onClick={onExcel} disabled={xlsxPending}>
                    <FileSpreadsheet className="h-4 w-4" />
                    {xlsxPending ? "Preparando..." : c.official_export ? "Baixar Excel do mês" : "Gerar Excel oficial"}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="px-6 py-6 md:px-9 md:py-7">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Rota do mês</h2>
          <span className="text-xs text-muted-foreground">
            {doneCount} de {steps.length} etapas concluídas
          </span>
        </div>
        <Stepper steps={steps.map(({ cta: _cta, detail: _detail, ...s }) => s)} />
      </div>
    </section>
  );
}

function buildSteps(c: Center, canAct: boolean, xlsxPending: boolean, onExcel: () => void): HomeStep[] {
  const month = formatMonthPtBR(c.focus_month);
  const billing = formatMonthPtBR(c.expected_billing_month);
  const b = c.batch;
  const confirmed = b?.status === "confirmed";
  const closed = c.month_status === "closed" || c.month_status === "exported";
  const alertsCount =
    c.alerts.no_payroll_code.length + c.alerts.inactive_with_deduct.length +
    (b?.pdf_diff_cents ? 1 : 0);
  const act = (render: (v: BtnVariant) => ReactNode) => (canAct ? render : undefined);

  const steps: HomeStep[] = [];

  steps.push(
    b
      ? {
          key: "pdf",
          title: "PDF importado",
          state: "done",
          description: `${b.total_items} titular(es)${b.uploaded_at ? ` · ${fmtDate(b.uploaded_at)}` : ""}`,
        }
      : {
          key: "pdf",
          title: "Importar o PDF da Unimed",
          state: "current",
          description: `PDF de ${billing}`,
          detail: `Aguardando o PDF de ${billing} (competência ${month}). Costuma chegar por volta do dia 20.`,
          cta: act((v) => (
            <Button asChild variant={v}>
              <Link to="/importacoes"><Upload className="h-4 w-4" />Importar PDF</Link>
            </Button>
          )),
        },
  );

  steps.push(
    confirmed
      ? { key: "lote", title: "Lote confirmado", state: "done", description: "Titulares revisados" }
      : b
        ? {
            key: "lote",
            title: "Revisar e confirmar o lote",
            state: b.pending_items > 0 ? "warning" : "current",
            description:
              b.pending_items > 0 ? `${b.pending_items} sem colaborador associado` : "Todos reconhecidos",
            detail:
              b.pending_items > 0
                ? `${b.pending_items} titular(es) sem colaborador associado. Associe ou cadastre antes de confirmar.`
                : "Todos os titulares foram reconhecidos. Confira e confirme.",
            cta: act((v) => (
              <Button asChild variant={v}>
                <Link to="/importacoes/$id" params={{ id: b.id }}>Abrir o lote <ArrowRight className="h-4 w-4" /></Link>
              </Button>
            )),
          }
        : { key: "lote", title: "Revisar o lote", state: "todo", description: "Depois do PDF" },
  );

  steps.push(
    confirmed
      ? {
          key: "conferencia",
          title: "Conferência",
          state: alertsCount > 0 ? "warning" : "done",
          description:
            alertsCount > 0 ? `${alertsCount} ponto(s) de atenção abaixo` : "Nenhum ponto de atenção",
        }
      : { key: "conferencia", title: "Conferência", state: "todo", description: "Depois do lote" },
  );

  if (c.month_status === "exported" && c.official_export) {
    steps.push({
      key: "fechamento",
      title: "Mês fechado",
      state: "done",
      description: `Excel gerado em ${fmtDate(c.official_export.generated_at)}`,
    });
  } else if (closed) {
    steps.push({
      key: "fechamento",
      title: "Gerar o Excel oficial",
      state: "current",
      description: `Fechado em ${fmtDate(c.closed_at)} · falta o Excel`,
      detail: `Mês fechado em ${fmtDate(c.closed_at)}. Falta gerar o Excel oficial (mesmos valores da prévia).`,
      cta: act((v) => (
        <Button variant={v} onClick={onExcel} disabled={xlsxPending}>
          <FileSpreadsheet className="h-4 w-4" />{xlsxPending ? "Gerando..." : "Gerar Excel oficial"}
        </Button>
      )),
    });
  } else {
    steps.push({
      key: "fechamento",
      title: "Fechar o mês",
      state: confirmed ? "current" : "todo",
      description: confirmed ? "Prévia pronta para conferir" : "Depois da conferência",
      detail: "Confira a prévia e feche. O Excel oficial é baixado na hora.",
      cta: confirmed
        ? act((v) => (
            <Button asChild variant={v}>
              <Link to="/fechamento" search={{ mes: ym(c.focus_month) }}>
                Ir para o fechamento <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          ))
        : undefined,
    });
  }

  if (c.statements.visible) {
    const { generated, expected } = c.statements;
    const done = closed && expected != null && generated >= expected;
    steps.push({
      key: "demonstrativos",
      title: "Demonstrativos",
      state: done ? "done" : closed ? "current" : "todo",
      description: closed
        ? expected != null
          ? `${generated} de ${expected} gerado(s)`
          : `${generated} gerado(s)`
        : "Depois do fechamento",
      detail: closed
        ? expected != null
          ? `${generated} de ${expected} gerado(s) (no mês anterior foram ${expected}).`
          : `${generated} gerado(s) neste mês.`
        : undefined,
      cta: closed
        ? act((v) => (
            <Button asChild variant={v}>
              <Link to="/demonstrativos" search={{ mes: ym(c.focus_month) }}>
                <FileText className="h-4 w-4" />{done ? "Ver demonstrativos" : "Gerar demonstrativos"}
              </Link>
            </Button>
          ))
        : undefined,
    });
  }

  return steps;
}

// ───────────────────────── Pontos de atenção ─────────────────────────

function AttentionCard({ c }: { c: Center }) {
  const items: { key: string; text: React.ReactNode }[] = [];
  const names = (list: { id: string; name: string }[]) => (
    <>
      {list.map((p, i) => (
        <span key={p.id}>
          {i > 0 && ", "}
          <Link to="/colaboradores/$id" params={{ id: p.id }} className="font-medium underline-offset-2 hover:underline">
            {p.name}
          </Link>
        </span>
      ))}
    </>
  );
  if (c.alerts.no_payroll_code.length > 0) {
    items.push({
      key: "code",
      text: <>Sem código da folha: {names(c.alerts.no_payroll_code)}. No Excel o código sai em branco.</>,
    });
  }
  if (c.alerts.inactive_with_deduct.length > 0) {
    items.push({
      key: "inactive",
      text: <>Inativo com desconto no mês: {names(c.alerts.inactive_with_deduct)}. Colaboradores inativos não entram no Excel.</>,
    });
  }
  if (c.batch?.pdf_diff_cents) {
    items.push({
      key: "diff",
      text: <>A soma dos titulares difere do "Total Cobrado Empresa" em {centsToMoney(c.batch.pdf_diff_cents)}.</>,
    });
  }
  const capped = c.alerts.capped;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Pontos de atenção</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {items.length === 0 ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-success" />
            Nenhum ponto de atenção neste mês.
          </div>
        ) : (
          items.map((it) => (
            <div key={it.key} className="flex gap-2.5 rounded-xl bg-warning/8 p-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>{it.text}</div>
            </div>
          ))
        )}
        {capped.length > 0 && (
          <div className="flex gap-2.5 border-t pt-3 text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              Atingiram o teto ({capped.length}): {names(capped)}. O que passou do teto fica para o mês seguinte.
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
