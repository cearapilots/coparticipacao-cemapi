import { createFileRoute, Outlet, redirect, Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ChevronDown, ClipboardCheck, CloudOff, FileText, Home, KeyRound, LogOut, Menu, Moon,
  RefreshCw, Settings, ShieldOff, Sun, Upload, Users, Wallet, Wrench,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getMyRoles } from "@/lib/settings.functions";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Loading } from "@/components/ui/spinner";
import { ChangePasswordDialog } from "@/components/change-password-dialog";
import { Logo, LogoMark } from "@/components/brand";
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
  { to: "/importacoes", label: "Importar PDF", icon: Upload },
  { to: "/fechamento", label: "Fechamento", icon: ClipboardCheck },
  { to: "/demonstrativos", label: "Demonstrativos", icon: FileText },
];
const records: NavItem[] = [{ to: "/colaboradores", label: "Colaboradores", icon: Users }];
// Ferramentas raras (nunca usadas na rotina): ficam recolhidas em "Mais".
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

function useNavItems(roles: string[]) {
  const canAct = roles.includes("admin") || roles.includes("rh");
  return {
    routineItems: canAct ? routine : routine.filter((r) => r.to !== "/demonstrativos"),
    moreItems: more.filter((m) => canAct || !m.actOnly),
  };
}

// Item ativo: texto em tinta + marcador laranja colado na borda do cabeçalho.
const activeMark =
  "text-foreground after:absolute after:inset-x-3 after:-bottom-px after:h-[3px] after:rounded-t-full after:bg-brand";

function TopLink({ item }: { item: NavItem }) {
  return (
    <Link
      to={item.to}
      activeOptions={{ exact: !!item.exact, includeSearch: false }}
      activeProps={{ className: activeMark, "aria-current": "page" }}
      className="relative flex h-full items-center whitespace-nowrap px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {item.label}
    </Link>
  );
}

function MoreMenu({ items }: { items: NavItem[] }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const inMore = items.some((m) => pathname.startsWith(m.to));
  if (items.length === 0) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className={cn(
          "relative flex h-full cursor-pointer items-center gap-1 whitespace-nowrap px-3 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          inMore && activeMark,
        )}
      >
        Mais <ChevronDown className="h-3.5 w-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {items.map((item) => (
          <DropdownMenuItem key={item.to} asChild>
            <Link to={item.to}>
              <item.icon className="h-4 w-4" />
              {item.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ email, roleLabel, dark, toggleTheme, onChangePassword, onSignOut }: {
  email: string;
  roleLabel: string;
  dark: boolean;
  toggleTheme: () => void;
  onChangePassword: () => void;
  onSignOut: () => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          className="flex cursor-pointer items-center gap-2 rounded-full border bg-card py-1 pl-1 pr-2.5 shadow-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Menu da conta"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-[11px] font-semibold uppercase text-primary-foreground">
            {email.slice(0, 2)}
          </span>
          <span className="hidden text-xs font-medium text-muted-foreground sm:block">{roleLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-sm font-medium" title={email}>{email}</div>
          <div className="text-xs text-muted-foreground">{roleLabel}</div>
        </DropdownMenuLabel>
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
  );
}

function MobileNav({ roles, onNavigate }: { roles: string[]; onNavigate: () => void }) {
  const { routineItems, moreItems } = useNavItems(roles);
  const group = (label: string, items: NavItem[]) => (
    <div className="space-y-0.5">
      <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </div>
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          activeOptions={{ exact: !!item.exact, includeSearch: false }}
          activeProps={{ className: "bg-accent text-foreground font-semibold", "aria-current": "page" }}
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-foreground/80 transition-colors hover:bg-accent"
          onClick={onNavigate}
        >
          <item.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
          {item.label}
        </Link>
      ))}
    </div>
  );
  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-5 py-4">
        <Logo />
      </div>
      <nav className="flex-1 overflow-y-auto p-3" aria-label="Principal">
        {group("Rotina do mês", routineItems)}
        {group("Cadastros", records)}
        {moreItems.length > 0 && group("Mais", moreItems)}
      </nav>
    </div>
  );
}

function CenteredNotice({ icon, tone = "muted", title, children, actions }: {
  icon: React.ReactNode;
  tone?: "muted" | "warning";
  title: string;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background p-4">
      <LogoMark className="h-10 w-10" title="Coparticipação" />
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-xs">
        <div
          className={cn(
            "mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full",
            tone === "warning" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground",
          )}
        >
          {icon}
        </div>
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{children}</p>
        <div className="mt-6 flex justify-center gap-2">{actions}</div>
      </div>
    </div>
  );
}

function NoAccess({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <CenteredNotice
      icon={<ShieldOff className="h-6 w-6" />}
      title="Sem acesso ainda"
      actions={<Button variant="outline" onClick={onSignOut}><LogOut className="h-4 w-4" />Sair</Button>}
    >
      A conta <b>{email}</b> entrou, mas ainda não tem permissão para ver o sistema.
      Peça ao administrador para liberar seu acesso.
    </CenteredNotice>
  );
}

function LoadError({ onRetry, onSignOut, retrying }: { onRetry: () => void; onSignOut: () => void; retrying: boolean }) {
  return (
    <CenteredNotice
      icon={<CloudOff className="h-6 w-6" />}
      tone="warning"
      title="Não foi possível falar com o banco de dados"
      actions={
        <>
          <Button onClick={onRetry} disabled={retrying}>
            <RefreshCw className={cn("h-4 w-4", retrying && "animate-spin")} />
            {retrying ? "Tentando..." : "Tentar de novo"}
          </Button>
          <Button variant="outline" onClick={onSignOut}>
            <LogOut className="h-4 w-4" />Sair
          </Button>
        </>
      }
    >
      Pode ser a internet ou o banco reiniciando depois de um tempo parado. Espere um minuto e tente de novo.
    </CenteredNotice>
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
  const { routineItems, moreItems } = useNavItems(roles);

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

  const roleLabel = roles.includes("admin") ? "Administrador" : roles.includes("rh") ? "RH" : "Leitura";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <Link
            to="/"
            aria-label="Coparticipação: início"
            className="-ml-1 mr-3 rounded-xl p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Logo subtitleClassName="hidden xl:block" />
          </Link>

          <nav className="hidden h-full items-stretch lg:flex" aria-label="Principal">
            {routineItems.map((item) => <TopLink key={item.to} item={item} />)}
            <span aria-hidden className="mx-2 my-5 w-px bg-border" />
            {records.map((item) => <TopLink key={item.to} item={item} />)}
            <MoreMenu items={moreItems} />
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <UserMenu
              email={email}
              roleLabel={roleLabel}
              dark={dark}
              toggleTheme={toggle}
              onChangePassword={() => setPwOpen(true)}
              onSignOut={handleSignOut}
            />
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </header>

      {/* Menu em gaveta (celular e telas estreitas) */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="right" className="w-72 p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <MobileNav roles={roles} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-16 pt-6 sm:px-6 md:pt-9">
        <Outlet />
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-muted-foreground sm:px-6">
          <span>Coparticipação Unimed · Ceará Marine Pilots</span>
          <span>Uso interno do RH</span>
        </div>
      </footer>

      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </div>
  );
}
