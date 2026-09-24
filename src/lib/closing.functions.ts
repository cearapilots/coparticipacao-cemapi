import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toMonthISO } from "./calc/date";

/**
 * Prévia de fechamento: lista todos colaboradores ativos com composição do mês.
 * NÃO altera nada.
 */
export const previewMonthClosing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ payroll_month: z.string() }).parse(d))
  .handler(async ({ context, data }) => {
    const month = toMonthISO(data.payroll_month);

    const { recalculateEmployeeLedger } = await import("./ledger.server");

    // Garante ledger atualizado para todos os ativos antes da prévia
    const { data: employees, error: eErr } = await context.supabase
      .from("employees").select("id, full_name, payroll_code, registration_number, section_name, status")
      .eq("status", "active").order("full_name");
    if (eErr) throw eErr;

    for (const emp of employees ?? []) {
      await recalculateEmployeeLedger(context.supabase, emp.id, month);
    }

    const { data: ledger } = await context.supabase
      .from("payroll_monthly_ledger")
      .select("*")
      .eq("payroll_month", month);

    const byEmployee = new Map((ledger ?? []).map((r) => [r.employee_id, r]));

    const rows = (employees ?? []).map((emp) => {
      const row = byEmployee.get(emp.id);
      return {
        employee_id: emp.id,
        full_name: emp.full_name,
        payroll_code: emp.payroll_code,
        registration_number: emp.registration_number,
        section_name: emp.section_name,
        scheduled_amount_cents: row?.scheduled_amount_cents ?? 0,
        carryover_in_cents: row?.carryover_in_cents ?? 0,
        gross_due_cents: row?.gross_due_cents ?? 0,
        cap_cents: row?.cap_cents ?? 70000,
        amount_to_deduct_cents: row?.amount_to_deduct_cents ?? 0,
        carryover_out_cents: row?.carryover_out_cents ?? 0,
        status: row?.status ?? "projected",
        capped: (row?.gross_due_cents ?? 0) > (row?.cap_cents ?? 70000),
      };
    });

    const totals = rows.reduce(
      (acc, r) => ({
        total_deduct: acc.total_deduct + r.amount_to_deduct_cents,
        total_carryover_out: acc.total_carryover_out + r.carryover_out_cents,
        total_carryover_in: acc.total_carryover_in + r.carryover_in_cents,
        capped_count: acc.capped_count + (r.capped ? 1 : 0),
        active_count: acc.active_count + (r.amount_to_deduct_cents > 0 ? 1 : 0),
      }),
      { total_deduct: 0, total_carryover_out: 0, total_carryover_in: 0, capped_count: 0, active_count: 0 },
    );

    return { month, rows, totals };
  });

/**
 * Fecha o mês: marca ledger como 'closed', cria snapshot em payroll_exports + itens.
 * A geração binária do XLSX fica para a próxima iteração (só snapshot aqui).
 */
export const closeMonth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ payroll_month: z.string() }).parse(d))
  .handler(async ({ context, data }) => {
    const { requireAnyRole } = await import("./authz.server");
    await requireAnyRole(context.supabase, context.userId, ["admin", "rh"]);
    const { logAudit } = await import("./audit.server");
    const { recalculateEmployeeLedger } = await import("./ledger.server");

    const month = toMonthISO(data.payroll_month);

    // Atualiza ledger de todos ativos primeiro
    const { data: employees } = await context.supabase
      .from("employees").select("id").eq("status", "active");
    for (const emp of employees ?? []) {
      await recalculateEmployeeLedger(context.supabase, emp.id, month);
    }

    const { data: ledger } = await context.supabase
      .from("payroll_monthly_ledger").select("*").eq("payroll_month", month);
    const rows = ledger ?? [];

    // Bloqueia se já houver fechado
    if (rows.some((r) => r.status === "closed" || r.status === "exported")) {
      throw new Error("Este mês já foi fechado.");
    }

    const { data: layoutSetting } = await context.supabase
      .from("app_settings").select("setting_value").eq("setting_key", "export_layout_version").maybeSingle();
    const layoutVersion = typeof layoutSetting?.setting_value === "string" ? layoutSetting.setting_value : "v1";

    const totalAmount = rows.reduce((s, r) => s + (r.amount_to_deduct_cents ?? 0), 0);

    const { data: exportRow, error: exErr } = await context.supabase
      .from("payroll_exports").insert({
        payroll_month: month,
        generated_by: context.userId,
        total_employees: rows.length,
        total_amount_cents: totalAmount,
        layout_version: layoutVersion,
        status: "closed",
        notes: "Fechamento — snapshot. Geração de XLSX pendente na próxima iteração.",
      }).select("*").single();
    if (exErr) throw exErr;

    if (rows.length > 0) {
      const { error: itemsErr } = await context.supabase.from("payroll_export_items").insert(
        rows.map((r) => ({
          payroll_export_id: exportRow.id,
          employee_id: r.employee_id,
          payroll_month: month,
          amount_to_deduct_cents: r.amount_to_deduct_cents ?? 0,
          carryover_in_cents: r.carryover_in_cents ?? 0,
          carryover_out_cents: r.carryover_out_cents ?? 0,
        })),
      );
      if (itemsErr) throw new Error(`Falha ao gravar itens do snapshot: ${itemsErr.message}`);

      const { error: ledUpdErr } = await context.supabase
        .from("payroll_monthly_ledger")
        .update({ status: "closed", closed_at: new Date().toISOString(), export_id: exportRow.id })
        .eq("payroll_month", month)
        .in("id", rows.map((r) => r.id));
      if (ledUpdErr) throw new Error(`Falha ao marcar ledger como fechado: ${ledUpdErr.message}`);
    }

    await logAudit(context.supabase, context.userId, {
      action: "month.close",
      entityType: "payroll_export",
      entityId: exportRow.id,
      afterSnapshot: {
        payroll_month: month,
        total_employees: rows.length,
        total_amount_cents: totalAmount,
      },
    });

    return { export_id: exportRow.id, total_amount_cents: totalAmount, total_employees: rows.length };
  });

