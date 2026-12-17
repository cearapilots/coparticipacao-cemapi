import type { ReactNode } from "react";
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

/** Lista vertical de etapas, com ícone e texto de estado (nunca só cor). */
export function Stepper({ steps }: { steps: Step[] }) {
  return (
    <ol className="relative">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <li key={s.key} className="relative flex gap-4 pb-6 last:pb-0">
            {!last && (
              <span
                aria-hidden
                className={cn(
                  "absolute left-[15px] top-8 h-[calc(100%-2rem)] w-px",
                  s.state === "done" ? "bg-success/40" : "bg-border",
                )}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
                s.state === "done" && "border-success/30 bg-success/10 text-success",
                s.state === "current" && "border-primary bg-primary text-primary-foreground",
                s.state === "warning" && "border-warning/40 bg-warning/15 text-warning",
                s.state === "todo" && "border-border bg-background text-muted-foreground",
              )}
            >
              {s.state === "done" ? (
                <Check className="h-4 w-4" />
              ) : s.state === "warning" ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                i + 1
              )}
              <span className="sr-only">Etapa {i + 1}: {stateLabel[s.state]}</span>
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div
                className={cn(
                  "text-sm font-medium",
                  s.state === "todo" && "text-muted-foreground",
                )}
              >
                {s.title}
              </div>
              {s.description && <div className="mt-0.5 text-sm text-muted-foreground">{s.description}</div>}
              {s.action && <div className="mt-2 flex flex-wrap gap-2">{s.action}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
