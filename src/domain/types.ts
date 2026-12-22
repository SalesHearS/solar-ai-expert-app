/** CRM domain types (stored in Firestore under tenants/{tenantId}/...). */
export const ROLES = ['sales', 'engineer', 'cfo', 'manager', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const LEAD_STATUSES = ['new', 'qualified', 'surveyed', 'quoted', 'negotiating', 'won', 'lost', 'disqualified'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Common fields on every business record (03_DATA_SECURITY). */
export interface RecordMeta {
  id: string;
  tenant_id: string;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  schema_version: number;
}

export interface Member { uid: string; tenant_id: string; email: string; display_name: string; role: Role; active: boolean }

/** Invitation of a Google account (doc id = lower-case email); claimed once by that account on first sign-in. */
export interface Invite { email: string; tenant_id: string; role: Role; display_name: string; invited_by: string; invited_at: string; accepted_uid: string | null; accepted_at: string | null }

export interface Consent {
  given: boolean;
  /** What the customer agreed to, in the exact wording shown. */
  purpose_text: string;
  method: 'verbal_recorded' | 'written' | 'electronic';
  recorded_at: string;
  recorded_by: string;
  /** Set when the customer withdrew consent / had their data erased. */
  withdrawn_at?: string | null;
}

export interface Lead extends RecordMeta {
  status: LeadStatus;
  customer_name: string;
  phone: string;
  phone_normalized: string;
  email: string;
  email_normalized: string;
  address: string;
  address_normalized: string;
  contact_person: string;
  lead_source: string;
  owner_uid: string;
  assignee_uids: string[];
  notes: string;
  consent: Consent | null;
  disqualification_reason: string | null;
  lost_reason: string | null;
  /** Possible duplicates shown to the user at creation; never auto-merged. */
  duplicate_warnings: Array<{ lead_id: string; score: number; reasons: string[] }>;
  /** Every status the lead has been in, appended on each transition (optional for older records). */
  status_history?: Array<{ status: LeadStatus; at: string; by: string }>;
  /** Set while a dispute case is open: status and ownership are frozen. */
  dispute_id?: string | null;
  /** Personal data removed on the customer's request or at the end of the retention period (privacy law). */
  erased?: { at: string; by: string; reason: string } | null;
}

export type ActivityKind = 'created' | 'status_changed' | 'note' | 'call' | 'visit' | 'meeting' | 'message' | 'file' | 'survey_saved' | 'quote_issued' | 'followup_done' | 'task' | 'assignment';

export interface Activity extends RecordMeta {
  lead_id: string;
  kind: ActivityKind;
  summary: string;
  occurred_at: string;
  /** Activities that restart the routine follow-up clock. */
  eligible_for_followup: boolean;
  /** Members @mentioned in the summary (resolved uids). Optional for older records. */
  mentions?: string[];
}

export type FollowupStatus = 'scheduled' | 'done' | 'cancelled' | 'suppressed';

export interface Followup extends RecordMeta {
  lead_id: string;
  owner_uid: string;
  status: FollowupStatus;
  kind: 'routine' | 'custom';
  offset_days: 3 | 7 | 15 | 30 | null;
  due_local_date: string; // YYYY-MM-DD in Asia/Ho_Chi_Minh
  due_at: string; // UTC instant of due_local_date at the reminder hour
  base_activity_id: string | null;
  snoozed_from: string | null;
  note: string;
}

export type NotificationKind = 'followup_due' | 'mention' | 'task_assigned' | 'task_status' | 'task_comment' | 'lead_assigned' | 'quote_issued' | 'dispute';
export interface NotificationRecord {
  id: string;
  tenant_id: string;
  idempotency_key: string;
  recipient_uid: string;
  created_at: string;
  channel: 'in_app';
  kind?: NotificationKind;
  title?: string;
  body?: string;
  lead_id?: string | null;
  task_id?: string | null;
  followup_id?: string | null;
  read_at?: string | null;
}

/** Comment on a task (also used for hand-offs and status notes). Immutable once written. */
export interface TaskComment {
  id: string;
  tenant_id: string;
  task_id: string;
  author_uid: string;
  kind: 'comment' | 'handoff' | 'status';
  body: string;
  mentions: string[];
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  schema_version: number;
}

export type TaskStatus = 'open' | 'in_progress' | 'submitted' | 'accepted' | 'rejected' | 'cancelled';
export interface Task extends RecordMeta {
  lead_id: string | null;
  title: string;
  creator_uid: string;
  assignee_uid: string;
  due_local_date: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: TaskStatus;
  checklist: Array<{ text: string; done: boolean }>;
  evidence: Array<{ attachment_id: string | null; note: string; added_by: string; added_at: string }>;
  acceptance_note: string | null;
  escalated: boolean;
  /** Set while a dispute case is open: the task is frozen. */
  dispute_id?: string | null;
}

export interface AuditEvent {
  id: string;
  tenant_id: string;
  at: string;
  actor_uid: string;
  action: string;
  entity: string;
  entity_id: string;
  before: unknown;
  after: unknown;
  request_id: string;
  reason: string | null;
}

export interface Attachment extends RecordMeta {
  lead_id: string;
  kind: 'roof_photo' | 'meter_photo' | 'switchboard_photo' | 'bill' | 'evidence' | 'other';
  file_name: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  storage_path: string | null;
  /** Local-only DEMO storage key; never synced. */
  local_key: string | null;
}
