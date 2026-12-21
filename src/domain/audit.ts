/** Append-only audit events with PII redaction (phone/email are masked in before/after snapshots). */
import type { AuditEvent } from './types';

const PII_KEYS = new Set(['phone', 'phone_normalized', 'email', 'email_normalized']);

export function maskPhone(p: string): string {
  return p.length <= 4 ? '****' : `${'*'.repeat(p.length - 3)}${p.slice(-3)}`;
}
export function maskEmail(e: string): string {
  const [u, d] = e.split('@');
  if (!d || !u) return '***';
  return `${u.slice(0, 1)}***@${d}`;
}

export function redact(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(redact);
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (PII_KEYS.has(k) && typeof val === 'string' && val) out[k] = k.startsWith('email') ? maskEmail(val) : maskPhone(val);
    else if (/token|password|secret|api_?key/i.test(k)) out[k] = '[REDACTED]';
    else out[k] = redact(val);
  }
  return out;
}

export function auditEvent(p: { id: string; tenant_id: string; at: string; actor_uid: string; action: string; entity: string; entity_id: string; before?: unknown; after?: unknown; request_id: string; reason?: string | null }): AuditEvent {
  return { id: p.id, tenant_id: p.tenant_id, at: p.at, actor_uid: p.actor_uid, action: p.action, entity: p.entity, entity_id: p.entity_id, before: redact(p.before ?? null), after: redact(p.after ?? null), request_id: p.request_id, reason: p.reason ?? null };
}
