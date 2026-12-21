/**
 * Notifications: one in-app record per recipient plus an outbox entry per external channel.
 *
 * - Every event has a deterministic idempotency key, so re-running a trigger or a scheduler never sends twice
 *   (the outbox/notification document id IS the key and create() fails if it exists).
 * - External channels (Telegram group per project, Zalo group for the whole sales team) go through the
 *   ChannelAdapter interface. This version ships ONLY simulated adapters: they record what would have been
 *   sent and never touch the network. Real adapters need bot tokens/OA credentials (see docs/NOTIFICATIONS.md).
 * - Message text is built from internal fields only and is redacted of phone numbers and e-mail addresses
 *   before it can leave the app.
 */
import { AlreadyExistsError, type DocStore } from '../data/store';
import type { NotificationKind } from './types';

export type Channel = 'in_app' | 'telegram' | 'zalo';

export interface NotifyEvent {
  kind: NotificationKind;
  /** Stable key for this logical event (e.g. `mention:{commentId}`); combined with recipient/channel. */
  eventKey: string;
  recipients: string[];
  title: string;
  body: string;
  lead_id?: string | null;
  task_id?: string | null;
  followup_id?: string | null;
  /** Skip notifying the actor about their own action. */
  actor_uid?: string | null;
}

export interface OutboxMessage {
  id: string;
  tenant_id: string;
  idempotency_key: string;
  channel: Exclude<Channel, 'in_app'>;
  /** Telegram: project chat placeholder id; Zalo: sales group placeholder id. Never a phone number. */
  destination: string;
  kind: NotificationKind;
  text: string;
  lead_id: string | null;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
  provider_message_id: string | null;
  simulated: boolean;
}

/** Tenant notification routing (settings/notification_routes). Disabled by default. */
export interface NotificationRoutes {
  telegram: { enabled: boolean; simulated: boolean; /** lead_id → chat id; '*' = default project chat */ project_chats: Record<string, string>; kinds: NotificationKind[] };
  zalo: { enabled: boolean; simulated: boolean; sales_group_id: string | null; kinds: NotificationKind[] };
}

export const DEFAULT_ROUTES: NotificationRoutes = {
  telegram: { enabled: false, simulated: true, project_chats: {}, kinds: ['quote_issued', 'task_assigned', 'lead_assigned', 'followup_due'] },
  zalo: { enabled: false, simulated: true, sales_group_id: null, kinds: ['quote_issued', 'lead_assigned'] },
};

/** Mask e-mail addresses and phone-like digit runs (7+ digits, spaces/dots/dashes allowed) in free text. */
export function redactText(s: string): string {
  return s
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(\+?\d[\d .-]{5,}\d)/g, (m) => (m.replace(/\D/g, '').length >= 7 ? '[phone]' : m));
}

export const keyToId = (k: string) => k.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 300);

export function messageText(e: Pick<NotifyEvent, 'title' | 'body'>): string {
  const raw = `${e.title}\n${e.body}`.slice(0, 900);
  return redactText(raw);
}

export interface NotifyResult { inApp: number; outbox: number; duplicates: number }

/** Write in-app notifications and outbox entries for one event. Idempotent. */
export async function notify(store: DocStore, tenantId: string, e: NotifyEvent, now: string, routes: NotificationRoutes = DEFAULT_ROUTES): Promise<NotifyResult> {
  const tp = `tenants/${tenantId}`;
  const res: NotifyResult = { inApp: 0, outbox: 0, duplicates: 0 };
  const recipients = [...new Set(e.recipients)].filter((u) => u && u !== e.actor_uid);
  for (const uid of recipients) {
    const key = `${e.kind}:${e.eventKey}:${uid}`;
    const id = keyToId(key);
    try {
      await store.create(`${tp}/notifications/${id}`, { id, tenant_id: tenantId, idempotency_key: key, recipient_uid: uid, created_at: now, channel: 'in_app', kind: e.kind, title: e.title, body: redactText(e.body), lead_id: e.lead_id ?? null, task_id: e.task_id ?? null, followup_id: e.followup_id ?? null, read_at: null });
      res.inApp++;
    } catch (err) {
      if (err instanceof AlreadyExistsError) res.duplicates++;
      else throw err;
    }
  }
  const external: Array<{ channel: 'telegram' | 'zalo'; destination: string | null }> = [];
  if (routes.telegram.enabled && routes.telegram.kinds.includes(e.kind)) external.push({ channel: 'telegram', destination: (e.lead_id && routes.telegram.project_chats[e.lead_id]) || routes.telegram.project_chats['*'] || null });
  if (routes.zalo.enabled && routes.zalo.kinds.includes(e.kind)) external.push({ channel: 'zalo', destination: routes.zalo.sales_group_id });
  for (const x of external) {
    if (!x.destination) continue;
    const key = `${x.channel}:${e.kind}:${e.eventKey}`;
    const id = keyToId(key);
    const msg: OutboxMessage = { id, tenant_id: tenantId, idempotency_key: key, channel: x.channel, destination: x.destination, kind: e.kind, text: messageText(e), lead_id: e.lead_id ?? null, status: 'pending', attempts: 0, last_error: null, created_at: now, sent_at: null, provider_message_id: null, simulated: x.channel === 'telegram' ? routes.telegram.simulated : routes.zalo.simulated };
    try {
      await store.create(`${tp}/outbox/${id}`, msg);
      res.outbox++;
    } catch (err) {
      if (err instanceof AlreadyExistsError) res.duplicates++;
      else throw err;
    }
  }
  return res;
}

