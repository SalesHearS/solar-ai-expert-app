import type { PdfEdition } from '../domain/pdf';
import type { QuoteVersion } from '../domain/quote';
import { loadBrowserFonts as loadFonts } from '../data/pdfFonts';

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
