import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Central do mês — SOMENTE LEITURA. A lógica fica em month-center.server.ts.
 */
export const getMonthCenter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ month: z.string().optional().nullable() }).parse(d ?? {}))
  .handler(async ({ context, data }) => {
    const { buildMonthCenter } = await import("./month-center.server");
    return buildMonthCenter(context.supabase, data.month);
  });

/**
 * Mês sugerido para o Fechamento: o mês aberto mais antigo antes do foco
 * (mês esquecido) ou, se não houver, o próprio mês em foco.
 */
export function suggestedClosingMonth(center: {
  open_past_months: string[];
  focus_month: string;
}): string {
  return center.open_past_months[0] ?? center.focus_month;
}

/** Checklist do fechamento (SOMENTE LEITURA) para um mês da folha. */
export const getClosingChecklist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ payroll_month: z.string() }).parse(d))
  .handler(async ({ context, data }) => {
    const { buildClosingChecklist } = await import("./month-center.server");
    return buildClosingChecklist(context.supabase, data.payroll_month);
  });
