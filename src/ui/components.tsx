import { useId, type ReactNode } from 'react';
import { tx } from '../i18n/stored';
import { tMaybe } from '../i18n';
import type { EngineIssue } from '../engine/issues';

export function Field(props: { label: string; error?: string | undefined; hint?: string | undefined; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span>{props.label}</span>
      {props.children(id)}
      {props.hint && <span className="hint">{props.hint}</span>}
      {props.error && <span className="err" role="alert">{tMaybe(props.error)}</span>}
    </label>
  );
}

export function TextInput(p: { label: string; value: string; onChange: (v: string) => void; error?: string | undefined; hint?: string; type?: string; required?: boolean; inputMode?: 'numeric' | 'decimal' | 'tel' | 'email' | 'text'; name?: string; min?: string; max?: string; step?: string }) {
  return (
    <Field label={p.label + (p.required ? ' *' : '')} error={p.error} hint={p.hint}>
      {(id) => <input id={id} name={p.name} type={p.type ?? 'text'} value={p.value} inputMode={p.inputMode} required={p.required} min={p.min} max={p.max} step={p.step} aria-invalid={!!p.error} onChange={(e) => p.onChange(e.target.value)} />}
    </Field>
  );
}

export function NumberInput(p: { label: string; value: number | null; onChange: (v: number | null) => void; error?: string | undefined; hint?: string; min?: number; max?: number; step?: number; required?: boolean; name?: string }) {
  return (
    <Field label={p.label + (p.required ? ' *' : '')} error={p.error} hint={p.hint}>
      {(id) => (
        <input id={id} name={p.name} type="number" inputMode="decimal" value={p.value === null || Number.isNaN(p.value) ? '' : String(p.value)} min={p.min} max={p.max} step={p.step ?? 'any'} aria-invalid={!!p.error}
          onChange={(e) => p.onChange(e.target.value === '' ? null : Number(e.target.value))} />
      )}
    </Field>
  );
}

export function Select<T extends string>(p: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; name?: string }) {
  return (
    <Field label={p.label}>
      {(id) => (
        <select id={id} name={p.name} value={p.value} onChange={(e) => p.onChange(e.target.value as T)}>
          {p.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

export function Issues({ issues }: { issues: readonly EngineIssue[] }) {
  if (!issues.length) return null;
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity !== 'error');
  return (
    <>
      {errors.length > 0 && <div className="alert error" role="alert"><ul>{errors.map((i, k) => <li key={k}>{tx(i.message)}</li>)}</ul></div>}
      {warnings.length > 0 && <div className="alert warn"><ul>{warnings.map((i, k) => <li key={k}>{tx(i.message)}</li>)}</ul></div>}
    </>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div className="alert error" role="alert">{tx(tMaybe(msg))}</div>;
}

