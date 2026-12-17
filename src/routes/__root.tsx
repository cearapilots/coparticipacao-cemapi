import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { buttonVariants } from "@/components/ui/button";
import { LogoMark } from "@/components/brand";
import { cn } from "@/lib/utils";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <LogoMark className="mx-auto h-12 w-12" />
        <p className="mt-6 font-display text-7xl font-semibold tracking-tight text-foreground">404</p>
        <h1 className="mt-2 font-display text-xl font-semibold text-foreground">Página não encontrada</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          O endereço não existe ou mudou de lugar.
        </p>
        <div className="mt-6">
          <Link to="/" className={buttonVariants()}>
            Ir para o início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <LogoMark className="mx-auto mb-6 h-12 w-12" />
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Algo deu errado. Tente de novo; se continuar, pode ser a internet ou o banco de dados fora do ar por alguns minutos.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className={buttonVariants()}
          >
            Tentar de novo
          </button>
          <a
            href="/"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            Ir para o início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Coparticipação Unimed · Ceará Marine Pilots" },
      { name: "theme-color", content: "#fbf9f5", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#0c120f", media: "(prefers-color-scheme: dark)" },
      { name: "description", content: "Sistema interno de controle de coparticipação, parcelamento e fechamento mensal para o RH." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Coparticipação Unimed · Ceará Marine Pilots" },
      { property: "og:description", content: "Sistema interno de controle de coparticipação, parcelamento e fechamento mensal para o RH." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Coparticipação Unimed · Ceará Marine Pilots" },
      { name: "twitter:description", content: "Sistema interno de controle de coparticipação, parcelamento e fechamento mensal para o RH." },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // Logo (boia + cruz): SVG nos navegadores atuais, ICO como reserva.
      { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
