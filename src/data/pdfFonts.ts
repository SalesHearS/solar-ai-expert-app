import type { PdfFonts } from '../domain/pdf';

let fonts: Promise<PdfFonts> | null = null;
/** Browser font loader (DejaVu Sans, Unicode/Vietnamese), cached. */
export function loadBrowserFonts(): Promise<PdfFonts> {
  fonts ??= Promise.all(['fonts/DejaVuSans.ttf', 'fonts/DejaVuSans-Bold.ttf'].map(async (u) => new Uint8Array(await (await fetch(import.meta.env.BASE_URL + u)).arrayBuffer()))).then(([regular, bold]) => ({ regular: regular!, bold: bold! }));
  return fonts;
}
