import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertTriangle, CheckCircle2, Pencil, MoreHorizontal, Check, UserPlus, ArrowLeft, EyeOff, Undo2,
  Users, Receipt, Link2,
} from "lucide-react";
import { Loading } from "@/components/ui/spinner";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { centsToMoney, centsToDecimalString, moneyToCents } from "@/lib/calc/money";
import { formatMonthPtBR, toMonthISO } from "@/lib/calc/date";
import { normalizeName } from "@/lib/calc/name";
import {
  getImportBatchDetails, updateImportItemMatch, ignoreImportItem,
  confirmImportBatch, cancelImportBatch, updateImportItemAmount, updateImportItemInstallments,
} from "@/lib/imports.functions";
import { listEmployees, upsertEmployee, upsertAlias } from "@/lib/employees.functions";
import { getMyRoles } from "@/lib/settings.functions";

export const Route = createFileRoute("/_authenticated/importacoes/$id")({
  component: BatchDetail,
});

type BatchItem = {
  id: string;
  raw_employee_name: string;
  raw_text_reference: string | null;
  matched_employee_id: string | null;
  match_status: string | null;
  match_confidence: number | string | null;
  amount_cents: number | null;
  corrected_amount_cents: number | null;
  installment_count_override: number | null;
  suggested_installment_count: number | null;
  review_status: string | null;
  notes: string | null;
};

type DialogKind = "match" | "amount" | "installments" | "ignore";

type NewEmployeeForm = {
  full_name: string;
  section: string; // "codigo|nome"
  payroll_code: string;
  registration_number: string;
  role: string;
};

function matchStatusBadge(s: string | null) {
  const map: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" | "success" | "warning" }> = {
    auto_matched: { label: "Automático", variant: "success" },
    manually_matched: { label: "Manual", variant: "secondary" },
    needs_review: { label: "Revisar", variant: "warning" },
    not_found: { label: "Não encontrado", variant: "destructive" },
    ignored: { label: "Ignorado", variant: "outline" },
  };
  const m = map[s ?? ""] ?? { label: s ?? "—", variant: "outline" as const };
  return <Badge variant={m.variant}>{m.label}</Badge>;
}

const effectiveAmount = (it: { amount_cents: number | null; corrected_amount_cents?: number | null }) =>
  it.corrected_amount_cents ?? it.amount_cents ?? 0;

function isPending(it: BatchItem) {
  return it.review_status !== "ignored" &&
    (it.match_status === "not_found" || it.match_status === "needs_review" || !it.matched_employee_id);
}

/** Sugestões simples por palavras em comum entre o nome do PDF e o cadastro. */
function similarity(raw: string, name: string) {
  const a = new Set(normalizeName(raw).split(" ").filter((t) => t.length > 2));
  const b = new Set(normalizeName(name).split(" ").filter((t) => t.length > 2));
  if (a.size === 0) return 0;
  let hits = 0;
  for (const t of a) if (b.has(t)) hits++;
  return hits / a.size;
}

