# Data model (Firestore)

All business data lives under `tenants/{tenantId}`. Every record carries `id`, `tenant_id`, `created_at/by`,
`updated_at/by`, `schema_version`; status-bearing records carry `status`. Timestamps are ISO-8601 UTC strings;
business dates (`due_local_date`, pricebook validity) are `YYYY-MM-DD` in Asia/Ho_Chi_Minh.

| Path | Written by | Purpose |
|---|---|---|
| `userTenants/{uid}` | provision script | which tenant a Google user belongs to |
| `tenants/{t}` | provision script | tenant profile |
| `tenants/{t}/members/{uid}` | admin (not self) | role: sales / engineer / cfo / manager / admin, `active` |
| `tenants/{t}/leads/{leadId}` | sales/manager | customer, normalised phone/email/address, owner, assignees, consent, status, reasons, duplicate warnings |
| `…/leads/{id}/activities/{id}` | lead users | append-only history; `eligible_for_followup` re-bases routine follow-ups |
| `…/leads/{id}/followups/{id}` | sales/manager | routine (3/7/15/30 d) or custom date, due 09:00 local, snooze history |
| `…/leads/{id}/surveys/{id}` | sales/engineer | site/GPS, roof planes (geometry, tilt, azimuth, obstacles, corridors, measurement source/confidence), bills, interval load (hourly), goals, per-plane yield source, photo fingerprints |
| `…/leads/{id}/attachments/{id}` | lead users | photo/bill metadata + SHA-256 (binary storage needs Cloud Storage) |
| `tenants/{t}/quotes/{leadId}` | **server only** | header: latest version/hash, owner/assignees (for rules) |
| `…/quotes/{leadId}/versions/{n}` | **server only** | immutable `QuoteVersion` = snapshot + SHA-256 `content_hash` |
| `tenants/{t}/approvals/{id}` | server creates; CFO (commercial) / engineer (technical) decide | quote approval workflow |
| `tenants/{t}/tasks/{id}` | members | creator, assignee, due date, priority, checklist, evidence, acceptance, escalation; hand-over changes the assignee and resets to open |
| `tenants/{t}/tasks/{id}/comments/{id}` | participants, managers | comment / hand-over / status note, author, resolved @mentions; immutable |
| `tenants/{t}/catalog/{sku}` | engineer/CFO/admin | equipment spec from datasheet (`approved` flag) |
| `tenants/{t}/pricebooks/{id@version}` | CFO/admin | draft → approved (immutable) → retired |
| `tenants/{t}/tariffs/{id}` | CFO/admin | versioned tariff (flat, tiered or TOU) with source and reviewer |
| `tenants/{t}/settings/finance` | admin | CFO-approved finance assumptions (discount rate, escalation scenario, contingency, approved discount) |
| `tenants/{t}/audit_events/{id}` | **server only** | append-only, redacted before/after, actor, action, request id, reason |
| `tenants/{t}/notifications/{key}` | **server only** | in-app notifications (follow-up due, mention, task assigned/status/comment, lead assigned, quote issued); id = idempotency key; recipient may set `read_at` only |
| `tenants/{t}/outbox/{key}` | **server only**, managers read | Telegram/Zalo messages (simulated in this version): destination, redacted text, status, attempts |
| `tenants/{t}/settings/notification_routes` | admin | channel routing; disabled by default |

Leads also keep an append-only `status_history` (used for funnel KPIs) and activities may carry `mentions`. Quote headers carry `latest_value_vnd` (Balanced-option total of the latest issued version) for pipeline value.
| `tenants/{t}/model_runs/{id}` | **server only** | AI extraction metadata (no document content) |
| `tenants/{t}/rate_limits/{uid_action}` | **server only** | fixed-window counters |
| `pvgis_cache/{key}` | **server only** | non-personal PVGIS results |

## Quote snapshot (`QuoteVersion.snapshot`)
`report_id` (`SAE-YYYYMMDD-XXXXXXXX-Vn`), `version`, `issued_at/by`, `valid_until_local_date`, `approval_status`,
`demo`, customer, site (address, GPS, Maps link), roof planes, billing summary, `engine_version`, pricebook and
tariff id/version, three options (design, energy, BOM, CAPEX, internal cost/margin, finance, sensitivity),
assumptions, engine issues, missing data, source manifest (each input with source, version and
VERIFIED/UNVERIFIED/DEMO/BLOCKED_REAL_DATA state) and the disclaimer. Hash = SHA-256 of canonical JSON
(sorted keys, `sorted-keys-json-v1`).

## CSV templates
Catalog (spec columns + documented extensions for inverters/BESS):
`sku,category,brand,model,manufacturer,datasheet_url,version,effective_from,effective_to,unit,stc_wp,length_mm,width_mm,voc_v,vmp_v,isc_a,imp_a,temp_coeff_voc_pct_c,max_system_voltage_v,notes,temp_coeff_vmp_pct_c,ac_kw,mppt_count,mppt_vmin_v,mppt_vmax_v,max_dc_voltage_v,max_input_current_per_mppt_a,max_strings_per_mppt,max_dc_ac_ratio,efficiency_pct,phase,usable_kwh,min_soc_pct,max_soc_pct,max_charge_kw,max_discharge_kw,charge_eff_pct,discharge_eff_pct,degradation_pct_per_year`
Categories: `module`, `inverter`, `bess`, `mounting` (priced per module), `bos` (priced per kWp), `accessory`.

Pricebook: `pricebook_id,version,sku,currency,unit_cost,unit_sell,vat_rate,labor_cost,shipping_cost,valid_from,valid_to,approved_by,approval_timestamp,source_document`
(imports always start as **draft**; approval happens in the app by the CFO, so `approved_by` in the file is ignored.)

Bills: `customer_id,site_id,period_start,period_end,kwh,total_vnd,tariff_id,source_document,confirmed_by,confirmed_at`

Interval load: `site_id,timestamp_iso,interval_minutes,energy_kwh,quality_flag,source` (contiguous, one interval
size, ISO timestamps with offset; aggregated to hourly; a full year = 8,760 hours enables verified self-use).


## Document sync

- `tenants/{t}/settings/document_storage` — `{ provider: 'gdrive'|'onedrive'|null, simulated, root_folder_name }`, admin write.
- `tenants/{t}/leads/{leadId}/doc_sync/{key}` — one record per filed document (provider, kind, entity_id, name, sha256, size_bytes, path[], status, file_id, web_url, attempts, last_error, synced_at). Server write only. See DOCUMENT_SYNC.md.
