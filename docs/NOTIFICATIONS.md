# Notifications: in-app now, Telegram and Zalo later

Status: **in-app notifications are live** (DEMO and Firebase). **Telegram and Zalo are designed and simulated only.**
No bot token, OA credential or phone number exists in this repository, and no message is sent to anyone.

## How it works

1. A business event happens: a task is assigned or handed over, someone comments with `@Name`, a lead is
   reassigned, a quote is issued, or a follow-up becomes due.
2. Server logic (`src/domain/server.ts`, run by Firestore triggers in Firebase mode and in-browser in DEMO)
   calls `notify()` in `src/domain/notify.ts`:
   - one **in-app notification** per recipient (`tenants/{t}/notifications/{key}`), shown in the Inbox;
   - one **outbox message** per enabled external channel (`tenants/{t}/outbox/{key}`).
3. Every document id is a deterministic **idempotency key** (`kind:event:recipient` or `channel:kind:event`).
   Re-running a trigger or scheduler can never create a second notification or message.
4. `dispatchOutbox()` delivers pending outbox messages through a `ChannelAdapter`. Each message is sent at most once;
   transient failures retry up to 3 times, then the message is marked `failed`. A message with no matching adapter is
   marked `skipped` (this is what happens in Firebase mode today, because no real adapter is configured).
5. Outbound text is built from internal fields and passed through `redactText()`, which masks phone numbers and
   e-mail addresses. Customer phone numbers never go to a group chat.

Security Rules: clients cannot write notifications or the outbox; only the recipient reads their notification
(and may only set `read_at`); only managers/admins read the outbox (rules tests cover each case).

## Routing (`tenants/{t}/settings/notification_routes`)

```json
{
  "telegram": { "enabled": false, "simulated": true, "project_chats": { "*": "<default chat id>", "<leadId>": "<project chat id>" },
                "kinds": ["quote_issued", "task_assigned", "lead_assigned", "followup_due"] },
  "zalo":     { "enabled": false, "simulated": true, "sales_group_id": "<group id>", "kinds": ["quote_issued", "lead_assigned"] }
}
```

Both channels are **disabled by default**. The DEMO tenant enables them with `simulated: true` and placeholder
destinations (`SIMULATED-telegram-project-chat`, `SIMULATED-zalo-sales-group`) so the Audit page can show what would
be sent. A simulated message is refused by a real adapter and vice versa, so DEMO data can never reach a real chat.

## What you will need to provide later (after the demo)

Telegram (one group per project):
- A bot created with @BotFather and its **bot token** → store it as a Cloud Functions secret (`TELEGRAM_BOT_TOKEN`),
  never in the repository or in Firestore.
- For each project group: add the bot to the group and record the **chat id** in `project_chats`.
- Decide which event kinds go to project groups, and who may change the routing (admin only today).

Zalo (one group for the whole sales team):
- A **Zalo Official Account** and approval to use the OA API for group messages (Zalo's group messaging rules and
  any template approval apply), plus the OA **access/refresh token** and **app id/secret** as secrets.
- The **group id** to post to, and the OA admin who owns the token refresh.
- Note: Zalo API access and message templates may involve fees or review time; nothing is set up or paid for here.

Engineering steps (no cost involved in this repository):
1. Implement `TelegramAdapter` / `ZaloAdapter` against the `ChannelAdapter` interface (send, map provider errors to
   `retryable`, pass the idempotency key as the provider's dedup key where supported).
2. Register them in `CHANNEL_ADAPTERS` in `functions/src/index.ts`, set `simulated: false` in the routes, enable a
   channel, and run the emulator tests plus a staging send to a test group first.
3. Review the redaction rules with the team: decide what customer data, if any, may appear in a group message.
