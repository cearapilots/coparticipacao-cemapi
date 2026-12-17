import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getMyRoles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("user_roles").select("role").eq("user_id", context.userId);
    return (data ?? []).map((r) => r.role as string);
  });

export const listSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("app_settings").select("*").order("setting_key");
    if (error) throw error;
    return data ?? [];
  });

export const updateSetting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    setting_key: z.string(),
    setting_value: z.any(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const { requireAnyRole } = await import("../lib/authz.server");
    await requireAnyRole(context.supabase, context.userId, ["admin"]);
    const { logAudit } = await import("../lib/audit.server");

    const { data: before } = await context.supabase
      .from("app_settings").select("*").eq("setting_key", data.setting_key).maybeSingle();

    const { data: updated, error } = await context.supabase
      .from("app_settings")
      .update({ setting_value: data.setting_value, updated_by: context.userId })
      .eq("setting_key", data.setting_key).select("*").single();
    if (error) throw error;

    await logAudit(context.supabase, context.userId, {
      action: "setting.update", entityType: "app_setting", entityId: updated.id,
      beforeSnapshot: before, afterSnapshot: updated,
    });
    return updated;
  });

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAnyRole } = await import("../lib/authz.server");
    await requireAnyRole(context.supabase, context.userId, ["admin"]);

    const [profiles, roles] = await Promise.all([
      context.supabase.from("profiles").select("*").order("email"),
      context.supabase.from("user_roles").select("*"),
    ]);
    const rolesByUser = new Map<string, string[]>();
    for (const r of roles.data ?? []) {
      const list = rolesByUser.get(r.user_id) ?? [];
      list.push(r.role);
      rolesByUser.set(r.user_id, list);
    }
    return (profiles.data ?? []).map((p) => ({ ...p, roles: rolesByUser.get(p.id) ?? [] }));
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    user_id: z.string().uuid(),
    role: z.enum(["admin", "rh", "leitura"]),
    grant: z.boolean(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const { requireAnyRole } = await import("../lib/authz.server");
    await requireAnyRole(context.supabase, context.userId, ["admin"]);
    const { logAudit } = await import("../lib/audit.server");

    if (data.grant) {
      await context.supabase.from("user_roles")
        .upsert({ user_id: data.user_id, role: data.role }, { onConflict: "user_id,role" });
    } else {
      await context.supabase.from("user_roles").delete()
        .eq("user_id", data.user_id).eq("role", data.role);
    }
    await logAudit(context.supabase, context.userId, {
      action: data.grant ? "role.grant" : "role.revoke",
      entityType: "user_role", entityId: data.user_id,
      afterSnapshot: { role: data.role, grant: data.grant },
    });
    return { ok: true };
  });

// O link precisa voltar para a tela de definir senha do próprio sistema.
const redirectSchema = z
  .string()
  .url()
  .refine((u) => new URL(u).pathname === "/redefinir-senha", "Destino de redirecionamento inválido");

/**
 * Admin cria um usuário com o papel escolhido e recebe o LINK DE CONVITE
 * para enviar à pessoa (WhatsApp, e-mail). Não depende do envio de e-mail do
 * Supabase, que no plano gratuito só entrega para membros da equipe.
 */
export const inviteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    email: z.string().trim().toLowerCase().email("E-mail inválido"),
    full_name: z.string().trim().min(2, "Informe o nome").max(120),
    role: z.enum(["admin", "rh", "leitura"]),
    redirect_to: redirectSchema,
  }).parse(d))
  .handler(async ({ context, data }) => {
    const { requireAnyRole } = await import("../lib/authz.server");
    await requireAnyRole(context.supabase, context.userId, ["admin"]);
    const { logAudit } = await import("../lib/audit.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: link, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "invite",
      email: data.email,
      options: { data: { full_name: data.full_name }, redirectTo: data.redirect_to },
    });
    if (error || !link?.user || !link.properties) {
      const msg = error?.message ?? "erro desconhecido";
      if (/already|exist|registered/i.test(msg)) {
        throw new Error("Já existe um usuário com este e-mail. Na lista, use \"Link de nova senha\".");
      }
      throw new Error(`Não foi possível criar o convite: ${msg}`);
    }
    const userId = link.user.id;

    // Deixa exatamente o papel escolhido (o gatilho antigo dava 'leitura' a todo cadastro).
    const { error: delErr } = await context.supabase
      .from("user_roles").delete().eq("user_id", userId).neq("role", data.role);
    if (delErr) throw new Error(`Usuário criado, mas falhou ao ajustar papéis: ${delErr.message}`);
    const { error: roleErr } = await context.supabase
      .from("user_roles").upsert({ user_id: userId, role: data.role }, { onConflict: "user_id,role" });
    if (roleErr) throw new Error(`Usuário criado, mas falhou ao dar o papel: ${roleErr.message}`);

    await logAudit(context.supabase, context.userId, {
      action: "user.invite",
      entityType: "user",
      entityId: userId,
      afterSnapshot: { email: data.email, full_name: data.full_name, role: data.role },
    });
    return { user_id: userId, action_link: link.properties.action_link };
  });

/**
 * Admin gera um LINK DE NOVA SENHA para um usuário que esqueceu a senha.
 * O link é mostrado só para o admin (nunca vai para a auditoria).
 */
export const createPasswordLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user_id: z.string().uuid(), redirect_to: redirectSchema }).parse(d))
  .handler(async ({ context, data }) => {
    const { requireAnyRole } = await import("../lib/authz.server");
    await requireAnyRole(context.supabase, context.userId, ["admin"]);
    const { logAudit } = await import("../lib/audit.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: profile, error: pErr } = await context.supabase
      .from("profiles").select("email").eq("id", data.user_id).maybeSingle();
    if (pErr) throw pErr;
    if (!profile?.email) throw new Error("Usuário sem e-mail cadastrado.");

    const { data: link, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "recovery",
      email: profile.email,
      options: { redirectTo: data.redirect_to },
    });
    if (error || !link?.properties) throw new Error(`Não foi possível gerar o link: ${error?.message ?? "erro desconhecido"}`);

    await logAudit(context.supabase, context.userId, {
      action: "user.password_link",
      entityType: "user",
      entityId: data.user_id,
      afterSnapshot: { email: profile.email },
    });
    return { action_link: link.properties.action_link };
  });
