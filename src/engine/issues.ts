/** Shared result/issue types for all deterministic engines. */
export type Severity = 'error' | 'warning' | 'info';

export interface EngineIssue {
  code: string;
  severity: Severity;
  message: string;
  field?: string;
}

export const issue = (code: string, severity: Severity, message: string, field?: string): EngineIssue =>
  field === undefined ? { code, severity, message } : { code, severity, message, field };

export const hasErrors = (issues: readonly EngineIssue[]): boolean => issues.some((i) => i.severity === 'error');

/** Verification state for any derived figure shown to a customer. */
export type VerificationState = 'VERIFIED' | 'UNVERIFIED' | 'DEMO' | 'BLOCKED_REAL_DATA';