function BatchDetail() {
  const { id } = Route.useParams();
  const router = useRouter();
  const qc = useQueryClient();
  const getFn = useServerFn(getImportBatchDetails);
  const updateMatch = useServerFn(updateImportItemMatch);
  const ignoreFn = useServerFn(ignoreImportItem);
  const confirmFn = useServerFn(confirmImportBatch);
  const cancelFn = useServerFn(cancelImportBatch);
  const correctAmountFn = useServerFn(updateImportItemAmount);
  const updateInstallmentsFn = useServerFn(updateImportItemInstallments);
  const listEmpFn = useServerFn(listEmployees);
  const upsertEmpFn = useServerFn(upsertEmployee);
  const upsertAliasFn = useServerFn(upsertAlias);
  const rolesFn = useServerFn(getMyRoles);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["import-batch", id],
    queryFn: () => getFn({ data: { batch_id: id } }),
  });
  const { data: empList = [] } = useQuery({ queryKey: ["employees"], queryFn: () => listEmpFn() });
  const { data: myRoles = [] } = useQuery({ queryKey: ["my-roles"], queryFn: () => rolesFn() });
  const canEdit = myRoles.includes("admin") || myRoles.includes("rh");

  const [dialog, setDialog] = useState<{ kind: DialogKind; itemId: string } | null>(null);
  const [matchMode, setMatchMode] = useState<"search" | "create">("search");
  const [remember, setRemember] = useState(true);
  const [newEmp, setNewEmp] = useState<NewEmployeeForm>({
    full_name: "", section: "", payroll_code: "", registration_number: "", role: "",
  });
  const [ignoreReason, setIgnoreReason] = useState("");
  const [amountDraft, setAmountDraft] = useState("");
  const [amountReason, setAmountReason] = useState("");
  const [instDraft, setInstDraft] = useState("");
  const [instReason, setInstReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const invalidateBatch = () => qc.invalidateQueries({ queryKey: ["import-batch", id] });

  const mMatch = useMutation({
    mutationFn: (v: { item_id: string; employee_id: string | null }) => updateMatch({ data: v }),
    onSuccess: () => invalidateBatch(),
    onError: (e: Error) => toast.error(e.message),
  });
  const mIgnore = useMutation({
    mutationFn: (v: { item_id: string; ignore: boolean; reason?: string }) => ignoreFn({ data: v }),
    onSuccess: () => { invalidateBatch(); setDialog(null); },
    onError: (e: Error) => toast.error(e.message),
  });
  const mCorrectAmount = useMutation({
    mutationFn: (v: { item_id: string; corrected_amount_cents: number | null; reason: string }) =>
      correctAmountFn({ data: v }),
    onSuccess: () => {
      toast.success("Valor atualizado.");
      invalidateBatch();
      setDialog(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const mInstallments = useMutation({
    mutationFn: (v: { item_id: string; installment_count_override: number | null; reason: string }) =>
      updateInstallmentsFn({ data: v }),
    onSuccess: () => {
      toast.success("Parcelas atualizadas.");
      invalidateBatch();
      setDialog(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const mConfirm = useMutation({
    mutationFn: () => confirmFn({ data: { batch_id: id } }),
    onSuccess: (r) => {
      toast.success(`Lote confirmado — ${r.processed_items} lançamento(s), ${r.employees_affected} colaborador(es). Próximo passo: fechar o mês.`);
      qc.invalidateQueries();
      router.navigate({ to: "/" });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const mCancel = useMutation({
    mutationFn: () => cancelFn({ data: { batch_id: id } }),
    onSuccess: () => {
      toast.success("Lote cancelado.");
      qc.invalidateQueries({ queryKey: ["import-batches"] });
      qc.invalidateQueries({ queryKey: ["month-center"] });
      router.navigate({ to: "/importacoes" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Associa o item ao colaborador e, se pedido, guarda o nome do PDF como
  // apelido para o casamento automático dos próximos meses.
  const mAssociate = useMutation({
    mutationFn: async (v: { item: BatchItem; employeeId: string; createAlias: boolean }) => {
      await updateMatch({ data: { item_id: v.item.id, employee_id: v.employeeId } });
      if (!v.createAlias) return { aliasError: null as string | null };
      try {
        await upsertAliasFn({ data: { employee_id: v.employeeId, alias_name: v.item.raw_employee_name, source: "unimed_pdf" } });
        return { aliasError: null };
      } catch (e) {
        return { aliasError: (e as Error).message };
      }
    },
    onSuccess: (r) => {
      invalidateBatch();
      qc.invalidateQueries({ queryKey: ["employees"] });
      setDialog(null);
      if (r.aliasError) toast.warning(`Associado, mas o nome não foi guardado como apelido: ${r.aliasError}`);
      else toast.success("Colaborador associado.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const mCreateAndAssociate = useMutation({
    mutationFn: async (v: { item: BatchItem; form: NewEmployeeForm }) => {
      const [section_code, ...rest] = v.form.section.split("|");
      const section_name = rest.join("|");
      const created = await upsertEmpFn({ data: {
        full_name: v.form.full_name.trim(),
        payroll_code: v.form.payroll_code.trim() || null,
        registration_number: v.form.registration_number.trim() || null,
        role: v.form.role.trim() || null,
        section_code: section_code || null,
        section_name: section_name || null,
        status: "active",
      }});
      await updateMatch({ data: { item_id: v.item.id, employee_id: created.id } });
      let aliasError: string | null = null;
      if (normalizeName(v.item.raw_employee_name) !== normalizeName(v.form.full_name)) {
        try {
          await upsertAliasFn({ data: { employee_id: created.id, alias_name: v.item.raw_employee_name, source: "unimed_pdf" } });
        } catch (e) {
          aliasError = (e as Error).message;
        }
      }
      return { name: created.full_name as string, aliasError };
    },
    onSuccess: (r) => {
      invalidateBatch();
      qc.invalidateQueries({ queryKey: ["employees"] });
      setDialog(null);
      toast.success(`${r.name} cadastrado(a) e associado(a).`);
      if (r.aliasError) toast.warning(`O nome do PDF não foi guardado como apelido: ${r.aliasError}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sections = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    for (const e of empList as Array<{ section_code: string | null; section_name: string | null }>) {
      if (!e.section_name && !e.section_code) continue;
      const key = `${e.section_code ?? ""}|${e.section_name ?? ""}`;
      if (!map.has(key)) map.set(key, { code: e.section_code ?? "", name: e.section_name ?? "" });
    }
    return [...map.entries()]
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => a.code.localeCompare(b.code, "pt-BR", { numeric: true }) || a.name.localeCompare(b.name, "pt-BR"));
  }, [empList]);

  const empInfo = useMemo(() => {
    const m = new Map<string, { section_name: string | null; normalized_name: string; aliases: string[] }>();
    for (const e of empList as Array<{ id: string; full_name: string; section_name: string | null; normalized_name?: string | null; aliases?: { normalized_alias_name: string }[] }>) {
      m.set(e.id, {
        section_name: e.section_name,
        normalized_name: e.normalized_name ?? normalizeName(e.full_name),
        aliases: (e.aliases ?? []).map((a) => a.normalized_alias_name),
      });
    }
    return m;
  }, [empList]);

  if (isError) {
    return (
      <div className="space-y-4">
        <BackLink />
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Não foi possível carregar este lote</AlertTitle>
          <AlertDescription>{(error as Error)?.message ?? "Erro desconhecido. Tente novamente."}</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (isLoading || !data) return <Loading />;

  const { batch, employees } = data;
  const items = data.items as BatchItem[];
  const maxInstallments: number = data.max_manual_installments ?? 12;

  const activeItems = items.filter((it) => it.review_status !== "ignored");
  const ignoredCount = items.length - activeItems.length;
  const sumActive = activeItems.reduce((a, b) => a + effectiveAmount(b), 0);
  const pending = items.filter(isPending);
  const autoCount = activeItems.filter((it) => it.match_status === "auto_matched").length;
  const affectedEmployees = new Set(activeItems.map((it) => it.matched_employee_id).filter(Boolean)).size;
  const diffFromCharged = batch.total_charged_company_cents != null
    ? sumActive - batch.total_charged_company_cents
    : null;

  // Pendentes primeiro, depois os associados e, por fim, os ignorados.
  const rank = (it: BatchItem) => (isPending(it) ? 0 : it.review_status === "ignored" ? 2 : 1);
  const sortedItems = [...items].sort((a, b) => rank(a) - rank(b));

  const isFinal = batch.status === "confirmed" || batch.status === "cancelled";
  const showActions = canEdit && !isFinal;
  const competenceLabel = batch.competence_month ? formatMonthPtBR(toMonthISO(batch.competence_month)) : "—";

  const dItem = dialog ? items.find((i) => i.id === dialog.itemId) ?? null : null;
  const dMatchedEmp = dItem ? employees.find((e) => e.id === dItem.matched_employee_id) : undefined;

  function openDialog(kind: DialogKind, it: BatchItem) {
    if (kind === "amount") {
      setAmountDraft(centsToDecimalString(it.corrected_amount_cents ?? it.amount_cents ?? 0));
      setAmountReason("");
    } else if (kind === "installments") {
      setInstDraft(String(it.installment_count_override ?? it.suggested_installment_count ?? 1));
      setInstReason("");
    } else if (kind === "ignore") {
      setIgnoreReason("");
    } else {
      setMatchMode("search");
      setRemember(true);
      setNewEmp({ full_name: it.raw_employee_name, section: "", payroll_code: "", registration_number: "", role: "" });
    }
    setDialog({ kind, itemId: it.id });
  }

  function needsAlias(it: BatchItem, employeeId: string) {
    const info = empInfo.get(employeeId);
    if (!info) return false;
    const raw = normalizeName(it.raw_employee_name);
    return raw !== info.normalized_name && !info.aliases.includes(raw);
  }

  function associate(it: BatchItem, employeeId: string) {
    mAssociate.mutate({ item: it, employeeId, createAlias: remember && needsAlias(it, employeeId) });
  }

  const suggestions = dItem
    ? employees
        .map((e) => ({ e, score: similarity(dItem.raw_employee_name, e.full_name) }))
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((s) => s.e)
    : [];
  const suggestionIds = new Set(suggestions.map((e) => e.id));
  const activeEmps = employees.filter((e) => e.status === "active" && !suggestionIds.has(e.id));
  const inactiveEmps = employees.filter((e) => e.status !== "active" && !suggestionIds.has(e.id));

  const renderEmpItem = (e: (typeof employees)[number]) => {
    const section = empInfo.get(e.id)?.section_name;
    const current = dItem?.matched_employee_id === e.id;
    return (
      <CommandItem
        key={e.id}
        value={`${e.full_name} ${e.payroll_code ?? ""} ${e.id}`}
        onSelect={() => dItem && associate(dItem, e.id)}
        disabled={mAssociate.isPending}
        className="flex items-center gap-2"
      >
        <Check className={cn("h-4 w-4 shrink-0", current ? "opacity-100" : "opacity-0")} />
        <div className="min-w-0 flex-1">
          <div className="truncate">{e.full_name}</div>
          <div className="text-xs text-muted-foreground">
            {[e.payroll_code ? `cód. ${e.payroll_code}` : "sem código folha", section].filter(Boolean).join(" · ")}
          </div>
        </div>
        {e.status !== "active" && <Badge variant="outline" className="text-[10px]">Inativo</Badge>}
      </CommandItem>
    );
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <BackLink />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-ink">
              Rotina do mês · etapa 2
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-[1.85rem] font-semibold leading-[1.1] tracking-tight md:text-[2.1rem]">Revisão do lote · {competenceLabel}</h1>
              <StatusBadge kind="batch" status={batch.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              Relatório {batch.billing_month ? formatMonthPtBR(toMonthISO(batch.billing_month)) : "—"} ·{" "}
              <span className="break-all">{batch.source_file_name}</span>
            </p>
          </div>
          {showActions && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setCancelOpen(true)} disabled={mCancel.isPending}>
                Cancelar lote
              </Button>
              <Button onClick={() => setConfirmOpen(true)} disabled={pending.length > 0 || mConfirm.isPending}>
                <CheckCircle2 className="h-4 w-4 mr-2" />
                {mConfirm.isPending ? "Confirmando…" : "Confirmar lote"}
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Titulares no PDF"
          value={items.length}
          icon={Users}
          hint={`${autoCount} automáticos${ignoredCount ? ` · ${ignoredCount} ignorado(s)` : ""}`}
        />
        <StatCard
          label="Precisam de atenção"
          value={pending.length}
          icon={pending.length > 0 ? AlertTriangle : CheckCircle2}
          tone={pending.length > 0 ? "warning" : "success"}
          hint={pending.length > 0 ? "Associe ou ignore antes de confirmar" : "Tudo associado"}
        />
        <StatCard label="Soma dos itens" value={centsToMoney(sumActive)} icon={Receipt} hint={`${affectedEmployees} colaborador(es)`} />
        <StatCard
          label="Total Cobrado Empresa"
          value={batch.total_charged_company_cents != null ? centsToMoney(batch.total_charged_company_cents) : "—"}
          icon={diffFromCharged === 0 ? CheckCircle2 : AlertTriangle}
          tone={diffFromCharged === 0 ? "success" : "warning"}
          hint={
            diffFromCharged === null
              ? "Não encontrado no PDF"
              : diffFromCharged === 0
                ? "Confere com a soma"
                : `Diferença de ${centsToMoney(diffFromCharged)}`
          }
        />
      </div>

      {diffFromCharged !== null && diffFromCharged !== 0 && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>A soma não bate com o Total Cobrado Empresa</AlertTitle>
          <AlertDescription>
            Diferença de <b>{centsToMoney(diffFromCharged)}</b> entre os itens ativos e o total do PDF.
            Confira valores e itens ignorados antes de confirmar.
          </AlertDescription>
        </Alert>
      )}
      {batch.notes && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Avisos da leitura do PDF</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap text-xs">{batch.notes}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Itens ({items.length})</CardTitle>
          {showActions && (
            <CardDescription>
              {pending.length > 0
                ? `${pending.length} item(ns) precisam de atenção e aparecem primeiro. Use "Associar" para escolher ou cadastrar o colaborador.`
                : "Todos os itens estão associados. Confira e clique em Confirmar lote."}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Nenhum item extraído deste PDF</AlertTitle>
              <AlertDescription>
                A leitura não encontrou titulares e valores. Confira os avisos acima, cancele este lote e
                tente de novo colando o texto em "Avançado" na tela de importação.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Nome no PDF</TableHead>
                  <TableHead>Colaborador</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-center">Parcelas</TableHead>
                  {showActions && <TableHead className="text-right">Ações</TableHead>}
                </TableRow></TableHeader>
                <TableBody>
                  {sortedItems.map((it) => {
                    const matchedEmp = employees.find((e) => e.id === it.matched_employee_id);
                    const isIgnored = it.review_status === "ignored";
                    const itemPending = isPending(it);
                    return (
                      <TableRow
                        key={it.id}
                        className={cn(isIgnored && "opacity-50", itemPending && "bg-warning/5 hover:bg-warning/10")}
                      >
                        <TableCell className="font-medium">
                          {it.raw_employee_name}
                          {it.notes && <div className="text-xs font-normal text-warning">{it.notes}</div>}
                        </TableCell>
                        <TableCell>
                          {matchedEmp ? (
                            <span>
                              {matchedEmp.full_name}
                              {matchedEmp.status !== "active" && (
                                <Badge variant="destructive" className="ml-1 text-[10px]">Inativo</Badge>
                              )}
                            </span>
                          ) : <span className="text-muted-foreground text-xs">—</span>}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {matchStatusBadge(it.match_status)}
                          {it.match_confidence != null && it.match_status !== "auto_matched" && it.match_status !== "manually_matched" && (
                            <span className="text-xs text-muted-foreground ml-1">{Math.round(Number(it.match_confidence) * 100)}%</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          {it.corrected_amount_cents != null ? (
                            <div>
                              <div className="text-xs text-muted-foreground line-through">{centsToMoney(it.amount_cents ?? 0)}</div>
                              <div className="font-semibold">{centsToMoney(it.corrected_amount_cents)}</div>
                              <Badge variant="secondary" className="text-[10px]">Corrigido</Badge>
                            </div>
                          ) : (
                            <div>{centsToMoney(it.amount_cents ?? 0)}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-center whitespace-nowrap">
                          {showActions && !isIgnored ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2"
                              onClick={() => openDialog("installments", it)}
                              title="Alterar número de parcelas"
                            >
                              {it.installment_count_override ?? it.suggested_installment_count ?? "—"}x
                              {it.installment_count_override != null && (
                                <Badge variant="secondary" className="ml-1 text-[10px]">Manual</Badge>
                              )}
                              <Pencil className="ml-1 h-3 w-3 text-muted-foreground" />
                            </Button>
                          ) : (
                            <span className={cn(it.installment_count_override == null && "text-muted-foreground")}>
                              {it.installment_count_override ?? it.suggested_installment_count ?? "—"}x
                            </span>
                          )}
                        </TableCell>
                        {showActions && (
                          <TableCell className="text-right whitespace-nowrap">
                            {isIgnored ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => mIgnore.mutate({ item_id: it.id, ignore: false })}
                                disabled={mIgnore.isPending}
                              >
                                <Undo2 className="h-3.5 w-3.5 mr-1" /> Restaurar
                              </Button>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                {itemPending && (
                                  <Button size="sm" onClick={() => openDialog("match", it)}>
                                    <Link2 className="h-3.5 w-3.5 mr-1" /> Associar
                                  </Button>
                                )}
                                <DropdownMenu modal={false}>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="Mais ações">
                                      <MoreHorizontal className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    {!itemPending && (
                                      <DropdownMenuItem onSelect={() => openDialog("match", it)}>
                                        <Link2 className="h-4 w-4 mr-2" /> Trocar colaborador
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem onSelect={() => openDialog("amount", it)}>
                                      <Pencil className="h-4 w-4 mr-2" /> Corrigir valor
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => openDialog("installments", it)}>
                                      <Pencil className="h-4 w-4 mr-2" /> Alterar parcelas
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onSelect={() => openDialog("ignore", it)}>
                                      <EyeOff className="h-4 w-4 mr-2" /> Ignorar item
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Associar colaborador */}
      <Dialog open={dialog?.kind === "match" && !!dItem} onOpenChange={(o) => { if (!o) setDialog(null); }}>
        <DialogContent className="sm:max-w-lg">
          {dItem && matchMode === "search" && (
            <>
              <DialogHeader>
                <DialogTitle>Associar colaborador</DialogTitle>
                <DialogDescription>
                  Nome no PDF: <b>{dItem.raw_employee_name}</b> · {centsToMoney(effectiveAmount(dItem))}
                </DialogDescription>
              </DialogHeader>

              {dMatchedEmp && dItem.match_status === "needs_review" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                  <span>
                    Sugerido: <b>{dMatchedEmp.full_name}</b>
                    {dMatchedEmp.status !== "active" && " (inativo)"}
                  </span>
                  <Button size="sm" onClick={() => associate(dItem, dMatchedEmp.id)} disabled={mAssociate.isPending}>
                    Confirmar
                  </Button>
                </div>
              )}

              <Command className="rounded-md border">
                <CommandInput placeholder="Buscar por nome ou código folha…" />
                <CommandList className="max-h-72">
                  <CommandEmpty>Ninguém encontrado. Cadastre como novo colaborador.</CommandEmpty>
                  {suggestions.length > 0 && (
                    <CommandGroup heading="Parecidos com o nome do PDF">{suggestions.map(renderEmpItem)}</CommandGroup>
                  )}
                  <CommandGroup heading="Ativos">{activeEmps.map(renderEmpItem)}</CommandGroup>
                  {inactiveEmps.length > 0 && (
                    <CommandGroup heading="Inativos">{inactiveEmps.map(renderEmpItem)}</CommandGroup>
                  )}
                </CommandList>
              </Command>

              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} className="mt-0.5" />
                <span>
                  Lembrar este nome nos próximos meses
                  <span className="block text-xs text-muted-foreground">
                    Se o nome do PDF for diferente do cadastro, ele vira um apelido e a associação passa a ser automática.
                  </span>
                </span>
              </label>

              <DialogFooter className="flex-wrap gap-2 sm:justify-between">
                <Button variant="outline" onClick={() => setMatchMode("create")}>
                  <UserPlus className="h-4 w-4 mr-2" /> Cadastrar novo colaborador
                </Button>
                {dItem.matched_employee_id && (
                  <Button
                    variant="ghost"
                    onClick={() => { mMatch.mutate({ item_id: dItem.id, employee_id: null }); setDialog(null); }}
                    disabled={mMatch.isPending}
                  >
                    Remover associação
                  </Button>
                )}
              </DialogFooter>
            </>
          )}

          {dItem && matchMode === "create" && (
            <>
              <DialogHeader>
                <DialogTitle>Cadastrar novo colaborador</DialogTitle>
                <DialogDescription>
                  O cadastro é criado como ativo e já fica associado a este item do PDF.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label htmlFor="ne-name">Nome completo *</Label>
                  <Input
                    id="ne-name"
                    value={newEmp.full_name}
                    onChange={(e) => setNewEmp({ ...newEmp, full_name: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Seção</Label>
                  <Select value={newEmp.section} onValueChange={(v) => setNewEmp({ ...newEmp, section: v })}>
                    <SelectTrigger><SelectValue placeholder="Escolha a seção" /></SelectTrigger>
                    <SelectContent>
                      {sections.map((s) => (
                        <SelectItem key={s.key} value={s.key}>
                          {s.code ? `${s.code} · ` : ""}{s.name || "(sem nome)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="ne-code">Código folha</Label>
                  <Input
                    id="ne-code"
                    value={newEmp.payroll_code}
                    onChange={(e) => setNewEmp({ ...newEmp, payroll_code: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="ne-reg">Matrícula</Label>
                  <Input
                    id="ne-reg"
                    value={newEmp.registration_number}
                    onChange={(e) => setNewEmp({ ...newEmp, registration_number: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="ne-role">Função</Label>
                  <Input
                    id="ne-role"
                    value={newEmp.role}
                    onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value })}
                  />
                </div>
              </div>
              {!newEmp.payroll_code.trim() && (
                <p className="text-xs text-warning">
                  Sem código folha, a pessoa aparece com aviso no Excel até o código ser preenchido em Colaboradores.
                </p>
              )}
              <DialogFooter className="flex-wrap gap-2">
                <Button variant="ghost" onClick={() => setMatchMode("search")}>
                  <ArrowLeft className="h-4 w-4 mr-2" /> Voltar
                </Button>
                <Button
                  onClick={() => {
                    if (newEmp.full_name.trim().length < 2) { toast.error("Informe o nome completo."); return; }
                    mCreateAndAssociate.mutate({ item: dItem, form: newEmp });
                  }}
                  disabled={mCreateAndAssociate.isPending}
                >
                  <UserPlus className="h-4 w-4 mr-2" />
                  {mCreateAndAssociate.isPending ? "Cadastrando…" : "Cadastrar e associar"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Corrigir valor */}
      <Dialog open={dialog?.kind === "amount" && !!dItem} onOpenChange={(o) => { if (!o) setDialog(null); }}>
        <DialogContent>
          {dItem && (
            <>
              <DialogHeader>
                <DialogTitle>Corrigir valor extraído</DialogTitle>
                <DialogDescription>
                  Titular no PDF: <b>{dItem.raw_employee_name}</b>
                  {dMatchedEmp && <> · Colaborador: <b>{dMatchedEmp.full_name}</b></>}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="text-sm text-muted-foreground">
                  Valor lido no PDF: <b>{centsToMoney(dItem.amount_cents ?? 0)}</b>
                </div>
                <div>
                  <Label htmlFor="amount">Valor corrigido (R$)</Label>
                  <Input id="amount" value={amountDraft} onChange={(e) => setAmountDraft(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="amount-reason">Motivo da correção (obrigatório)</Label>
                  <Textarea
                    id="amount-reason"
                    value={amountReason}
                    onChange={(e) => setAmountReason(e.target.value)}
                    placeholder="Ex: a leitura pegou o valor errado do Total da Família, conferido no PDF original."
                  />
                </div>
              </div>
              <DialogFooter className="flex-wrap gap-2">
                {dItem.corrected_amount_cents != null && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      const reason = amountReason.trim();
                      if (reason.length < 10) {
                        toast.error("Informe um motivo (mín. 10 caracteres) para reverter ao valor original.");
                        return;
                      }
                      mCorrectAmount.mutate({ item_id: dItem.id, corrected_amount_cents: null, reason });
                    }}
                    disabled={mCorrectAmount.isPending}
                  >
                    Voltar ao valor original
                  </Button>
                )}
                <Button
                  onClick={() => {
                    const reason = amountReason.trim();
                    if (reason.length < 10) {
                      toast.error("Informe um motivo (mín. 10 caracteres) para a correção.");
                      return;
                    }
                    const cents = moneyToCents(amountDraft || "0");
                    mCorrectAmount.mutate({ item_id: dItem.id, corrected_amount_cents: cents, reason });
                  }}
                  disabled={mCorrectAmount.isPending}
                >
                  Salvar correção
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Alterar parcelas */}
      <Dialog open={dialog?.kind === "installments" && !!dItem} onOpenChange={(o) => { if (!o) setDialog(null); }}>
        <DialogContent>
          {dItem && (
            <>
              <DialogHeader>
                <DialogTitle>Alterar número de parcelas</DialogTitle>
                <DialogDescription>
                  Titular no PDF: <b>{dItem.raw_employee_name}</b> · valor{" "}
                  <b>{centsToMoney(effectiveAmount(dItem))}</b>
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="text-sm text-muted-foreground">
                  Regra automática: <b>{dItem.suggested_installment_count ?? "—"}x</b> · máximo permitido: {maxInstallments}x
                </div>
                <div>
                  <Label htmlFor="inst">Número de parcelas</Label>
                  <Input
                    id="inst"
                    type="number"
                    min={1}
                    max={maxInstallments}
                    value={instDraft}
                    onChange={(e) => setInstDraft(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="inst-reason">Motivo (obrigatório)</Label>
                  <Textarea
                    id="inst-reason"
                    value={instReason}
                    onChange={(e) => setInstReason(e.target.value)}
                    placeholder="Ex: colaborador pediu para dividir em mais vezes por conta do valor alto."
                  />
                </div>
              </div>
              <DialogFooter className="flex-wrap gap-2">
                {dItem.installment_count_override != null && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      const reason = instReason.trim();
                      if (reason.length < 10) {
                        toast.error("Informe um motivo (mín. 10 caracteres) para voltar ao automático.");
                        return;
                      }
                      mInstallments.mutate({ item_id: dItem.id, installment_count_override: null, reason });
                    }}
                    disabled={mInstallments.isPending}
                  >
                    Voltar para automático
                  </Button>
                )}
                <Button
                  onClick={() => {
                    const reason = instReason.trim();
                    if (reason.length < 10) {
                      toast.error("Informe um motivo (mín. 10 caracteres).");
                      return;
                    }
                    const n = Number(instDraft);
                    if (!Number.isInteger(n) || n < 1 || n > maxInstallments) {
                      toast.error(`Número de parcelas inválido (1 a ${maxInstallments}).`);
                      return;
                    }
                    mInstallments.mutate({ item_id: dItem.id, installment_count_override: n, reason });
                  }}
                  disabled={mInstallments.isPending}
                >
                  Salvar parcelas
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Ignorar item */}
      <Dialog open={dialog?.kind === "ignore" && !!dItem} onOpenChange={(o) => { if (!o) setDialog(null); }}>
        <DialogContent>
          {dItem && (
            <>
              <DialogHeader>
                <DialogTitle>Ignorar item</DialogTitle>
                <DialogDescription>
                  <b>{dItem.raw_employee_name}</b> · {centsToMoney(effectiveAmount(dItem))} não vira desconto.
                  Justifique se quiser (opcional).
                </DialogDescription>
              </DialogHeader>
              <Textarea
                value={ignoreReason}
                onChange={(e) => setIgnoreReason(e.target.value)}
                placeholder="Ex: dependente sem vínculo, cobrança duplicada..."
              />
              <DialogFooter>
                <Button
                  onClick={() => mIgnore.mutate({ item_id: dItem.id, ignore: true, reason: ignoreReason || undefined })}
                  disabled={mIgnore.isPending}
                >
                  Ignorar item
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmar lote */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar o lote da competência {competenceLabel}?</AlertDialogTitle>
            <AlertDialogDescription>
              Serão gerados {activeItems.length} lançamento(s) para {affectedEmployees} colaborador(es), somando{" "}
              {centsToMoney(sumActive)}. Depois disso, os descontos entram no fechamento de {competenceLabel}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => mConfirm.mutate()}>Confirmar lote</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Cancelar lote */}
      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar este lote?</AlertDialogTitle>
            <AlertDialogDescription>
              Nada será lançado. O lote fica registrado como cancelado e você pode importar o PDF de novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => mCancel.mutate()}
            >
              Cancelar lote
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/importacoes" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-3 w-3" /> Importar PDF
    </Link>
  );
}
