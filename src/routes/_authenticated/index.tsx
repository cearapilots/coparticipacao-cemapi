import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, FileDown, FileSpreadsheet, FileText,
  Info, Scale, TrendingDown, TrendingUp, Users2, Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { getMonthCenter } from "@/lib/month-center.functions";
import { getDashboard } from "@/lib/dashboard.functions";
import { getMyRoles } from "@/lib/settings.functions";
import { generateEmployeeStatementPdf } from "@/lib/employee-statements.functions";
import { generatePayrollXlsx, getPayrollExportDownloadUrl } from "@/lib/payroll-exports.functions";
import { centsToMoney } from "@/lib/calc/money";
import { addMonths, formatMonthPtBR } from "@/lib/calc/date";
import { downloadFromUrl } from "@/lib/download";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loading } from "@/components/ui/spinner";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { Stepper, type Step } from "@/components/stepper";
import { MonthHistoryChart } from "@/components/month-history-chart";
import { EmptyState } from "@/components/empty-state";

type Search = { mes?: string };

export const Route = createFileRoute("/_authenticated/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    mes: typeof s.mes === "string" && /^\d{4}-\d{2}$/.test(s.mes) ? s.mes : undefined,
  }),
  component: MonthCenterPage,
});

type Center = Awaited<ReturnType<typeof getMonthCenter>>;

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
        <AlertTitle>Não foi possível carregar a Central do mês</AlertTitle>
        <AlertDescription>{(centerQ.error as Error)?.message ?? "Tente recarregar a página."}</AlertDescription>
      </Alert>
    );
  }
  if (!c) return <Loading label="Carregando o mês..." />;

  const closed = c.month_status === "closed" || c.month_status === "exported";
  const nextPdf = formatMonthPtBR(addMonths(c.focus_month, 2));
  const steps = buildSteps(c, canAct, xlsxMut.isPending, () => xlsxMut.mutate());
  const allDone = steps.every((s) => s.state === "done");

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Central do mês · ${formatMonthPtBR(c.focus_month)}`}
        description={
          <>
            Competência {formatMonthPtBR(c.focus_month)} · vem no PDF da Unimed de{" "}
            {formatMonthPtBR(c.expected_billing_month)}
          </>
        }
        actions={
          <div className="flex items-center gap-2">
            {!c.is_auto && (
              <Button variant="ghost" size="sm" onClick={() => navigate({ search: {} })}>
                Voltar ao mês atual
              </Button>
            )}
            <Input
              type="month"
              aria-label="Ver outro mês"
              value={ym(c.focus_month)}
              onChange={(e) => e.target.value && navigate({ search: { mes: e.target.value } })}
              className="w-40"
            />
          </div>
        }
      />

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

      {closed && canAct && (
        <ExcelCard c={c} pending={xlsxMut.isPending} onExcel={() => xlsxMut.mutate()} />
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Rotina de {formatMonthPtBR(c.focus_month)}</CardTitle>
            <CardDescription>
              {allDone
                ? `Tudo pronto. Próximo passo: importar o PDF da Unimed de ${nextPdf} quando chegar.`
                : "Siga as etapas na ordem. Cada uma mostra o que falta."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Stepper steps={steps} />
            {allDone && canAct && (
              <Button asChild variant="outline" size="sm">
                <Link to="/importacoes">
                  Importar o PDF de {nextPdf} <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <StatCard
            label={`Total a descontar em ${formatMonthPtBR(c.focus_month)}`}
            value={centsToMoney(c.totals.total_deduct_cents)}
            hint={`${c.totals.employees_with_deduct} colaborador(es) com desconto`}
            icon={Wallet}
            tone="primary"
          />
          <DeltaCard c={c} />
          <AttentionCard c={c} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Últimos 6 meses</CardTitle>
          <CardDescription>
            Quanto a Unimed lançou em cada competência e quanto foi descontado na folha do mesmo mês.
            Em {formatMonthPtBR(c.focus_month)}: lançado{" "}
            {centsToMoney(c.history[c.history.length - 1]?.lancado_cents ?? 0)} · descontado{" "}
            {centsToMoney(c.history[c.history.length - 1]?.descontado_cents ?? 0)}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <MonthHistoryChart data={c.history} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Resumo de descontos do mês</CardTitle>
              <CardDescription>
                Quem tem desconto em {formatMonthPtBR(c.focus_month)}. O PDF é o demonstrativo individual.
              </CardDescription>
            </div>
            {dashQ.data && (
              <Badge variant="secondary">
                {dashQ.data.deduct_breakdown.length} colaborador(es) · {centsToMoney(dashQ.data.total_deduct_cents)}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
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
                  {canAct && <TableHead className="text-right">Demonstrativo</TableHead>}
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
                        <span className="ml-1 text-xs text-muted-foreground">({r.payroll_code})</span>
                      ) : (
                        <Badge variant="warning" className="ml-2">sem código folha</Badge>
                      )}
                      {r.has_carryover && <Badge variant="outline" className="ml-2">Saldo de mês anterior</Badge>}
                      {r.capped && <Badge variant="warning" className="ml-1">Atingiu o teto</Badge>}
                    </TableCell>
                    <TableCell className="text-right font-semibold">{centsToMoney(r.amount_to_deduct_cents)}</TableCell>
                    {canAct && (
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={statementMut.isPending && statementMut.variables === r.employee_id}
                          onClick={() => statementMut.mutate(r.employee_id)}
                        >
                          <FileDown className="h-4 w-4" />
                          {statementMut.isPending && statementMut.variables === r.employee_id ? "Gerando..." : "PDF"}
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
              <tfoot>
                <TableRow>
                  <TableCell className="font-semibold">Total ({dashQ.data.deduct_breakdown.length})</TableCell>
                  <TableCell className="text-right font-semibold">{centsToMoney(dashQ.data.total_deduct_cents)}</TableCell>
                  {canAct && <TableCell />}
                </TableRow>
              </tfoot>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function buildSteps(c: Center, canAct: boolean, xlsxPending: boolean, onExcel: () => void): Step[] {
  const month = formatMonthPtBR(c.focus_month);
  const billing = formatMonthPtBR(c.expected_billing_month);
  const b = c.batch;
  const confirmed = b?.status === "confirmed";
  const closed = c.month_status === "closed" || c.month_status === "exported";
  const alertsCount =
    c.alerts.no_payroll_code.length + c.alerts.inactive_with_deduct.length +
    (b?.pdf_diff_cents ? 1 : 0);

  const steps: Step[] = [];

  steps.push(
    b
      ? {
          key: "pdf",
          title: "PDF da Unimed importado",
          state: "done",
          description: `${b.source_file_name} · ${b.total_items} titular(es)${b.uploaded_at ? ` · em ${fmtDate(b.uploaded_at)}` : ""}`,
        }
      : {
          key: "pdf",
          title: "Importar o PDF da Unimed",
          state: "current",
          description: `Aguardando o PDF de ${billing} (competência ${month}). Costuma chegar por volta do dia 20.`,
          action: canAct ? (
            <Button asChild size="sm">
              <Link to="/importacoes">Importar PDF <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          ) : undefined,
        },
  );

  steps.push(
    confirmed
      ? { key: "lote", title: "Lote revisado e confirmado", state: "done" }
      : b
        ? {
            key: "lote",
            title: "Revisar e confirmar o lote",
            state: b.pending_items > 0 ? "warning" : "current",
            description:
              b.pending_items > 0
                ? `${b.pending_items} titular(es) sem colaborador associado. Associe ou cadastre antes de confirmar.`
                : "Todos os titulares foram reconhecidos. Confira e confirme.",
            action: canAct ? (
              <Button asChild size="sm">
                <Link to="/importacoes/$id" params={{ id: b.id }}>Abrir o lote <ArrowRight className="h-4 w-4" /></Link>
              </Button>
            ) : undefined,
          }
        : { key: "lote", title: "Revisar e confirmar o lote", state: "todo" },
  );

  steps.push(
    confirmed
      ? {
          key: "conferencia",
          title: "Conferência dos valores",
          state: alertsCount > 0 ? "warning" : "done",
          description:
            `${centsToMoney(c.totals.total_deduct_cents)} para ${c.totals.employees_with_deduct} colaborador(es)` +
            (alertsCount > 0 ? ` · ${alertsCount} ponto(s) de atenção ao lado` : " · nenhum ponto de atenção"),
        }
      : { key: "conferencia", title: "Conferência dos valores", state: "todo" },
  );

  if (c.month_status === "exported" && c.official_export) {
    steps.push({
      key: "fechamento",
      title: "Mês fechado e Excel oficial gerado",
      state: "done",
      description: `Fechado em ${fmtDate(c.closed_at)} · Excel gerado em ${fmtDate(c.official_export.generated_at)}`,
      action: canAct ? (
        <Button size="sm" variant="outline" onClick={onExcel} disabled={xlsxPending}>
          <FileSpreadsheet className="h-4 w-4" />{xlsxPending ? "Baixando..." : "Baixar Excel"}
        </Button>
      ) : undefined,
    });
  } else if (closed) {
    steps.push({
      key: "fechamento",
      title: "Gerar o Excel oficial",
      state: "current",
      description: `Mês fechado em ${fmtDate(c.closed_at)}. Falta gerar o Excel oficial (mesmos valores da prévia).`,
      action: canAct ? (
        <Button size="sm" onClick={onExcel} disabled={xlsxPending}>
          <FileSpreadsheet className="h-4 w-4" />{xlsxPending ? "Gerando..." : "Gerar Excel oficial"}
        </Button>
      ) : undefined,
    });
  } else {
    steps.push({
      key: "fechamento",
      title: "Fechar o mês e gerar o Excel",
      state: confirmed ? "current" : "todo",
      description: confirmed ? "Confira a prévia e feche. O Excel oficial é baixado na hora." : undefined,
      action: confirmed && canAct ? (
        <Button asChild size="sm">
          <Link to="/fechamento" search={{ mes: ym(c.focus_month) }}>Ir para o fechamento <ArrowRight className="h-4 w-4" /></Link>
        </Button>
      ) : undefined,
    });
  }

  if (c.statements.visible) {
    const { generated, expected } = c.statements;
    const done = closed && expected != null && generated >= expected;
    steps.push({
      key: "demonstrativos",
      title: "Demonstrativos individuais",
      state: done ? "done" : closed ? "current" : "todo",
      description: closed
        ? expected != null
          ? `${generated} de ${expected} gerado(s) (no mês anterior foram ${expected}).`
          : `${generated} gerado(s) neste mês.`
        : "Depois do fechamento.",
      action: closed && canAct ? (
        <Button asChild size="sm" variant={done ? "outline" : "default"}>
          <Link to="/demonstrativos" search={{ mes: ym(c.focus_month) }}>
            <FileText className="h-4 w-4" />{done ? "Ver demonstrativos" : "Gerar demonstrativos"}
          </Link>
        </Button>
      ) : undefined,
    });
  }

  return steps;
}

function ExcelCard({ c, pending, onExcel }: { c: Center; pending: boolean; onExcel: () => void }) {
  const month = formatMonthPtBR(c.focus_month);
  return (
    <Card className="border-primary/25 bg-primary/5 shadow-sm">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <div className="font-semibold">Excel da folha de {month}</div>
            <div className="text-sm text-muted-foreground">
              {c.official_export
                ? `Excel oficial gerado em ${fmtDate(c.official_export.generated_at)}.`
                : "Mês fechado. O Excel oficial ainda não foi gerado: um clique gera e baixa."}{" "}
              {centsToMoney(c.totals.total_deduct_cents)} para {c.totals.employees_with_deduct} colaborador(es).
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onExcel} disabled={pending}>
            <FileSpreadsheet className="h-4 w-4" />
            {pending ? "Preparando..." : c.official_export ? "Baixar Excel do mês" : "Gerar Excel oficial"}
          </Button>
          {c.statements.visible && (
            <Button asChild variant="outline">
              <Link to="/demonstrativos" search={{ mes: ym(c.focus_month) }}>
                <FileText className="h-4 w-4" />
                Demonstrativos ({c.statements.generated}
                {c.statements.expected != null ? `/${c.statements.expected}` : ""})
              </Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function DeltaCard({ c }: { c: Center }) {
  const prevLabel = formatMonthPtBR(c.prev_month);
  if (!c.totals.prev_has_data) {
    return <StatCard label={`Comparado a ${prevLabel}`} value="—" hint="Sem dados do mês anterior" icon={Scale} />;
  }
  const delta = c.totals.total_deduct_cents - c.totals.prev_total_deduct_cents;
  const Icon = delta >= 0 ? TrendingUp : TrendingDown;
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  return (
    <StatCard
      label={`Comparado a ${prevLabel}`}
      value={`${sign}${centsToMoney(Math.abs(delta))}`}
      hint={`${prevLabel}: ${centsToMoney(c.totals.prev_total_deduct_cents)}`}
      icon={Icon}
    />
  );
}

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
        <CardTitle className="text-sm">Pontos de atenção</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {items.length === 0 ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-success" />
            Nenhum ponto de atenção neste mês.
          </div>
        ) : (
          items.map((it) => (
            <div key={it.key} className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>{it.text}</div>
            </div>
          ))
        )}
        {capped.length > 0 && (
          <div className="flex gap-2 border-t pt-3 text-muted-foreground">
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
