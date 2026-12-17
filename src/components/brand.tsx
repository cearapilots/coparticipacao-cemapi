import { cn } from "@/lib/utils";

/**
 * Marca do sistema: boia salva-vidas (mar da praticagem) com a cruz da
 * saúde no centro. Mesmo desenho do favicon (public/favicon.svg).
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-8 w-8 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <rect width="64" height="64" rx="15" fill="#134834" />
      <circle cx="32" cy="32" r="16" fill="none" stroke="#f9f3e6" strokeWidth="12" />
      <circle
        cx="32" cy="32" r="16" fill="none" stroke="#ec6e38" strokeWidth="12"
        strokeDasharray="9.42 15.71" strokeDashoffset="4.71"
      />
      <path d="M32 27.5v9M27.5 32h9" stroke="#f9f3e6" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

/** Logo completo: boia + nome do sistema (+ linha de apoio opcional). */
export function Logo({
  className,
  markClassName,
  subtitle = "Unimed · Ceará Marine Pilots",
  subtitleClassName,
  tone = "default",
}: {
  className?: string;
  markClassName?: string;
  subtitleClassName?: string;
  subtitle?: string | null;
  tone?: "default" | "onDark";
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      <div className="min-w-0 leading-none">
        <div
          className={cn(
            "truncate font-display text-[1.1rem] font-semibold tracking-tight",
            tone === "onDark" ? "text-hero-foreground" : "text-foreground",
          )}
        >
          Coparticipação
        </div>
        {subtitle && (
          <div
            className={cn(
              "mt-1 truncate text-[11px] font-medium",
              tone === "onDark" ? "text-hero-foreground/70" : "text-muted-foreground",
              subtitleClassName,
            )}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Fundo decorativo de carta náutica (isóbatas e sondagens), para painéis
 * verdes. Puramente visual: escondido de leitores de tela.
 */
export function NauticalChart({ className }: { className?: string }) {
  return (
    <img
      src="/brand/carta-nautica.svg"
      alt=""
      aria-hidden
      draggable={false}
      className={cn("pointer-events-none absolute inset-0 h-full w-full select-none object-cover opacity-[0.14]", className)}
    />
  );
}
