import { Badge } from "@/components/ui/badge";
import { CheckCircle2, CircleDashed, Clock, FileSpreadsheet, Lock, XCircle } from "lucide-react";

type Variant = "default" | "secondary" | "destructive" | "outline" | "success" | "warning";
type Entry = { label: string; variant: Variant; icon?: React.ComponentType<{ className?: string }> };

// Status de um mês da folha (derivado do ledger).
const MONTH: Record<string, Entry> = {
  projected: { label: "Aberto", variant: "outline", icon: CircleDashed },
  closed: { label: "Fechado", variant: "secondary", icon: Lock },
  exported: { label: "Fechado · Excel gerado", variant: "success", icon: FileSpreadsheet },
};

// Status de um lote de importação.
const BATCH: Record<string, Entry> = {
  draft: { label: "Rascunho", variant: "outline" },
  pending_review: { label: "Aguardando revisão", variant: "warning", icon: Clock },
  confirmed: { label: "Confirmado", variant: "success", icon: CheckCircle2 },
  cancelled: { label: "Cancelado", variant: "outline", icon: XCircle },
  error: { label: "Erro", variant: "destructive", icon: XCircle },
};

/** Selo de status com ícone + texto (nunca só cor). */
export function StatusBadge({
  kind,
  status,
  className,
}: {
  kind: "month" | "batch";
  status: string;
  className?: string;
}) {
  const map = kind === "month" ? MONTH : BATCH;
  const e = map[status] ?? { label: status, variant: "outline" as const };
  const Icon = e.icon;
  return (
    <Badge variant={e.variant} className={className}>
      {Icon && <Icon className="mr-1 h-3 w-3" />}
      {e.label}
    </Badge>
  );
}
