#!/usr/bin/env node
// Minimal secret scanner for tracked files. Fails (exit 1) on likely credentials.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const PATTERNS = [
  ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/],
  ['Google service account', /"type"\s*:\s*"service_account"/],
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI-style key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/],
  ['Generic secret assignment', /\b(?:api[_-]?key|secret|password|token)\b\s*[:=]\s*["'][A-Za-z0-9_\-/+=]{24,}["']/i],
];
const ALLOW = [/^docs\/spec\//, /^scripts\/scan-secrets\.mjs$/, /^public\/fonts\//, /^package-lock\.json$/];

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const findings = [];
for (const f of files) {
  if (ALLOW.some((a) => a.test(f))) continue;
  let st;
  try { st = statSync(f); } catch { continue; }
  if (!st.isFile() || st.size > 2_000_000) continue;
  const text = readFileSync(f, 'utf8');
  if (text.includes('\u0000')) continue;
  for (const [name, re] of PATTERNS) {
    const m = re.exec(text);
    if (m) findings.push(`${f}: ${name} (line ${text.slice(0, m.index).split('\n').length})`);
  }
}
if (findings.length) {
  console.error('Secret scan FAILED:\n' + findings.join('\n'));
  process.exit(1);
}
console.log(`Secret scan PASS: ${files.length} files checked, no findings.`);
