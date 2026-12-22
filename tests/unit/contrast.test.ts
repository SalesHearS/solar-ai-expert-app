import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG 2.2 1.4.3: text colour pairs used by the app keep a contrast ratio of at least 4.5:1.
const css = readFileSync('src/ui/styles.css', 'utf8');
const v = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)![1]!;
const lum = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe('colour contrast (WCAG 2.2 AA)', () => {
  it('text pairs reach 4.5:1', () => {
    const pairs: Array<[string, string, string]> = [
      ['body text', v('ink'), v('bg')], ['muted text on card', v('muted'), '#ffffff'], ['muted text on page', v('muted'), v('bg')],
      ['links', v('green-2'), '#ffffff'], ['primary button', '#ffffff', v('green-2')], ['top bar', '#ffffff', v('brand')],
      ['danger', v('red'), '#ffffff'], ['warning badge', '#664d03', '#fff3cd'], ['ok badge', '#0f5132', '#d1e7dd'], ['error alert', '#842029', '#f8d7da'], ['info alert', '#055160', '#cff4fc'],
    ];
    for (const [name, a, b] of pairs) expect(ratio(a, b), name).toBeGreaterThanOrEqual(4.5);
  });
});
