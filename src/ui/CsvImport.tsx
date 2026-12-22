import { useState } from 'react';
import { t } from '../i18n';
import { parseCsv, suggestMapping, type RowError } from '../domain/csv';

/** Two-step CSV import: parse → human-confirmed column mapping → onImport(rows, mapping). */
export function CsvImport(props: { label: string; fields: readonly string[]; onImport: (rows: string[][], mapping: Record<string, number | null>, demo: boolean) => Promise<RowError[]>; showDemoFlag?: boolean }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [errors, setErrors] = useState<RowError[]>([]);
  const [demo, setDemo] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  async function onFile(file: File) {
    const text = await file.text();
    const parsed = parseCsv(text);
    setRows(parsed); setErrors([]); setDone(null);
    setMapping(suggestMapping(parsed[0] ?? [], props.fields));
  }
  const headers = rows?.[0] ?? [];
  return (
    <div>
      <label className="field">{props.label}<input type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} /></label>
      {rows && (
        <details open>
          <summary>{t('data.mapping')} ({rows.length - 1} rows)</summary>
          <p className="muted">{t('data.mappingHelp')}</p>
          <div className="table-wrap" tabIndex={0}><table><tbody>
            {props.fields.map((f) => (
              <tr key={f}><th>{f}</th><td>
                <select aria-label={f} value={mapping[f] ?? ''} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value === '' ? null : Number(e.target.value) })}>
                  <option value="">—</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </select>
              </td><td className="muted">{mapping[f] != null ? rows[1]?.[mapping[f]!] ?? '' : ''}</td></tr>
            ))}
          </tbody></table></div>
          {props.showDemoFlag && <label className="check"><input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} /> {t('data.demoFlag')}</label>}
          <button className="primary" onClick={async () => { const errs = await props.onImport(rows, mapping, demo); setErrors(errs); if (!errs.length) { setDone(`${rows.length - 1} rows imported`); setRows(null); } }}>{t('data.import')}</button>
        </details>
      )}
      {errors.length > 0 && <div className="alert error" role="alert">{t('data.errors', { n: errors.length })}<ul>{errors.slice(0, 30).map((e, i) => <li key={i}>Row {e.row}, {e.field}: {e.message}</li>)}</ul></div>}
      {done && <p className="alert ok" role="status">{done}</p>}
    </div>
  );
}
