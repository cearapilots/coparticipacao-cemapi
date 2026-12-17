import { createFileRoute, Outlet, redirect, Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Anchor, ChevronDown, ChevronsUpDown, ClipboardCheck, CloudOff, FileText, Home, KeyRound, LogOut, Menu, Moon,
  RefreshCw, Settings, ShieldOff, Sun, Upload, Users, Wallet, Wrench,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getMyRoles } from "@/lib/settings.functions";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loading } from "@/components/ui/spinner";
import { ChangePasswordDialog } from "@/components/change-password-dialog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

type AppPath =
  | "/" | "/importacoes" | "/fechamento" | "/demonstrativos" | "/colaboradores"
  | "/lancamentos" | "/saldo-inicial" | "/configuracoes";
type NavItem = {
  to: AppPath;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  /** Só aparece para admin/RH (quem pode alterar dados). */
  actOnly?: boolean;
};

// Menu na ordem da rotina mensal (levantada no histórico de uso).
const routine: NavItem[] = [
  { to: "/", label: "Início", icon: Home, exact: true },
  { to: "/importacoes", label: "Importar Unimed", icon: Upload },
  { to: "/fechamento", label: "Fechamento", icon: ClipboardCheck },
  { to: "/demonstrativos", label: "Demonstrativos", icon: FileText },
];
const records: NavItem[] = [{ to: "/colaboradores", label: "Colaboradores", icon: Users }];
// Ferramentas raras (nunca usadas na rotina): ficam recolhidas.
const more: NavItem[] = [
  { to: "/lancamentos", label: "Ajustes manuais", icon: Wrench, actOnly: true },
  { to: "/saldo-inicial", label: "Saldo inicial", icon: Wallet, actOnly: true },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];

function useTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const stored = localStorage.getItem("theme");
    const isDark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, []);
  const toggle = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      localStorage.setItem("theme", next ? "dark" : "light");
      return next;
    });
  };
  return { dark, toggle };
}

const linkCls =
  "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";
const activeCls = "bg-sidebar-accent text-sidebar-accent-foreground font-medium";

function NavLinks({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  return (
    <>
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          activeOptions={{ exact: !!item.exact, includeSearch: false }}
          activeProps={{ className: activeCls }}
          className={linkCls}
          onClick={onNavigate}
        >
          <item.icon className="h-4 w-4 shrink-0" />
          {item.label}
        </Link>
      ))}
    </>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wide text-sidebar-foreground/50">
      {children}
    </div>
  );
}

