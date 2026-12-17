import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig,
} from "@/components/ui/chart";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/status-badge";
import { centsToMoney } from "@/lib/calc/money";
import { formatMonthPtBR } from "@/lib/calc/date";

// Paleta categórica validada (slots 1 e 2; ver styles.css). Ordem fixa:
// o descontado é a série principal (slot 1), o lançado é o contexto (slot 2).
const config = {
  descontado: { label: "Descontado em folha", color: "var(--chart-1)" },
  lancado: { label: "Lançado pela Unimed", color: "var(--chart-2)" },
} satisfies ChartConfig;

export interface HistoryPoint {
  month: string;
  lancado_cents: number;
  descontado_cents: number;
  status: string;
}

const reais = (v: number) =>
  `R$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;

/**
 * Lançado (competência) x descontado (folha) nos últimos 6 meses.
 * Um único eixo (os dois em R$). Visão em tabela ao lado, para quem não
 * enxerga bem as cores e para conferir os números exatos.
 */
export function MonthHistoryChart({ data }: { data: HistoryPoint[] }) {
  const rows = data.map((d) => ({
    // "Ago/2026" -> "Ago/26": cabe os 6 meses mesmo na coluna lateral.
    label: formatMonthPtBR(d.month).replace(/\/\d{2}(\d{2})$/, "/$1"),
    descontado: d.descontado_cents / 100,
    lancado: d.lancado_cents / 100,
  }));

  return (
    <Tabs defaultValue="grafico">
      <TabsList className="h-8">
        <TabsTrigger value="grafico" className="text-xs">Gráfico</TabsTrigger>
        <TabsTrigger value="tabela" className="text-xs">Tabela</TabsTrigger>
      </TabsList>
      <TabsContent value="grafico" className="mt-3">
        <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
          <BarChart data={rows} barGap={2} barCategoryGap="30%" accessibilityLayer margin={{ left: 4, right: 4, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval={0} fontSize={11} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={72}
              tickCount={5}
              allowDecimals={false}
              tickFormatter={(v: number) => reais(v)}
            />
            <ChartTooltip
              cursor={{ fillOpacity: 0.6 }}
              content={
                <ChartTooltipContent
                  indicator="line"
                  formatter={(value, name) => (
                    <div className="flex w-full items-center justify-between gap-4">
                      <span className="text-muted-foreground">
                        {config[name as keyof typeof config]?.label ?? name}
                      </span>
                      <span className="font-medium tabular-nums text-foreground">
                        {centsToMoney(Math.round(Number(value) * 100))}
                      </span>
                    </div>
                  )}
                />
              }
            />
            <ChartLegend verticalAlign="top" content={<ChartLegendContent verticalAlign="top" />} />
            <Bar dataKey="descontado" fill="var(--color-descontado)" radius={[4, 4, 0, 0]} maxBarSize={24} />
            <Bar dataKey="lancado" fill="var(--color-lancado)" radius={[4, 4, 0, 0]} maxBarSize={24} />
          </BarChart>
        </ChartContainer>
      </TabsContent>
      <TabsContent value="tabela" className="mt-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mês</TableHead>
              <TableHead className="text-right">Lançado pela Unimed</TableHead>
              <TableHead className="text-right">Descontado em folha</TableHead>
              <TableHead>Situação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((d) => (
              <TableRow key={d.month}>
                <TableCell>{formatMonthPtBR(d.month)}</TableCell>
                <TableCell className="text-right">{centsToMoney(d.lancado_cents)}</TableCell>
                <TableCell className="text-right">{centsToMoney(d.descontado_cents)}</TableCell>
                <TableCell>
                  {d.status === "none" ? (
                    <span className="text-xs text-muted-foreground">sem dados</span>
                  ) : (
                    <StatusBadge kind="month" status={d.status} />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TabsContent>
    </Tabs>
  );
}