/**
 * Reabre um mês fechado (só admin), para corrigir algo que passou no
 * fechamento (ex.: RH decidiu outro número de parcelas depois de fechar).
 * - Só o ÚLTIMO mês fechado pode ser reaberto: o carryover encadeia os meses,
 *   então reabrir um mês do meio deixaria os posteriores inconsistentes.
 * - O ledger do mês volta para 'projected'; o snapshot (payroll_exports +
 *   itens) NÃO é apagado — fica marcado como 'reopened' para histórico.
 * - Exige justificativa e registra auditoria. Depois é só fechar de novo.
 */
export const reopenMonth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    payroll_month: z.string(),
    reason: z.string().trim().min(10, "Justificativa deve ter ao menos 10 caracteres").max(500),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const { requireAnyRole } = await import("./authz.server");
    await requireAnyRole(context.supabase, context.userId, ["admin"]);
    const { logAudit } = await import("./audit.server");
    const { recalculateEmployeeLedger } = await import("./ledger.server");

    const month = toMonthISO(data.payroll_month);

    const { data: closedRows, error: cErr } = await context.supabase
      .from("payroll_monthly_ledger")
      .select("id, employee_id, status")
      .eq("payroll_month", month)
      .in("status", ["closed", "exported"]);
    if (cErr) throw cErr;
    if (!closedRows || closedRows.length === 0) {
      throw new Error("Este mês não está fechado.");
    }

    const { data: later, error: lErr } = await context.supabase
      .from("payroll_monthly_ledger")
      .select("payroll_month")
      .gt("payroll_month", month)
      .in("status", ["closed", "exported"])
      .order("payroll_month", { ascending: false })
      .limit(1);
    if (lErr) throw lErr;
    if (later && later.length > 0) {
      throw new Error("Só é possível reabrir o último mês fechado. Há um mês posterior já fechado.");
    }

    const { data: exportsOfMonth, error: exErr } = await context.supabase
      .from("payroll_exports")
      .select("id, status, total_amount_cents, total_employees, file_storage_path")
      .eq("payroll_month", month)
      .in("status", ["closed", "exported"]);
    if (exErr) throw exErr;

    const { error: ledErr } = await context.supabase
      .from("payroll_monthly_ledger")
      .update({ status: "projected", closed_at: null, exported_at: null, export_id: null })
      .in("id", closedRows.map((r) => r.id));
    if (ledErr) throw new Error(`Falha ao reabrir ledger: ${ledErr.message}`);

    if (exportsOfMonth && exportsOfMonth.length > 0) {
      const { error: updErr } = await context.supabase
        .from("payroll_exports")
        .update({ status: "reopened", notes: `Mês reaberto: ${data.reason}` })
        .in("id", exportsOfMonth.map((e) => e.id));
      if (updErr) throw new Error(`Falha ao marcar fechamento como reaberto: ${updErr.message}`);
    }

    // Recalcula a partir do mês reaberto (inclui o próprio mês, agora aberto).
    const employeeIds = Array.from(new Set(closedRows.map((r) => r.employee_id)));
    for (const empId of employeeIds) {
      await recalculateEmployeeLedger(context.supabase, empId, month);
    }

    await logAudit(context.supabase, context.userId, {
      action: "month.reopen",
      entityType: "payroll_export",
      entityId: exportsOfMonth?.[0]?.id ?? null,
      beforeSnapshot: {
        payroll_month: month,
        ledger_rows: closedRows.length,
        exports: exportsOfMonth ?? [],
      },
      afterSnapshot: { payroll_month: month, reason: data.reason },
    });

    return {
      month,
      reopened_rows: closedRows.length,
      had_official_xlsx: (exportsOfMonth ?? []).some((e) => e.status === "exported" || !!e.file_storage_path),
    };
  });

export const listPayrollExports = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("payroll_exports").select("*").order("payroll_month", { ascending: false }).limit(24);
    if (error) throw error;
    return data ?? [];
  });

/**
 * Composição do valor do mês para um colaborador: quais parcelas somam o valor.
 */
export const getMonthComposition = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    employee_id: z.string().uuid(),
    payroll_month: z.string(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const month = toMonthISO(data.payroll_month);
    const [itemsRes, ledgerRes, employeeRes] = await Promise.all([
      context.supabase
        .from("installment_plan_items")
        .select("id, competence_month, due_month, installment_number, installment_count, scheduled_amount_cents, installment_plans(source_type, notes)")
        .eq("employee_id", data.employee_id)
        .eq("due_month", month)
        .neq("status", "superseded")
        .order("competence_month"),
      context.supabase
        .from("payroll_monthly_ledger")
        .select("*")
        .eq("employee_id", data.employee_id)
        .eq("payroll_month", month)
        .maybeSingle(),
      context.supabase
        .from("employees")
        .select("id, full_name, payroll_code")
        .eq("id", data.employee_id)
        .maybeSingle(),
    ]);
    return {
      month,
      employee: employeeRes.data,
      ledger: ledgerRes.data,
      items: itemsRes.data ?? [],
    };
  });

export const listRecentUsages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("monthly_usage")
      .select("id, employee_id, competence_month, amount_cents, source_type, status, notes, created_at, employees(full_name, payroll_code)")
      .order("created_at", { ascending: false })
      .limit(100);
    return data ?? [];
  });
