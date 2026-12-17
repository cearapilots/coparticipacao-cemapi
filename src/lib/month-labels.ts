// Rótulos de mês só para a interface (os cálculos usam src/lib/calc/date.ts).
const LONG = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "2026-12-01" -> "dezembro de 2026" (ou "Dezembro de 2026" com capitalize). */
export function monthLong(month: string, capitalize = false): string {
  const [y, m] = month.split("-");
  const name = LONG[Number(m) - 1] ?? m;
  return `${capitalize ? name[0].toUpperCase() + name.slice(1) : name} de ${y}`;
}

/** "2026-12-01" -> { name: "dez", year: "26" } */
export function monthShort(month: string): { name: string; year: string } {
  const [y, m] = month.split("-");
  return { name: SHORT[Number(m) - 1] ?? m, year: y.slice(2) };
}
