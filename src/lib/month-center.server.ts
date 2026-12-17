import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { addMonths, toMonthISO, type MonthISO } from "./calc/date";

/**
 * Central do mês — SOMENTE LEITURA.
 *
 * Descobre o mês em foco da rotina mensal e o estado de cada etapa
 * (PDF importado → lote confirmado → conferência → mês fechado + Excel
 * oficial → demonstrativos). Não recalcula nem grava nada: lê o ledger como
 * está, do mesmo jeito que o Dashboard antigo.
 *
 * Mês em foco (automático):
 *   - se existe lote aguardando revisão de uma competência mais nova que a
 *     do último lote confirmado → essa competência (novo ciclo começou);
 *   - senão → a competência do último lote confirmado;
 *   - sem nenhum lote → mês corrente.
 * A competência M é descontada na folha de M (e vem no PDF da Unimed de M+1).
 */

export type MonthStatus = "none" | "projected" | "closed" | "exported";

function currentMonth(): MonthISO {
  const d = new Date();
  return toMonthISO(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
}

export async function buildMonthCenter(sb: SupabaseClient<Database>, month?: string | null) {
  const [batchesRes, employeesRes] = await Promise.all([
    sb.from("import_batches")
      .select("id, status, competence_month, billing_month, source_file_name, uploaded_at, total_items, total_amount_cents, total_charged_company_cents")
      .order("competence_month", { ascending: false })
      .order("uploaded_at", { ascending: false })
      .limit(60),
    sb.from("employees").select("id, full_name, payroll_code, status, section_name"),
  ]);
  if (batchesRes.error) throw batchesRes.error;
  if (employeesRes.error) throw employeesRes.error;

  const batches = (batchesRes.data ?? []).map((b) => ({
    ...b,
    competence_month: b.competence_month ? toMonthISO(b.competence_month) : null,
    billing_month: b.billing_month ? toMonthISO(b.billing_month) : null,
  }));
  const employees = employeesRes.data ?? [];
  const empById = new Map(employees.map((e) => [e.id, e]));

  const confirmed = batches.filter((b) => b.status === "confirmed" && b.competence_month);
  const pending = batches.filter((b) => b.status === "pending_review" && b.competence_month);
  const latestConfirmed = confirmed.reduce<MonthISO | null>(
    (acc, b) => (!acc || b.competence_month! > acc ? b.competence_month! : acc), null);
  const newestPending = pending.reduce<MonthISO | null>(
    (acc, b) => (!acc || b.competence_month! > acc ? b.competence_month! : acc), null);

  const autoFocus: MonthISO =
    newestPending && (!latestConfirmed || newestPending > latestConfirmed)
      ? newestPending
      : latestConfirmed ?? currentMonth();
  const focus: MonthISO = month ? toMonthISO(month) : autoFocus;
  const prev = addMonths(focus, -1);
  const windowStart = addMonths(focus, -12);
  const chartStart = addMonths(focus, -5);

  // Lote do mês em foco: confirmado tem prioridade; senão o pendente mais recente.
  const focusBatch =
    confirmed.find((b) => b.competence_month === focus) ??
    pending.find((b) => b.competence_month === focus) ??
    null;

  const [ledgerRes, usageRes, exportsRes, statementsRes, itemsRes] = await Promise.all([
    sb.from("payroll_monthly_ledger")
      .select("employee_id, payroll_month, status, amount_to_deduct_cents, gross_due_cents, cap_cents, closed_at")
      .gte("payroll_month", windowStart)
      .lte("payroll_month", focus),
    sb.from("monthly_usage")
      .select("competence_month, amount_cents, status")
      .gte("competence_month", chartStart)
      .lte("competence_month", focus),
    sb.from("payroll_exports")
      .select("id, status, file_storage_path, generated_at, total_amount_cents, total_employees")
      .eq("payroll_month", focus)
      .order("generated_at", { ascending: false }),
    sb.from("employee_statement_exports")
      .select("employee_id, reference_month")
      .in("reference_month", [focus, prev]),
    focusBatch
      ? sb.from("import_items")
          .select("review_status, match_status, matched_employee_id, amount_cents, corrected_amount_cents")
          .eq("import_batch_id", focusBatch.id)
      : Promise.resolve({ data: [] as any[], error: null }),
  ]);
  if (ledgerRes.error) throw ledgerRes.error;
  if (usageRes.error) throw usageRes.error;
  if (exportsRes.error) throw exportsRes.error;
  // employee_statement_exports só é visível para admin/rh (RLS); para os
  // demais o resultado vem vazio e a etapa de demonstrativos fica oculta.
  if (itemsRes.error) throw itemsRes.error;

  const ledger = (ledgerRes.data ?? []).map((r) => ({ ...r, payroll_month: toMonthISO(r.payroll_month) }));

  // Status por mês: fechado se QUALQUER linha estiver fechada/exportada
  // (mesma regra do fechamento).
  const statusByMonth = new Map<MonthISO, MonthStatus>();
  for (const r of ledger) {
    const cur = statusByMonth.get(r.payroll_month) ?? "projected";
    const next: MonthStatus =
      r.status === "exported" || cur === "exported" ? "exported"
      : r.status === "closed" || cur === "closed" ? "closed"
      : "projected";
    statusByMonth.set(r.payroll_month, next);
  }
  const monthStatus = (m: MonthISO): MonthStatus => statusByMonth.get(m) ?? "none";

  const focusRows = ledger.filter((r) => r.payroll_month === focus);
  const sumDeduct = (m: MonthISO) =>
    ledger.filter((r) => r.payroll_month === m).reduce((s, r) => s + (r.amount_to_deduct_cents ?? 0), 0);

  const withDeduct = focusRows.filter((r) => (r.amount_to_deduct_cents ?? 0) > 0);
  const who = (id: string) => ({ id, name: empById.get(id)?.full_name ?? "—" });
  const capped = focusRows
    .filter((r) => (r.gross_due_cents ?? 0) > (r.cap_cents ?? 70000))
    .map((r) => who(r.employee_id));
  const noPayrollCode = withDeduct
    .filter((r) => {
      const e = empById.get(r.employee_id);
      return e && e.status === "active" && !e.payroll_code;
    })
    .map((r) => who(r.employee_id));
  const inactiveWithDeduct = withDeduct
    .filter((r) => empById.get(r.employee_id)?.status !== "active")
    .map((r) => who(r.employee_id));

  // Lote do mês: itens pendentes e diferença PDF x "Total Cobrado Empresa"
  const items = itemsRes.data ?? [];
  const activeItems = items.filter((it: any) => it.review_status !== "ignored");
  const pendingItems = activeItems.filter(
    (it: any) => it.match_status === "not_found" || it.match_status === "needs_review" || !it.matched_employee_id,
  ).length;
  const sumEffective = activeItems.reduce(
    (s: number, it: any) => s + (it.corrected_amount_cents ?? it.amount_cents ?? 0), 0);
  const pdfDiff =
    focusBatch && focusBatch.total_charged_company_cents != null
      ? sumEffective - focusBatch.total_charged_company_cents
      : null;

  // Excel oficial do mês em foco
  const exportsOfMonth = (exportsRes.data ?? []).filter((e) => e.status !== "reopened");
  const official = exportsOfMonth.find((e) => e.status === "exported" && e.file_storage_path) ?? null;
  const closedAt = focusRows.reduce<string | null>(
    (acc, r) => (r.closed_at && (!acc || r.closed_at > acc) ? r.closed_at : acc), null);

  // Demonstrativos: quantos colaboradores já têm no mês x quantos tiveram no anterior
  const st = statementsRes.error ? [] : statementsRes.data ?? [];
  const genThis = new Set(st.filter((s) => toMonthISO(s.reference_month) === focus).map((s) => s.employee_id));
  const genPrev = new Set(st.filter((s) => toMonthISO(s.reference_month) === prev).map((s) => s.employee_id));

  // Meses anteriores ao foco que ficaram abertos (ex.: novembro esquecido)
  const openPastMonths = Array.from(statusByMonth.entries())
    .filter(([m, s]) => m < focus && s === "projected")
    .map(([m]) => m)
    .sort();

  // Histórico (6 meses até o foco): lançado na competência x descontado na folha
  const usage = (usageRes.data ?? []).filter((u) => u.status !== "cancelled");
  const history = Array.from({ length: 6 }, (_, i) => addMonths(chartStart, i)).map((m) => ({
    month: m,
    lancado_cents: usage
      .filter((u) => toMonthISO(u.competence_month) === m)
      .reduce((s, u) => s + (u.amount_cents ?? 0), 0),
    descontado_cents: sumDeduct(m),
    status: monthStatus(m),
  }));

  return {
    focus_month: focus,
    auto_focus_month: autoFocus,
    is_auto: !month || toMonthISO(month) === autoFocus,
    prev_month: prev,
    expected_billing_month: addMonths(focus, 1),
    month_status: monthStatus(focus),
    closed_at: closedAt,
    batch: focusBatch
      ? {
          id: focusBatch.id,
          status: focusBatch.status,
          source_file_name: focusBatch.source_file_name,
          billing_month: focusBatch.billing_month,
          uploaded_at: focusBatch.uploaded_at,
          total_items: activeItems.length,
          pending_items: pendingItems,
          sum_effective_cents: sumEffective,
          total_charged_company_cents: focusBatch.total_charged_company_cents,
          pdf_diff_cents: pdfDiff,
        }
      : null,
    totals: {
      total_deduct_cents: sumDeduct(focus),
      employees_with_deduct: withDeduct.length,
      prev_total_deduct_cents: sumDeduct(prev),
      prev_has_data: statusByMonth.has(prev),
    },
    alerts: {
      no_payroll_code: noPayrollCode,
      capped,
      inactive_with_deduct: inactiveWithDeduct,
    },
    official_export: official ? { id: official.id, generated_at: official.generated_at } : null,
    statements: {
      visible: !statementsRes.error,
      generated: genThis.size,
      expected: genPrev.size > 0 ? genPrev.size : null,
    },
    open_past_months: openPastMonths,
    pending_batches: pending
      .filter((b) => b.id !== focusBatch?.id)
      .map((b) => ({ id: b.id, source_file_name: b.source_file_name, competence_month: b.competence_month })),
    history,
  };
}

/**
 * Checklist do fechamento (SOMENTE LEITURA) para um mês da folha:
 * situação do mês anterior, lote da competência e inativos com desconto
 * (inativos não entram no Excel nem na prévia, mas entram no total fechado).
 */
export async function buildClosingChecklist(sb: SupabaseClient<Database>, payrollMonth: string) {
  const month = toMonthISO(payrollMonth);
  const prev = addMonths(month, -1);

  const [prevRes, batchRes, ledgerRes] = await Promise.all([
    sb.from("payroll_monthly_ledger").select("status").eq("payroll_month", prev),
    sb.from("import_batches")
      .select("id, status, source_file_name")
      .eq("competence_month", month)
      .in("status", ["confirmed", "pending_review"])
      .order("uploaded_at", { ascending: false }),
    sb.from("payroll_monthly_ledger")
      .select("employee_id, amount_to_deduct_cents, employees(full_name, status)")
      .eq("payroll_month", month)
      .gt("amount_to_deduct_cents", 0),
  ]);
  if (prevRes.error) throw prevRes.error;
  if (batchRes.error) throw batchRes.error;
  if (ledgerRes.error) throw ledgerRes.error;

  const prevRows = prevRes.data ?? [];
  const prevStatus: "none" | "open" | "closed" =
    prevRows.length === 0 ? "none"
    : prevRows.some((r) => r.status === "closed" || r.status === "exported") ? "closed"
    : "open";

  const batches = batchRes.data ?? [];
  const batch = batches.find((b) => b.status === "confirmed") ?? batches[0] ?? null;

  const inactive = (ledgerRes.data ?? [])
    .filter((r: any) => r.employees && r.employees.status !== "active")
    .map((r: any) => ({
      id: r.employee_id as string,
      name: (r.employees?.full_name ?? "—") as string,
      amount_cents: (r.amount_to_deduct_cents ?? 0) as number,
    }));

  return {
    month,
    prev_month: prev,
    prev_status: prevStatus,
    batch: batch ? { id: batch.id, status: batch.status, source_file_name: batch.source_file_name } : null,
    inactive_with_deduct: inactive,
  };
}
