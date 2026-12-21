import type { PdfEdition } from '../domain/pdf';
import type { QuoteVersion } from '../domain/quote';

let fonts: Promise<{ regular: Uint8Array; bold: Uint8Array }> | null = null;
function loadFonts() {
  fonts ??= Promise.all(['fonts/DejaVuSans.ttf', 'fonts/DejaVuSans-Bold.ttf'].map(async (u) => new Uint8Array(await (await fetch(import.meta.env.BASE_URL + u)).arrayBuffer()))).then(([regular, bold]) => ({ regular: regular!, bold: bold! }));
  return fonts;
}

export async function downloadQuotePdf(q: QuoteVersion, edition: PdfEdition): Promise<void> {
  const { renderQuotePdf } = await import('../domain/pdf');
  const bytes = await renderQuotePdf(q, await loadFonts(), edition);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${q.snapshot.report_id}${edition === 'internal' ? '-INTERNAL' : ''}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
