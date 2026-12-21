/** Lead creation validation and status transitions. */
import { z } from 'zod';
import { isPlausibleVnPhone, normalizeAddress, normalizeEmail, normalizePhoneVN } from './dedup';
import type { Lead, LeadStatus, Role } from './types';

export const leadInputSchema = z.object({
  customer_name: z.string().trim().min(2, 'leads.errors.nameRequired').max(200),
  phone: z.string().trim().max(40).default(''),
  email: z.union([z.literal(''), z.string().trim().email('leads.errors.emailInvalid')]).default(''),
  address: z.string().trim().max(500).default(''),
  contact_person: z.string().trim().max(200).default(''),
  lead_source: z.string().trim().max(100).default(''),
  notes: z.string().max(5000).default(''),
}).superRefine((v, ctx) => {
  if (!v.phone && !v.email) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'leads.errors.contactRequired' });
  if (v.phone && !isPlausibleVnPhone(normalizePhoneVN(v.phone))) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'leads.errors.phoneInvalid' });
});
export type LeadInput = z.input<typeof leadInputSchema>;

export function normalizedFields(v: { phone: string; email: string; address: string }) {
  return { phone_normalized: v.phone ? normalizePhoneVN(v.phone) : '', email_normalized: v.email ? normalizeEmail(v.email) : '', address_normalized: normalizeAddress(v.address) };
}

const NEXT: Record<LeadStatus, LeadStatus[]> = {
  new: ['qualified', 'disqualified', 'lost'],
  qualified: ['surveyed', 'disqualified', 'lost'],
  surveyed: ['quoted', 'disqualified', 'lost'],
  quoted: ['negotiating', 'won', 'lost', 'disqualified', 'quoted'],
  negotiating: ['quoted', 'won', 'lost', 'disqualified'],
  won: [],
  lost: [],
  disqualified: [],
};

export class TransitionError extends Error {}

export function canTransition(from: LeadStatus, to: LeadStatus, role: Role): boolean {
  if (NEXT[from].includes(to)) return true;
  // Reopening a closed lead is a manager decision.
  return ['won', 'lost', 'disqualified'].includes(from) && to === 'qualified' && (role === 'manager' || role === 'admin');
}

export function transition(lead: Pick<Lead, 'status'>, to: LeadStatus, role: Role, reason: string | null): Partial<Lead> {
  if (!canTransition(lead.status, to, role)) throw new TransitionError(`Cannot move a lead from ${lead.status} to ${to}.`);
  const r = reason?.trim() ?? '';
  if (to === 'disqualified' && r.length < 3) throw new TransitionError('A disqualification reason is required.');
  if (to === 'lost' && r.length < 3) throw new TransitionError('A reason is required when a lead is lost.');
  return {
    status: to,
    disqualification_reason: to === 'disqualified' ? r : null,
    lost_reason: to === 'lost' ? r : null,
  };
}
