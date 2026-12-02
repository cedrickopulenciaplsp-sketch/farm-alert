# FarmAlert — Groupmate Handover & Documentation Guide

This guide summarizes the latest code updates, Supabase migrations, SMS Gateway configuration, thesis documentation files, and defense talking points for **FarmAlert (City Veterinary Office — San Pablo City)**.

For the complete chronological chat history from this development session (with secrets redacted), see [`docs/CONVERSATION_LOG.md`](./CONVERSATION_LOG.md).

---

## 1. Latest Features & Architecture Updates

1. **Farmer Profile Change Request Workflow (Maker-Checker Governance)**
   - **Farmer Portal (`farm-alert-frontend/src/components/farmer/ProfileChangeRequestModal.jsx` & `FarmerPortal.jsx`):** Registered farmers can submit update requests for permitted fields (`farm_name`, `owner_name`, `contact_number`, livestock head counts, and operational status) with a mandatory reason. GPS coordinates, barangay classification, quarantine locks, and biosecurity compliance remain locked for CVO personnel only.
   - **Admin Approval Gate (`farm-alert-frontend/src/pages/farms/FarmList.jsx` & `src/services/farmChangeRequests.js`):** Pending farmer change requests stack cleanly inside the **Pending Farmer Profile Change Requests** panel on `/farms` (Admin-only). Approving updates `farms` and logs both submission and review actions in `audit_logs`.
   - **Live Admin Notifications (`src/components/layout/Sidebar.jsx` & `src/context/NotificationContext.jsx`):** Shows an Admin-only live counter badge next to **Farms** and real-time notifications in the top navbar bell.

2. **Dual-Provider SMS Gateway (`api/send-sms.js`, `src/services/sms.js`, `src/pages/admin/SmsGateway.jsx`)**
   - Supports both **TextBee (Android PH SIM Gateway)** and **Infobip (Cloud A2P API)**.
   - Credentials are stored securely in Supabase (`sms_gateway_config` with Admin-only RLS) instead of GitHub source code.
   - SMS Emergency Broadcasting on `/map` (`DiseaseMap.jsx` + `SmsBroadcastModal.jsx`) is strictly manual and restricted to the `admin` (City Veterinarian) role.
   - Message templates use the official `[San Pablo City Veterinary Office]` header with zero clickable links and remain within 160 GSM-7 characters per recipient (`1` credit/segment).
   - Diagnostic test dispatch history persists across reloads via `localStorage`.

---

## 2. Supabase Migrations Applied / Required

Ensure these migrations have been executed in Supabase SQL Editor (`farm-alert-backend/supabase/migrations/`):
- `042_farm_profile_change_requests.sql` — Creates `farm_profile_change_requests`, `public.current_farmer_farm_id()`, Admin/Farmer RLS policies, and Realtime publication.
- `043_sms_gateway_config.sql` — Creates `sms_gateway_config` (single-row Admin-only table protected by `public.current_app_role() = 'admin'`).

---

## 3. SMS Setup Notes for Live Demo

- **Active Demo Provider: TextBee (`app.textbee.dev`)**
  - Uses a linked Android phone (`nubia Z2352N`) with a Philippine SIM + unli-text/load promo to deliver real SMS locally across Globe/Smart/DITO without corporate NTC Sender ID blocks.
  - Free-tier cap on TextBee: **50 messages/day**, **300 messages/month**, **1 active device** (Turn **Receive SMS OFF** in the TextBee Android app so incoming messages do not consume quota).
- **Production LGU Provider: Infobip**
  - Philippine telcos (Globe/Smart) drop unregistered international trial senders like `ServiceSMS` unless an official NTC Letter of Authorization (LOA), business/LGU registration, and paid balance are submitted (7–10 working days carrier queue).
  - Once the San Pablo CVO provides official LOA documents in production, simply switch the **SMS Gateway Provider** dropdown in `/settings/sms` to **Infobip** with zero code changes.

---

## 4. Updated Thesis Documentation & Diagrams (`docs/`)

- **Latest Functional Testing Matrix (Word `.doc`):** [`docs/Functional_Testing_Matrix_v3.doc`](./Functional_Testing_Matrix_v3.doc) (paired with `docs/Functional_Testing_Matrix_v3_files/`).
  - Includes updated enlarged Admin/Staff screenshots, the Admin Farm Registry screenshot showing Pending Farmer Profile Change Requests, and the mobile Farmer `Request Profile Update` row.
- **Updated Manuscript Text:** [`docs/Chapter_1_Updated.md`](./Chapter_1_Updated.md)
- **Draw.io System Diagrams (`docs/*.drawio`):**
  - `admin_swimlane_flowchart.drawio`, `staff_swimlane_flowchart.drawio`, `farmer_swimlane_flowchart.drawio`
  - `system_architecture.drawio`, `block_diagram.drawio`, `conceptual_design.drawio`
  - `data_schema_erd.drawio`, `use_case_diagram.drawio`, `gantt_chart.drawio`

---

## 5. Defense Script for the SMS Module

> *"For the SMS notification module, FarmAlert implements a serverless gateway-proxy architecture backed by role-based access control. Gateway credentials are stored in an Admin-only Supabase table protected by Row-Level Security and dispatched server-side through `/api/send-sms`. Our gateway supports dual-provider routing: a local GSM Android SMS Gateway (TextBee) for live capstone testing without a corporate NTC Sender ID permit, and an enterprise Cloud A2P API (Infobip) ready for official San Pablo City Veterinary Office deployment once their alphanumeric Sender ID and LOA are approved."*
