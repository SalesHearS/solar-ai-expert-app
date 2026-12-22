/**
 * Installation price list (labour, mounting materials, steel frame, safety allowance).
 *
 * Each line is kept exactly as the company gave it: whether it is a cost or a selling price, and whether VAT is
 * included, are recorded as stated ("unstated" when the source did not say). Real prices are entered into the
 * tenant's database by the CFO/admin from a private file; they are never part of this public code.
 *
 * A price given as a range by system size stays a range until the CFO sets the size breakpoints (tiers).
 * A per-system amount is only applied to a system of its reference size until the CFO says how it scales.
 */
import { z } from 'zod';

export type InstallGroup = 'flush' | 'frame' | 'safety';
export type InstallBasis = 'cost' | 'sell' | 'unstated';
export type InstallVat = 'incl' | 'excl' | 'unstated';
export type InstallUnit = 'vnd_per_kwp' | 'vnd_per_system';

const num = z.number().finite().nonnegative();

/** Size bands for a range line: the first band whose upToKwp is above the system size applies ("below X kWp");
 *  the last band has no upper size. Set in the source file or by the CFO. */
export interface InstallTier { upToKwp: number | null; vndPerKwp: number }

const tierSchema = z.object({ upToKwp: z.number().positive().nullable(), vndPerKwp: num });

export const installLineSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,40}$/),
  group: z.enum(['flush', 'frame', 'safety']),
  /** For frame lines: which reference level (supplier offer) the line belongs to, e.g. "a", "b". */
  level: z.string().regex(/^[a-z0-9-]{1,20}$/).nullable().default(null),
  level_vi: z.string().max(120).nullable().default(null),
  label_vi: z.string().min(1).max(200),
  label_en: z.string().max(200).nullable().default(null),
  basis: z.enum(['cost', 'sell', 'unstated']),
  vat: z.enum(['incl', 'excl', 'unstated']),
  vat_rate: z.number().min(0).max(0.5).nullable().default(null),
  unit: z.enum(['vnd_per_kwp', 'vnd_per_system']),
  /** Either one amount, or a range (min..max) that depends on system size. */
  amount: num.nullable().default(null),
  min: num.nullable().default(null),
  max: num.nullable().default(null),
  /** System size the source quoted for, when it named one (kWp). */
  ref_kwp: z.number().positive().nullable().default(null),
  note: z.string().max(400).nullable().default(null),
  /** Size bands given with the price (only for a range). */
  tiers: z.array(tierSchema).min(1).max(10).nullable().default(null),
}).refine((l) => (l.amount !== null) !== (l.min !== null && l.max !== null), { message: 'Give either amount or both min and max.' })
  .refine((l) => l.min === null || l.max === null || l.min <= l.max, { message: 'min must not exceed max.' })
  .refine((l) => l.unit !== 'vnd_per_system' || l.ref_kwp !== null, { message: 'A per-system amount needs its reference system size (ref_kwp).' })
  .refine((l) => l.tiers === null || (l.amount === null && validTiers(l.tiers, l) === null), { message: 'Size bands are only for a range, and must be valid.' });

export type InstallLine = z.infer<typeof installLineSchema>;

export const installFileSchema = z.object({
  format: z.literal('sae-install-prices-v1'),
  source: z.string().min(1).max(300),
  lines: z.array(installLineSchema).min(1).max(100),
}).refine((f) => new Set(f.lines.map((l) => l.id)).size === f.lines.length, { message: 'Line ids must be unique.' });

export type InstallFile = z.infer<typeof installFileSchema>;



