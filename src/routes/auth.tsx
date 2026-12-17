import { createFileRoute, useRouter, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Anchor, ArrowLeft, MailCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { friendlyAuthError } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";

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
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2 text-sm font-medium opacity-90">
          <Anchor className="h-5 w-5" /> Ceará Marine Pilots
        </div>
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight">Coparticipação Unimed</h1>
          <p className="max-w-md text-sidebar-foreground/75">
            Importe o PDF da Unimed, confira, feche o mês e gere o Excel da folha e os demonstrativos,
            tudo em um só lugar.
          </p>
        </div>
        <p className="text-xs text-sidebar-foreground/60">Uso interno · RH</p>
        <svg aria-hidden className="pointer-events-none absolute -bottom-10 -right-10 h-72 w-72 text-sidebar-foreground/5" viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth="10">
          <circle cx="100" cy="40" r="18" />
          <path d="M100 58v122M55 95h90M30 130c10 35 40 50 70 50s60-15 70-50" />
        </svg>
      </div>

      <div className="flex items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1 lg:hidden">
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Anchor className="h-4 w-4" /> Ceará Marine Pilots
            </div>
            <div className="text-2xl font-semibold tracking-tight">Coparticipação Unimed</div>
          </div>

          {mode === "signin" && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold">Entrar</h2>
                <p className="text-sm text-muted-foreground">Use o e-mail e a senha do seu acesso.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Senha</Label>
                  <button type="button" className="text-xs text-primary hover:underline" onClick={() => setMode("forgot")}>
                    Esqueci minha senha
                  </button>
                </div>
                <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Spinner />}{loading ? "Entrando..." : "Entrar"}
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Acesso restrito. Novos usuários são adicionados pelo administrador.
              </p>
            </form>
          )}

          {mode === "forgot" && (
            <form onSubmit={handleForgot} className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold">Esqueci minha senha</h2>
                <p className="text-sm text-muted-foreground">
                  Informe seu e-mail. Enviaremos um link para você criar uma senha nova.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email-forgot">E-mail</Label>
                <Input id="email-forgot" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Spinner />}Enviar link
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setMode("signin")}>
                <ArrowLeft className="h-4 w-4" />Voltar
              </Button>
            </form>
          )}

          {mode === "sent" && (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-success">
                <MailCheck className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-xl font-semibold">Confira seu e-mail</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Se <b>{email}</b> tiver acesso, o link chega em alguns minutos (veja também o spam).
                  Se não chegar, peça ao administrador um link de nova senha.
                </p>
              </div>
              <Button variant="outline" className="w-full" onClick={() => setMode("signin")}>Voltar para o login</Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