export interface SendResult { ok: boolean; providerMessageId?: string; error?: string; retryable?: boolean }
export interface ChannelAdapter { channel: 'telegram' | 'zalo'; simulated: boolean; send(m: OutboxMessage): Promise<SendResult> }

/**
 * Simulated adapter: records each send in memory and returns a fake provider id. It has no network code at all.
 * `failNext` lets tests inject transient failures to exercise retries.
 */
export class SimulatedAdapter implements ChannelAdapter {
  readonly simulated = true;
  readonly sent: Array<{ destination: string; text: string; key: string }> = [];
  failNext = 0;
  constructor(public readonly channel: 'telegram' | 'zalo') {}
  async send(m: OutboxMessage): Promise<SendResult> {
    if (this.failNext > 0) { this.failNext--; return { ok: false, error: 'simulated transient failure', retryable: true }; }
    // Provider-side idempotency: the same key is accepted once.
    if (this.sent.some((s) => s.key === m.idempotency_key)) return { ok: true, providerMessageId: `sim-dup-${m.id}` };
    this.sent.push({ destination: m.destination, text: m.text, key: m.idempotency_key });
    return { ok: true, providerMessageId: `sim-${this.channel}-${this.sent.length}` };
  }
}

export interface DispatchResult { sent: number; failed: number; retried: number; skipped: number }

/** Deliver pending outbox messages. A message is sent at most once; failures retry up to maxAttempts. */
export async function dispatchOutbox(store: DocStore, tenantId: string, adapters: readonly ChannelAdapter[], now: string, maxAttempts = 3): Promise<DispatchResult> {
  const tp = `tenants/${tenantId}`;
  const res: DispatchResult = { sent: 0, failed: 0, retried: 0, skipped: 0 };
  const pending = (await store.list<OutboxMessage>(`${tp}/outbox`, [{ field: 'status', op: '==', value: 'pending' }])).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  for (const m of pending) {
    const adapter = adapters.find((a) => a.channel === m.channel);
    if (!adapter) { await store.update(`${tp}/outbox/${m.id}`, { status: 'skipped', last_error: `No ${m.channel} adapter configured`, attempts: m.attempts }); res.skipped++; continue; }
    if (m.simulated !== adapter.simulated) { await store.update(`${tp}/outbox/${m.id}`, { status: 'skipped', last_error: 'Simulated message refused by a real adapter (or the reverse)' }); res.skipped++; continue; }
    const r = await adapter.send(m).catch((err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err), retryable: true }) as SendResult);
    const attempts = m.attempts + 1;
    if (r.ok) { await store.update(`${tp}/outbox/${m.id}`, { status: 'sent', attempts, sent_at: now, provider_message_id: r.providerMessageId ?? null, last_error: null }); res.sent++; }
    else if (r.retryable && attempts < maxAttempts) { await store.update(`${tp}/outbox/${m.id}`, { attempts, last_error: r.error ?? 'error' }); res.retried++; }
    else { await store.update(`${tp}/outbox/${m.id}`, { status: 'failed', attempts, last_error: r.error ?? 'error' }); res.failed++; }
  }
  return res;
}

/** Resolve @mentions against active members: @Full Name, @first-name or @email-local-part (accent-insensitive). */
export function parseMentions(text: string, members: ReadonlyArray<{ uid: string; display_name: string; email: string; active: boolean }>): string[] {
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
  const t = fold(text);
  const out = new Set<string>();
  for (const m of members) {
    if (!m.active) continue;
    const handles = [fold(m.display_name), fold(m.display_name.split(/\s+/)[0] ?? ''), fold(m.email.split('@')[0] ?? ''), fold(m.display_name).replace(/\s+/g, '')].filter((h) => h.length >= 2);
    for (const h of handles) {
      const re = new RegExp(`(^|[^\\w@])@${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`);
      if (re.test(t)) { out.add(m.uid); break; }
    }
  }
  return [...out].sort();
}
