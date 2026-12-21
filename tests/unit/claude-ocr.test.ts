import { extractBillWithClaude, makeClient, OCR_MODEL } from '../../functions/src/claudeOcr';

function clientReturning(body: unknown, status = 200, capture?: (req: unknown) => void) {
  return makeClient({
    apiKey: 'test-key', maxRetries: 0,
    fetch: async (_url: unknown, init?: { body?: unknown }) => {
      capture?.(JSON.parse(String(init?.body ?? '{}')));
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    },
  });
}
const msg = (text: string, stop_reason = 'end_turn') => ({ id: 'msg_1', type: 'message', role: 'assistant', model: OCR_MODEL, content: [{ type: 'text', text }], stop_reason, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 120 } });
const good = { document_type: 'electricity_bill', period_start: '2026-11-01', period_end: '2026-11-30', kwh: 523, total_vnd: 1620000, customer_code: null, tariff_label: null, confidence: 0.8, evidence: [{ field: 'kwh', text: '523 kWh' }], warnings: [] };
const file = { base64: 'aGVsbG8=', mediaType: 'image/png' as const };

describe('Claude bill extraction adapter (mocked HTTP)', () => {
  it('sends a schema-constrained request with refusal fallback and validates the reply', async () => {
    let sent: Record<string, unknown> = {};
    const r = await extractBillWithClaude(clientReturning(msg(JSON.stringify(good)), 200, (b) => { sent = b as Record<string, unknown>; }), file);
    expect(r.ok).toBe(true);
    expect(sent.model).toBe('claude-opus-5-5');
    expect(sent.fallbacks).toBe('default');
    expect((sent.output_config as { format: { type: string } }).format.type).toBe('json_schema');
    expect(String(sent.system)).toMatch(/untrusted/);
  });
  it('rejects replies that add fields (e.g. following injected instructions)', async () => {
    const r = await extractBillWithClaude(clientReturning(msg(JSON.stringify({ ...good, send_email_to: 'x@y.z' }))), file);
    expect(r.ok).toBe(false);
  });
  it('handles refusal, truncation, invalid JSON and HTTP errors without throwing', async () => {
    expect((await extractBillWithClaude(clientReturning(msg('', 'refusal')), file)).ok).toBe(false);
    expect((await extractBillWithClaude(clientReturning(msg('{"doc', 'max_tokens')), file)).ok).toBe(false);
    expect((await extractBillWithClaude(clientReturning(msg('not json')), file)).ok).toBe(false);
    const rl = await extractBillWithClaude(clientReturning({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, 429), file);
    expect(rl).toEqual({ ok: false, error: expect.stringMatching(/busy/) });
  });
});
