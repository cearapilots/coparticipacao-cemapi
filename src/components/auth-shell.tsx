import type { ReactNode } from "react";
import { Logo, NauticalChart } from "@/components/brand";

/**
 * Moldura das telas públicas (login, nova senha): carta náutica em verde
 * ao fundo e o cartão de papel no centro.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-hero px-4 py-10">
      <NauticalChart className="opacity-[0.17]" />
      <div className="relative w-full max-w-[25rem]">
        <div className="mb-7 flex justify-center">
          <Logo tone="onDark" markClassName="h-11 w-11 drop-shadow-sm" className="gap-3" />
        </div>
        <div className="rounded-3xl bg-card p-7 text-card-foreground shadow-2xl shadow-black/30 sm:p-8">
          {children}
        </div>
        <p className="mt-6 text-center text-xs text-hero-foreground/60">
          Uso interno do RH · acesso liberado pelo administrador
        </p>
      </div>
    </div>
  );
}
