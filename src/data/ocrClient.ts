import type { BillExtraction } from '../domain/ocr';

export type OcrCallResult = { ok: true; value: BillExtraction } | { ok: false; error: string };

/** Calls the server extraction function (Firebase mode). Never throws: manual entry stays available. */
export async function extractBillOnServer(file: File, leadId: string): Promise<OcrCallResult> {
  try {
    if (file.size > 5 * 1024 * 1024) return { ok: false, error: 'File too large (max 5 MB).' };
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const [{ httpsCallable }, { getFirebase }] = await Promise.all([import('firebase/functions'), import('./firebase')]);
    const r = await httpsCallable<unknown, OcrCallResult>(getFirebase().fns, 'extractBill')({ base64: btoa(bin), mediaType: file.type, leadId });
    return r.data;
  } catch (e) {
    return { ok: false, error: `Extraction unavailable (${e instanceof Error ? e.message : String(e)}). Enter the bill manually.` };
  }
}
