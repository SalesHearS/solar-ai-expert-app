import type { PdfEdition } from '../domain/pdf';
import { getLocale } from '../i18n';
import type { QuoteVersion } from '../domain/quote';
import { loadBrowserFonts as loadFonts } from '../data/pdfFonts';

/** Renders and downloads the PDF; returns an object URL so the page can also offer "open in a new tab" where downloads are blocked (embedded previews). */
export async function downloadQuotePdf(q: QuoteVersion, edition: PdfEdition): Promise<string> {
  const { renderQuotePdf } = await import('../domain/pdf');
  const bytes = await renderQuotePdf(q, await loadFonts(), edition, getLocale());
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${q.snapshot.report_id}${edition === 'internal' ? '-INTERNAL' : ''}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  return url;
}
