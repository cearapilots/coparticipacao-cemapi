import { createFileRoute, useRouter, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, MailCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { friendlyAuthError } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/components/auth-shell";

export const Route = createFileRoute("/auth")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (data.user) throw redirect({ to: "/" });
  },
  component: AuthPage,
});

// O cadastro público foi removido: novos acessos são criados pelo
// administrador (Configurações → Usuários). Contas existentes entram normalmente.
function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "forgot" | "sent">("signin");
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) { toast.error(friendlyAuthError(error.message)); return; }
    router.navigate({ to: "/" });
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    setLoading(false);
    if (error) { toast.error(friendlyAuthError(error.message)); return; }
    setMode("sent");
  }

  return (
    <AuthShell>
      {mode === "signin" && (
        <form onSubmit={handleSignIn} className="space-y-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Entrar</h1>
            <p className="mt-1 text-sm text-muted-foreground">Use o e-mail e a senha do seu acesso.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" autoComplete="email" className="h-10" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Senha</Label>
              <button type="button" className="text-xs font-medium text-brand-ink hover:underline" onClick={() => setMode("forgot")}>
                Esqueci minha senha
              </button>
            </div>
            <Input id="password" type="password" autoComplete="current-password" className="h-10" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading && <Spinner />}{loading ? "Entrando..." : "Entrar"}
          </Button>
        </form>
      )}

      {mode === "forgot" && (
        <form onSubmit={handleForgot} className="space-y-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Esqueci minha senha</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Informe seu e-mail. Enviaremos um link para você criar uma senha nova.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email-forgot">E-mail</Label>
            <Input id="email-forgot" type="email" autoComplete="email" className="h-10" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading && <Spinner />}Enviar link
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => setMode("signin")}>
              <ArrowLeft className="h-4 w-4" />Voltar
            </Button>
          </div>
        </form>
      )}

      {mode === "sent" && (
        <div className="space-y-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-success">
            <MailCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Confira seu e-mail</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Se <b className="text-foreground">{email}</b> tiver acesso, o link chega em alguns minutos (veja também o spam).
              Se não chegar, peça ao administrador um link de nova senha.
            </p>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setMode("signin")}>Voltar para o login</Button>
        </div>
      )}
    </AuthShell>
  );
}
