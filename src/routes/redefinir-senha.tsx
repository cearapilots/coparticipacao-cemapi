import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyRound, ShieldX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { friendlyAuthError } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loading, Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/components/auth-shell";

/**
 * Página pública aberta pelo link de "esqueci minha senha" ou pelo link de
 * convite. O cliente do Supabase lê o token do endereço e abre a sessão;
 * aqui a pessoa só define a senha nova.
 */
export const Route = createFileRoute("/redefinir-senha")({
  ssr: false,
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<"loading" | "form" | "invalid">("loading");
  const [isInvite, setIsInvite] = useState(false);
  const [problem, setProblem] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    if (hash.get("type") === "invite") setIsInvite(true);
    const err = hash.get("error_description") ?? query.get("error_description");
    if (err) {
      setProblem(friendlyAuthError(err));
      setPhase("invalid");
      return;
    }
    let settled = false;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session && !settled) { settled = true; setPhase("form"); }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) { settled = true; setPhase("form"); return; }
      setTimeout(() => {
        if (!settled) {
          setProblem("Abra esta página pelo link recebido. Se o link expirou, peça um novo.");
          setPhase("invalid");
        }
      }, 2500);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) { toast.error("A senha precisa ter pelo menos 8 caracteres."); return; }
    if (pw !== pw2) { toast.error("As duas senhas não são iguais."); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { toast.error(friendlyAuthError(error.message)); return; }
    toast.success(isInvite ? "Senha criada. Bem-vindo(a)!" : "Senha alterada.");
    router.navigate({ to: "/", replace: true });
  }

  return (
    <AuthShell>
      <div className="mb-5 space-y-2 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          {phase === "invalid" ? <ShieldX className="h-6 w-6" /> : <KeyRound className="h-6 w-6" />}
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {isInvite ? "Crie sua senha" : "Definir nova senha"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isInvite ? "Seu acesso foi liberado. Escolha uma senha para entrar." : "Escolha uma senha nova para a sua conta."}
        </p>
      </div>
      {phase === "loading" && <Loading label="Validando o link..." />}
      {phase === "invalid" && (
        <div className="space-y-4 text-center">
          <p className="text-sm text-muted-foreground">{problem}</p>
          <Button asChild className="w-full"><Link to="/auth">Voltar para o login</Link></Button>
        </div>
      )}
      {phase === "form" && (
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pw">Nova senha</Label>
            <Input id="pw" type="password" autoComplete="new-password" className="h-10" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw2">Repita a nova senha</Label>
            <Input id="pw2" type="password" autoComplete="new-password" className="h-10" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={8} />
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy && <Spinner />}{isInvite ? "Criar senha e entrar" : "Salvar e entrar"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
