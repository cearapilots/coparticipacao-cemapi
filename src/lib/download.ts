/**
 * Utilitário CLIENTE para baixar arquivos sem depender de pop-up.
 *
 * window.open() depois de uma operação demorada (fechar o mês, gerar vários
 * PDFs) costuma ser bloqueado pelo navegador. Aqui o arquivo é buscado como
 * blob e salvo por um <a download>, que não é afetado pelo bloqueador.
 */

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Baixa um link assinado (Supabase Storage) com o nome de arquivo dado. */
export async function downloadFromUrl(url: string, fileName: string) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    saveBlob(await res.blob(), fileName);
  } catch {
    // Último recurso: abre o link direto (o navegador pode pedir permissão).
    window.open(url, "_blank", "noopener");
  }
}

/** Junta vários PDFs (links assinados) em um único arquivo, no navegador. */
export async function mergePdfsFromUrls(urls: string[]): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const merged = await PDFDocument.create();
  for (const url of urls) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Falha ao baixar um dos PDFs (HTTP ${res.status}).`);
    const doc = await PDFDocument.load(await res.arrayBuffer());
    const pages = await merged.copyPages(doc, doc.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }
  const bytes = await merged.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

/** Nome de arquivo a partir do caminho no Storage (remove o prefixo de timestamp). */
export function fileNameFromPath(path: string | null | undefined, fallback: string): string {
  if (!path) return fallback;
  const base = path.split("/").pop() ?? fallback;
  return base.replace(/^\d+_/, "") || fallback;
}
