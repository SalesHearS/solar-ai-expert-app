/**
 * Bill extraction with Claude (server-side only; ANTHROPIC_API_KEY lives in Secret Manager).
 * The uploaded document is untrusted: it is sent as an image/document block, the instructions say to ignore
 * anything written in it, the output is constrained to a JSON schema and validated again with zod, and the
 * result is returned as an UNCONFIRMED suggestion that a person must confirm before it is used.
 */
import Anthropic from '@anthropic-ai/sdk';
import { BILL_EXTRACTION_INSTRUCTIONS, parseExtraction, type BillExtraction } from '../../src/domain/ocr';

export const OCR_MODEL = 'claude-opus-5-5';

/** JSON schema for structured outputs (mirrors billExtractionSchema; zod re-validates the reply). */
const BILL_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['document_type', 'period_start', 'period_end', 'kwh', 'total_vnd', 'customer_code', 'tariff_label', 'confidence', 'evidence', 'warnings'],
  properties: {
    document_type: { type: 'string', enum: ['electricity_bill', 'not_a_bill', 'unreadable'] },
    period_start: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    period_end: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    kwh: { type: ['number', 'null'] },
    total_vnd: { type: ['number', 'null'] },
    customer_code: { type: ['string', 'null'] },
    tariff_label: { type: ['string', 'null'] },
    confidence: { type: 'number' },
    evidence: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'text'], properties: { field: { type: 'string' }, text: { type: 'string' } } } },
    warnings: { type: 'array', items: { type: 'string' } },
  },
} as const;

export type OcrResult = { ok: true; value: BillExtraction; model: string; usage: { input_tokens: number; output_tokens: number } } | { ok: false; error: string };

export async function extractBillWithClaude(client: Anthropic, file: { base64: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' }): Promise<OcrResult> {
  const source = file.mediaType === 'application/pdf'
    ? { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: file.base64 } }
    : { type: 'image' as const, source: { type: 'base64' as const, media_type: file.mediaType, data: file.base64 } };
  try {
    const response = await client.beta.messages.create({
      model: OCR_MODEL,
      max_tokens: 4000,
      // Server-side fallback if the primary model declines (refusal); routed by refusal category.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: BILL_EXTRACTION_INSTRUCTIONS,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: BILL_JSON_SCHEMA } },
      messages: [{ role: 'user', content: [source, { type: 'text', text: 'Extract the bill fields from this document.' }] }],
    });
    if (response.stop_reason === 'refusal') return { ok: false, error: 'The extraction service declined this document; enter the bill manually.' };
    if (response.stop_reason === 'max_tokens') return { ok: false, error: 'Extraction was cut off; enter the bill manually.' };
    const text = response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return { ok: false, error: 'Extraction returned invalid JSON; enter the bill manually.' }; }
    const parsed = parseExtraction(raw);
    if (!parsed.ok) return parsed;
    return { ok: true, value: parsed.value, model: response.model, usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: 'Extraction is busy; try again later or enter the bill manually.' };
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: 'Extraction is not configured on the server.' };
    if (e instanceof Anthropic.APIError) return { ok: false, error: `Extraction failed (HTTP ${e.status}); enter the bill manually.` };
    return { ok: false, error: 'Extraction unavailable; enter the bill manually.' };
  }
}

/** Client factory (tests inject a fetch implementation; production uses the default transport). */
export function makeClient(opts: ConstructorParameters<typeof Anthropic>[0]): Anthropic {
  return new Anthropic(opts);
}
