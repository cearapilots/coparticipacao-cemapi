import type { CSSProperties, ReactNode } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type StepState = "done" | "current" | "warning" | "todo";

export interface Step {
  key: string;
  title: string;
  state: StepState;
  description?: ReactNode;
  action?: ReactNode;
}

const stateLabel: Record<StepState, string> = {
  done: "concluída",
  current: "em andamento",
  warning: "precisa de atenção",
  todo: "pendente",
};

/**
 * "Rota do mês": as etapas como pontos de uma rota pontilhada, na
 * horizontal no computador e na vertical no celular. O estado aparece por
 * ícone + texto (nunca só pela cor).
 */
export function Stepper({ steps, className }: { steps: Step[]; className?: string }) {
  // Só a primeira etapa em andamento é "a de agora"; as seguintes já estão
  // liberadas, mas aparecem mais discretas.
  const nowIdx = steps.findIndex((s) => s.state === "current");
  return (
    <ol
      className={cn("grid gap-5 md:grid-cols-[repeat(var(--steps),minmax(0,1fr))] md:gap-3", className)}
      style={{ "--steps": steps.length } as CSSProperties}
    >
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const isNow = i === nowIdx;
        return (
          <li key={s.key} className="relative flex gap-3 md:flex-col">
            {!last && (
              <span
                aria-hidden
                className={cn(
                  "absolute -bottom-5 left-4 top-9 border-l-2 border-dashed md:bottom-auto md:left-11 md:right-0 md:top-4 md:border-l-0 md:border-t-2",
                  s.state === "done" ? "border-success/45" : "border-border",
                )}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                s.state === "done" && "bg-success/12 text-success ring-1 ring-success/35",
                s.state === "current" && isNow && "bg-primary text-primary-foreground ring-4 ring-primary/15",
                s.state === "current" && !isNow && "bg-primary/10 text-primary ring-1 ring-primary/30",
                s.state === "warning" && "bg-warning/15 text-warning ring-1 ring-warning/40",
                s.state === "todo" && "border-2 border-dashed border-border bg-card text-muted-foreground",
              )}
            >
              {s.state === "done" ? (
                <Check className="h-4 w-4" strokeWidth={2.5} />
              ) : s.state === "warning" ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                i + 1
              )}
              <span className="sr-only">Etapa {i + 1}: {stateLabel[s.state]}</span>
            </span>
            <div className="min-w-0 md:pr-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground" aria-hidden>
                Etapa {i + 1}
                {isNow && <span className="text-brand-ink"> · agora</span>}
              </div>
              <div className={cn("mt-0.5 text-sm font-semibold", s.state === "todo" && "text-muted-foreground")}>
                {s.title}
              </div>
              {s.description && <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{s.description}</div>}
              {s.action && <div className="mt-2 flex flex-wrap gap-2">{s.action}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
