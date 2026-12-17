import type { ComponentType, ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type StatTone = "default" | "primary" | "success" | "warning" | "danger";

const iconTone: Record<StatTone, string> = {
  default: "text-muted-foreground bg-muted",
  primary: "text-primary bg-primary/10",
  success: "text-success bg-success/10",
  warning: "text-warning bg-warning/15",
  danger: "text-destructive bg-destructive/10",
};

/**
 * Card de indicador: rótulo, valor em destaque e uma linha de apoio.
 * O valor usa algarismos proporcionais (número isolado); colunas de tabela
 * usam tabular-nums via styles.css.
 */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  tone?: StatTone;
  className?: string;
}) {
  return (
    <Card className={cn("shadow-sm", className)}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium leading-tight text-muted-foreground">{label}</div>
            <div
              className={cn(
                "mt-1.5 text-2xl font-semibold tracking-tight",
                tone === "warning" && "text-warning",
                tone === "danger" && "text-destructive",
              )}
            >
              {value}
            </div>
            {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
          </div>
          {Icon && (
            <div className={cn("shrink-0 rounded-lg p-2", iconTone[tone])}>
              <Icon className="h-4 w-4" />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
