import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { demoWorld, fixedClock, surveyFor } from './helpers';
import { renderQuotePdf } from '../../src/domain/pdf';
import { PDF_STRINGS } from '../../src/domain/pdfCustomer';

const fonts = { regular: new Uint8Array(readFileSync('public/fonts/DejaVuSans.ttf')), bold: new Uint8Array(readFileSync('public/fonts/DejaVuSans-Bold.ttf')) };

describe('customer PDF (decision summary, bilingual)', () => {
  it('renders in Vietnamese by default and in English on request: summary page, one page per option, notes page', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    const s = w.as('demo-sales-1', 'sales');
    const lead = await s.createLead({ customer_name: 'Lý Thị Ngọc', phone: '0919 000 401' }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
    await s.saveSurvey(surveyFor(lead.id, 'demo-sales-1', w.clock.now()));
    const q = await s.issueQuote(lead.id, 30);
    const designs = q.snapshot.options.filter((o) => o.design).length;
    const vi = await PDFDocument.load(await renderQuotePdf(q, fonts, 'customer'));
    expect(vi.getTitle()).toBe(`${PDF_STRINGS.vi.title} ${q.snapshot.report_id}`);
    expect(vi.getPageCount()).toBe(1 + designs + 1);
    const en = await PDFDocument.load(await renderQuotePdf(q, fonts, 'customer', 'en'));
    expect(en.getTitle()).toContain('PRELIMINARY SOLAR PV QUOTATION');
    expect(en.getSubject()).toBe(`SHA-256 ${q.content_hash}`);
  }, 30_000);

  it('never reads internal economics: no cost, margin, unit prices or internal codes in the customer edition', () => {
    const src = readFileSync('src/domain/pdfCustomer.ts', 'utf8');
    for (const banned of ['.internal', 'unitSellVnd', 'costVnd', 'marginVnd', '.sku', 'sensitivity', '.bom']) expect(src).not.toContain(banned);
  });

  it('Vietnamese and English customer strings cover the same fields', () => {
    expect(Object.keys(PDF_STRINGS.vi).sort()).toEqual(Object.keys(PDF_STRINGS.en).sort());
    expect(PDF_STRINGS.vi.next('20/01/2027')).toHaveLength(3);
  });
});
