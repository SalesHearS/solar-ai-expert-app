#!/usr/bin/env node
/**
 * Bootstrap a tenant and its first members (run by an operator with a service account; never from the browser).
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=sa.json node functions/scripts/provision.mjs \
 *     --project <firebase-project-id> --tenant <tenant-id> --name "<Company name>" \
 *     --member <email>:<role> [--member <email>:<role> ...]
 *
 * Each member must have signed in once with Google (so a Firebase Auth user exists). Roles: sales, engineer,
 * cfo, manager, admin. The script is idempotent: re-running updates roles and re-activates members.
 * Use --deactivate <email> to remove access (records are kept; access is revoked).
 *
 * --invite <email>:<role>[:<Display name>] creates an invitation instead (no prior sign-in needed); the person
 * joins by signing in with that Google account. Used by the Spark deploy to invite the owner as the first admin.
 * An invitation is never re-opened once used, and an existing member's role is never changed by --invite.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const many = (k) => args.flatMap((a, i) => (a === `--${k}` ? [args[i + 1]] : []));
const project = opt('project');
const tenant = opt('tenant');
const ROLES = ['sales', 'engineer', 'cfo', 'manager', 'admin'];
if (!project || !tenant || !/^[a-z0-9-]{3,40}$/.test(tenant)) { console.error('Usage: --project <id> --tenant <id> [--name ..] --member email:role'); process.exit(2); }

initializeApp({ credential: applicationDefault(), projectId: project });
const db = getFirestore();
const auth = getAuth();
const now = new Date().toISOString();

await db.doc(`tenants/${tenant}`).set({ id: tenant, name: opt('name') ?? tenant, updated_at: now }, { merge: true });
for (const spec of many('member')) {
  const [email, role] = spec.split(':');
  if (!ROLES.includes(role)) { console.error(`Invalid role for ${email}: ${role}`); process.exit(2); }
  const user = await auth.getUserByEmail(email);
  await db.doc(`userTenants/${user.uid}`).set({ tenant_id: tenant, updated_at: now });
  await db.doc(`tenants/${tenant}/members/${user.uid}`).set({ uid: user.uid, tenant_id: tenant, email, display_name: user.displayName ?? email, role, active: true, updated_at: now, updated_by: 'provision-script' }, { merge: true });
  await db.collection(`tenants/${tenant}/audit_events`).add({ at: now, actor_uid: 'provision-script', action: 'member.provision', entity: 'member', entity_id: user.uid, after: { role, active: true }, before: null, request_id: `provision-${Date.now()}`, reason: null, server_time: FieldValue.serverTimestamp() });
  console.log(`✓ ${email} → ${role}`);
}
for (const spec of many('invite')) {
  const [rawEmail, role, ...name] = spec.split(':');
  const email = (rawEmail ?? '').trim().toLowerCase();
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email) || !ROLES.includes(role)) { console.error('Invalid --invite (email:role)'); process.exit(2); }
  const ref = db.doc(`tenants/${tenant}/invites/${email}`);
  const cur = await ref.get();
  if (cur.exists && cur.data().accepted_uid) { console.log('✓ invitation already used; nothing changed'); continue; }
  const members = await db.collection(`tenants/${tenant}/members`).where('email', '==', email).limit(1).get();
  if (!members.empty) { console.log('✓ already a member; nothing changed'); continue; }
  await ref.set({ email, tenant_id: tenant, role, display_name: name.join(':') || email, invited_by: 'provision-script', invited_at: now, accepted_uid: null, accepted_at: null });
  await db.collection(`tenants/${tenant}/audit_events`).add({ at: now, actor_uid: 'provision-script', action: 'member.invite', entity: 'invite', entity_id: 'owner', after: { role }, before: null, request_id: `provision-${Date.now()}`, reason: null, server_time: FieldValue.serverTimestamp() });
  console.log(`✓ invitation ready (${role})`); // the email itself is not printed: deploy logs of a public repo are public
}
for (const email of many('deactivate')) {
  const user = await auth.getUserByEmail(email);
  await db.doc(`tenants/${tenant}/members/${user.uid}`).update({ active: false, updated_at: now, updated_by: 'provision-script' });
  console.log(`✓ deactivated ${email}`);
}