export interface InstallPriceDoc extends InstallLine {
  tenant_id: string;
  source: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function validTiers(tiers: InstallTier[], line: { min: number | null; max: number | null }): string | null {
  if (!tiers.length) return 'Add at least one size band.';
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i]!;
    if (!(Number.isFinite(t.vndPerKwp) && t.vndPerKwp >= 0)) return 'Each band needs a price of 0 or more.';
    const last = i === tiers.length - 1;
    if (last ? t.upToKwp !== null : !(t.upToKwp !== null && t.upToKwp > 0)) return 'Every band but the last needs an upper size; the last band has none.';
    if (i > 0 && t.upToKwp !== null && tiers[i - 1]!.upToKwp !== null && t.upToKwp <= tiers[i - 1]!.upToKwp!) return 'Band sizes must increase.';
    if (line.min !== null && line.max !== null && (t.vndPerKwp < line.min || t.vndPerKwp > line.max)) return 'Band prices must stay inside the range the source gave.';
  }
  return null;
}

/** What the person chooses on the quote: how the panels are mounted, which frame offer, and the safety option. */
export interface InstallChoice { mount: 'flush' | 'frame'; frameLevel: string | null; safety: boolean }

export interface InstallEstimateRow {
  id: string;
  label: string;
  basis: InstallBasis;
  vat: InstallVat;
  vatRate: number | null;
  /** Amount for this system in VND, as stated (cost or sell, VAT as stated); null when it cannot be worked out yet. */
  amountVnd: number | null;
  /** When the price is still a range: low..high for this system. */
  rangeVnd: [number, number] | null;
  reviewed: boolean;
  /** Why the amount is missing or only indicative: quoted for another size, no scaling rule yet, no size bands yet. */
  note: { code: 'ref_size' | 'no_scale' | 'no_tiers'; refKwp: number | null } | null;
}

/** Frame offers available: one per level, labelled by the level's description. */
export function frameLevels(lines: InstallLine[]): Array<{ level: string; label: string }> {
  const out = new Map<string, string>();
  for (const l of lines) if (l.group === 'frame' && l.level && !out.has(l.level)) out.set(l.level, l.level_vi ?? l.level);
  return [...out].map(([level, label]) => ({ level, label }));
}

const SAME_SIZE = 0.05; // kWp: a system this close to the reference size counts as that size

/** Work out each chosen line for a system of `kwp`. Never invents a breakpoint or a scaling rule. */
export function installEstimate(docs: Array<InstallLine & Partial<Pick<InstallPriceDoc, 'reviewed_by'>>>, choice: InstallChoice, kwp: number): InstallEstimateRow[] {
  if (!(kwp > 0)) return [];
  const chosen = docs.filter((l) => (choice.mount === 'flush' ? l.group === 'flush' : l.group === 'frame' && l.level === choice.frameLevel) || (choice.safety && l.group === 'safety'));
  return chosen.map((l) => {
    const base = { id: l.id, label: l.label_vi, basis: l.basis, vat: l.vat, vatRate: l.vat_rate, reviewed: !!l.reviewed_by };
    const otherSize = l.ref_kwp !== null && Math.abs(kwp - l.ref_kwp) > SAME_SIZE;
    const refNote = otherSize ? { code: 'ref_size' as const, refKwp: l.ref_kwp } : null;
    if (l.unit === 'vnd_per_system') {
      if (otherSize) return { ...base, amountVnd: null, rangeVnd: null, note: { code: 'no_scale' as const, refKwp: l.ref_kwp } };
      return { ...base, amountVnd: l.amount, rangeVnd: null, note: null };
    }
    if (l.amount !== null) return { ...base, amountVnd: Math.round(l.amount * kwp), rangeVnd: null, note: refNote };
    const tier = l.tiers?.length ? l.tiers.find((t) => t.upToKwp === null || kwp < t.upToKwp) ?? null : null;
    if (tier) return { ...base, amountVnd: Math.round(tier.vndPerKwp * kwp), rangeVnd: null, note: refNote };
    return { ...base, amountVnd: null, rangeVnd: [Math.round(l.min! * kwp), Math.round(l.max! * kwp)], note: { code: 'no_tiers' as const, refKwp: null } };
  });
}