function NavContent({ roles, email, onNavigate, onSignOut, dark, toggleTheme, onChangePassword }: {
  roles: string[];
  email: string;
  onNavigate?: () => void;
  onSignOut: () => void;
  dark: boolean;
  toggleTheme: () => void;
  onChangePassword: () => void;
}) {
  const isAdmin = roles.includes("admin");
  const canAct = isAdmin || roles.includes("rh");
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const inMore = more.some((m) => pathname.startsWith(m.to));
  const [moreOpen, setMoreOpen] = useState(inMore);
  useEffect(() => { if (inMore) setMoreOpen(true); }, [inMore]);

  const routineItems = canAct ? routine : routine.filter((r) => r.to !== "/demonstrativos");
  const moreItems = more.filter((m) => canAct || !m.actOnly);
  const roleLabel = isAdmin ? "Administrador" : roles.includes("rh") ? "RH" : "Leitura";

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2.5 border-b border-sidebar-border px-4 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sidebar-accent text-sidebar-primary">
          <Anchor className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="truncate font-semibold leading-tight">Coparticipação</div>
          <div className="truncate text-xs text-sidebar-foreground/60">Unimed · Ceará Marine Pilots</div>
        </div>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
        <GroupLabel>Rotina do mês</GroupLabel>
        <NavLinks items={routineItems} onNavigate={onNavigate} />
        <GroupLabel>Cadastros</GroupLabel>
        <NavLinks items={records} onNavigate={onNavigate} />
        {moreItems.length > 0 && (
          <Collapsible open={moreOpen} onOpenChange={setMoreOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between px-3 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wide text-sidebar-foreground/50 hover:text-sidebar-foreground/80">
              Mais
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", moreOpen && "rotate-180")} />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-0.5">
              <NavLinks items={moreItems} onNavigate={onNavigate} />
            </CollapsibleContent>
          </Collapsible>
        )}
      </nav>

      <div className="border-t border-sidebar-border p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-sidebar-accent">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs font-semibold uppercase">
                {email.slice(0, 2)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm" title={email}>{email}</div>
                <div className="text-xs text-sidebar-foreground/60">{roleLabel}</div>
              </div>
              <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-60" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChangePassword()}>
              <KeyRound className="h-4 w-4" />Alterar senha
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={(e) => { e.preventDefault(); toggleTheme(); }}>
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {dark ? "Tema claro" : "Tema escuro"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onSignOut()}>
              <LogOut className="h-4 w-4" />Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function NoAccess({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <ShieldOff className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-semibold">Sem acesso ainda</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          A conta <b>{email}</b> entrou, mas ainda não tem permissão para ver o sistema.
          Peça ao administrador para liberar seu acesso.
        </p>
        <Button variant="outline" className="mt-6" onClick={onSignOut}>
          <LogOut className="h-4 w-4" />Sair
        </Button>
      </div>
    </div>
  );
}

function LoadError({ onRetry, onSignOut, retrying }: { onRetry: () => void; onSignOut: () => void; retrying: boolean }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-warning/15 text-warning">
          <CloudOff className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-semibold">Não foi possível falar com o banco de dados</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Pode ser a internet ou o banco reiniciando depois de um tempo parado. Espere um minuto e tente de novo.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={onRetry} disabled={retrying}>
            <RefreshCw className={cn("h-4 w-4", retrying && "animate-spin")} />
            {retrying ? "Tentando..." : "Tentar de novo"}
          </Button>
          <Button variant="outline" onClick={onSignOut}>
            <LogOut className="h-4 w-4" />Sair
          </Button>
        </div>
      </div>
    </div>
  );
}

function AuthenticatedLayout() {
  const router = useRouter();
  const [email, setEmail] = useState<string>("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const { dark, toggle } = useTheme();
  const fetchRoles = useServerFn(getMyRoles);
  const rolesQ = useQuery({ queryKey: ["my-roles"], queryFn: () => fetchRoles() });
  const roles = rolesQ.data ?? [];

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") router.navigate({ to: "/auth", replace: true });
    });
    return () => sub.subscription.unsubscribe();
  }, [router]);

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.navigate({ to: "/auth", replace: true });
  }

  if (rolesQ.isLoading) return <Loading className="min-h-screen" />;
  if (rolesQ.isError) {
    return <LoadError onRetry={() => rolesQ.refetch()} onSignOut={handleSignOut} retrying={rolesQ.isFetching} />;
  }
  if (rolesQ.isSuccess && roles.length === 0) return <NoAccess email={email} onSignOut={handleSignOut} />;

  const navProps = {
    roles,
    email,
    onSignOut: handleSignOut,
    dark,
    toggleTheme: toggle,
    onChangePassword: () => { setMobileOpen(false); setPwOpen(true); },
  };

  return (
    <div className="flex min-h-screen bg-muted/40">
      {/* Menu fixo (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-sidebar-border md:block">
        <NavContent {...navProps} />
      </aside>

      {/* Menu em gaveta (celular) */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 border-sidebar-border p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <NavContent {...navProps} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <main className="min-w-0 flex-1">
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background px-4 py-3 md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </Button>
          <span className="font-semibold">Coparticipação</span>
        </div>
        <div className="mx-auto max-w-7xl p-4 md:p-6">
          <Outlet />
        </div>
      </main>

      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </div>
  );
}
