# SchedulerX — Enterprise Interview Orchestration Engine

![CI](https://github.com/jp1821996/schedulerx-interview-engine/actions/workflows/ci.yml/badge.svg)
[![Live Demo](https://img.shields.io/badge/Live_Demo-schedulerx--demo.vercel.app-2563EB?logo=vercel&logoColor=white)](https://schedulerx-demo.vercel.app)
![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Next.js](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6)
![Prisma](https://img.shields.io/badge/Prisma-6-2D3748)

**🚀 Try the live interactive demo:** **[https://schedulerx-demo.vercel.app](https://schedulerx-demo.vercel.app)** *(no login required — runs on simulated Outlook calendars backed by Supabase PostgreSQL)*.

**SchedulerX** is a full-stack internal interview scheduling and calendar orchestration engine built to replace manual recruiting back-and-forth. It combines **dual-layer availability math**, **3-tier cascading governance**, **2-phase saga booking**, and **Microsoft Graph / Entra ID integration** (with a deterministic offline mock mode so anyone can clone and run it with zero external credentials).

---

## Product Case Study (PM Perspective)

### The Problem
Coordinating multi-round technical interviews is a high-friction bottleneck for recruiters, interviewers, and candidates alike:
- **Email ping-pong:** Finding mutual availability across 2–3 busy engineers and a candidate can take days.
- **Hidden calendar nuance:** "Free" on Outlook does not mean willing to interview — engineers protect deep-work blocks, hold tentative meetings, and burn out when booked back-to-back.
- **Fragile edge cases:** Multi-stage loops break silently when a panelist declines after booking, goes Out of Office, misses a response deadline, or two candidates race for the last open slot.

### Users & Jobs-to-be-Done
| Persona | Core Job | Portal |
| :--- | :--- | :--- |
| **Recruiter / Coordinator** | Launch loops, spot blocked rounds early, swap interviewers, and resolve conflicts without spreadsheets | `/recruiter` |
| **Interviewer (Panelist)** | Offer preferred slots without exposing their entire Outlook calendar, protect daily/weekly limits, and align with co-panelists | `/panelist` |
| **Candidate** | Pick a time in their own timezone and receive instant Teams confirmation — with safe self-serve rescheduling | `/book/[bookingToken]` |
| **Talent Ops / Admin** | Set company-wide defaults once while letting teams and interviewers override where needed | `/settings` |

### Key Product Decisions & Tradeoffs
1. **Selected availability over raw Outlook access (two-layer slot math):** Exposing every free hour maximizes slots but causes pushback and reschedules from interviewers guarding focus time. Asking panelists to pick preferred windows — intersected with live Outlook busy/Out of Office checks — protects interviewer trust, with an explicit recruiter override when deadlines slip.
2. **3-tier cascading rules (Base → Personal → Per-Round):** Rigid global rules fail across departments, while per-interview setup creates fatigue. Layering defaults with the *strictest* fatigue limit and *largest* break across co-panelists handles both scale and exceptions.
3. **One link per round + atomic double-booking protection:** External candidates should never need to create an account. Tokenized links reduce drop-off, while just-in-time calendar re-verification + transactional rollback prevent embarrassing double-bookings (especially across back-to-back sequential rounds).
4. **Role-gated UX + dual-mode architecture:** Panelists never see Recruiter/Settings tabs or other panelists' calendars in live mode, and an offline `Mock Mode` lets stakeholders and engineers evaluate the entire product immediately — while preserving a clean `.env`-only path to live Microsoft 365 / Entra ID SSO, RBAC, and daily webhook renewal.
5. **Dual-schema deployment tradeoff:** Keeping `prisma/schema.prisma` on SQLite preserves zero-config local clones, while `prisma/schema.postgresql.prisma` powers the live Vercel + Supabase showcase.

### Edge Cases Explicitly Designed For
- **Panel zero-overlap & co-panelist alignment:** Green overlap guides help the 2nd panelist match slots already offered by the 1st; recruiters get early warnings when overlap drops to zero.
- **All-day notices vs. Out of Office:** Company-wide 24h banners (e.g., hackathons) can be ignored without accidentally booking over real Out of Office time off.
- **Sequential back-to-back integrity:** If Round 2 of a same-day chain fails to book, Round 1's Teams invite is automatically rolled back so candidates are never left half-scheduled.
- **Reschedule guardrails:** Configurable cutoff windows and self-reschedule caps balance candidate flexibility against last-minute panel disruption.
- **Stale / post-booking conflicts:** Microsoft Graph webhook alerts flip impacted rounds to `Reschedule Needed` when an interviewer modifies or cancels an event directly in Outlook.

### How Success Would Be Measured (Target Metrics)
- **Time-to-schedule** (loop creation → confirmed booking)
- **Panelist response time** (assignment → slots submitted within target deadline)
- **Zero double-booking rate** & **reschedule rate** per interview loop
- **Interviewer adoption / override rate** (how often recruiters must bypass manual slot selection)

---

## Screenshots

| Landing Page | Recruiter Operations Hub |
| :---: | :---: |
| ![SchedulerX Home](docs/screenshots/home.png) | ![Recruiter Operations Hub](docs/screenshots/recruiter.png) |

| Panelist Availability | Candidate Self-Serve Booking |
| :---: | :---: |
| ![Panelist Availability Portal](docs/screenshots/panelist.png) | ![Candidate Booking Portal](docs/screenshots/candidate-booking.png) |

<p align="center">
  <img src="docs/screenshots/settings.png" alt="Scheduling Settings" width="80%" />
</p>

---

## Key Features

### 1. Four Native Interview Topologies
- **1-on-1 Screen (`ONE_ON_ONE`)** — Single interviewer, curated offer windows intersected with Outlook free/busy.
- **Multi-Panelist Overlap (`PANEL`)** — Mathematical intersection of all assigned co-panelists' availability, with green overlap highlights in the panelist portal.
- **Same-Day Sequential (`SAME_DAY_SEQUENTIAL`)** — Contiguous back-to-back rounds respecting maximum gap limits (`maxSequentialGapMinutes`).
- **Gate-Kept Multi-Stage (`GATE_KEPT_MULTI_STAGE`)** — Subsequent stages stay `LOCKED` until the previous stage outcome is recorded as `PASS`.

### 2. Three-Tier Cascading Configuration Engine
Scheduling rules resolve dynamically at runtime (`src/lib/config-resolver.ts`):

```text
Tier 3: Loop / Stage Overrides       (duration, buffer, sequential gap, Outlook fallback)
   └─► Tier 2: Panelist Preferences  (custom daily/weekly caps, cooldown buffer, tentative policy)
          └─► Tier 1: Global Config  (org-wide SystemConfig defaults & SLA thresholds)
```

For multi-panelist rounds, the engine applies the **strictest** daily/weekly caps and **largest** buffer requirement across all assigned interviewers to prevent burnout.

### 3. Two-Phase Saga Booking & Race Prevention
Booking orchestration (`src/lib/saga-booking.ts`) prevents double-booking collisions:
1. **JIT Conflict Verification** — Re-checks live Microsoft Graph availability (with buffers) immediately before booking.
2. **Calendar & Teams Event Provisioning** — Creates the Outlook event and Teams meeting URL via the calendar adapter.
3. **Atomic Database Commit** — Writes the confirmed `Booking` inside a Prisma transaction, guarding against concurrent bookings on the same stage.
4. **Automatic Compensation** — If the DB commit fails (or Round 2 of a sequential chain fails), previously created Teams/Outlook events are rolled back automatically.

### 4. Hybrid Panelist Onboarding & Pool Governance
- **Corporate Directory Search** — Debounced lookup with `AbortController` cancellation, OData single-quote sanitization, and `mail`/`userPrincipalName` fallback (backed by a 10-profile mock directory in offline mode).
- **Manual Fallback & Auto-Selection** — Inline "+ Add New Panelist" inside loop creation adds and auto-selects panelists without losing in-progress form state.
- **Timezone-Safe Working Templates** — Local working hours convert safely to UTC with midnight-crossover protection.
- **Roster Drawer & Cascade Protection** — Blocks accidental deletion of panelists assigned to active interview stages.

### 5. Pre-Flight Feasibility & Collision Recovery
- Flags **zero-overlap** panel warnings, **timeline collisions**, and **overdue response deadlines** before candidate links are shared.
- Supports **panelist swaps**, **full Outlook free/busy overrides**, **timeline shifts**, and **post-booking Graph webhook handling** (`src/app/api/webhooks/microsoft-graph/route.ts`).

### 6. Dual-Mode Notifications & Automated Deadline Follow-Ups
- **In-App Bell Inbox** (`src/components/notification-bell.tsx`) — Live unread count, deep links directly to the relevant panelist round, and mark-read tracking backed by the `Notification` table.
- **Instant Triggers & Manual `Remind`** — Notifies interviewers automatically on loop creation, stage unlock (`PASS`), and interviewer swaps, plus a cooldown-protected **`Remind`** button on pending unlocked chips in `/recruiter`.
- **Optional Live Email Delivery** (`src/lib/notifications.ts`) — Sends HTML-escaped emails via Microsoft Graph `Mail.Send` when live mode and `GRAPH_SENDER_EMAIL` are configured (gracefully falling back to in-app).
- **Daily Overdue Check Cron** (`/api/cron/sla-check`, scheduled in `vercel.json`) — Sends one-time overdue nudges/escalations (`overdueHandledAt`) and automatically enables full Outlook free time when `autoFallbackToOutlookOnSlaExpiry` is turned on.

---

## Architecture

```mermaid
flowchart TD
    subgraph UI["Next.js 16 App Router UI"]
        R["Recruiter Hub\n/recruiter"]
        P["Panelist Portal\n/panelist"]
        C["Candidate Booking\n/book/[bookingToken]"]
        S["Admin Settings\n/settings"]
    end

    subgraph Engine["Scheduling & Orchestration Layer (src/lib/)"]
        CR["config-resolver.ts\n3-Tier Cascading Config"]
        SE["scheduler.ts\nSlot Math & Feasibility"]
        SB["saga-booking.ts\n2-Phase Saga + Rollback"]
        MG["microsoft-graph.ts\nLive / Deterministic Mock"]
    end

    subgraph Storage["Data & Integrations"]
        DB[("Prisma ORM\nSQLite (local) / PostgreSQL (prod)")]
        MS["Microsoft Graph API\nOutlook + Teams + Entra ID"]
    end

    R --> CR & SE
    P --> SE & MG
    C --> SB & SE
    S --> CR

    CR --> DB
    SE --> DB & MG
    SB --> DB & MG
    MG --> MS
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5 |
| **Styling** | Tailwind CSS v4, Lucide React, Dark / Light theme toggle |
| **Database** | Prisma ORM 6 with SQLite locally (PostgreSQL-compatible schema) |
| **Calendar & Directory** | `@microsoft/microsoft-graph-client`, `@azure/identity` (Live or Mock mode) |
| **Tooling** | ESLint 9, TypeScript strict mode, TSX script runner, GitHub Actions CI |

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** 20+ (tested on Node 22 / 24)
- **npm** 10+

### Setup

```bash
# 1. Clone the repository
git clone https://github.com/jp1821996/schedulerx-interview-engine.git
cd schedulerx-interview-engine

# 2. Install dependencies
npm install

# 3. Copy environment template (defaults to SQLite + Mock Graph Mode)
cp .env.example .env

# 4. Generate Prisma client, push schema, and seed sample loops
npm run setup

# 5. Start the development server
npm run dev
```

Open **http://localhost:3000**.

---

## Demo Portals & Seeded Candidate Links

| Portal | Route | Purpose |
| :--- | :--- | :--- |
| **Landing Page** | `/` | Overview & quick links to all portals |
| **Recruiter Operations Hub** | `/recruiter` | Loop creation, feasibility scans, hot-swaps, panelist pool & onboarding |
| **Panelist Availability** | `/panelist` | Outlook block overlay, co-panelist overlap guide, 1-click weekly template |
| **Scheduling Settings** | `/settings` | Company-wide scheduling defaults & policy toggles |
| **1-on-1 Architecture Screen** | `/book/token-david-arch-1on1` | Single panelist (Alex Chen) |
| **Multi-Panelist Overlap** | `/book/token-amina-panel-round` | Mutual overlap across Elena Rostova & Marcus Vance |
| **Same-Day Sequential** | `/book/token-lucas-round1-seq` | Back-to-back contiguous rounds |
| **Gate-Kept Multi-Stage** | `/book/token-sophia-stage2-people` | Stage 2 unlocked after prior stage clearance |

> Tip: Candidate booking pages include a **Reset Stage** control to clear test bookings and re-test slot selection. Run `npm run db:seed` at any time to restore the full sample dataset.

---

## Scripts & Verification

```bash
npm run dev          # Start Next.js dev server
npm run build        # Production build
npm run start        # Start production server
npm run typecheck    # Run TypeScript compiler check (tsc --noEmit)
npm run lint         # Run ESLint across the repository
npm run setup        # prisma generate && prisma db push && prisma db seed
npm run db:seed      # Reset and re-seed sample interview data
```

Additional verification scripts in `scripts/`:

```bash
npx tsx scripts/verify-milestone-2.ts          # Core engine, saga rollback & outcome gating
npx tsx scripts/verify-panelist-onboarding.ts  # Directory search, onboarding & deletion guards (requires dev server)
npx tsx scripts/verify-http-routes.ts          # HTTP 200 smoke test across all routes (requires dev server)
```

---

## Environment Variables

See [`.env.example`](.env.example) for the complete template:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | `file:./dev.db` | Prisma database connection string |
| `GRAPH_MOCK_MODE` | `true` | Uses deterministic mock Outlook/Teams/Entra data when `true` |
| `AUTH_ENABLED` | `false` | Enables Entra ID SSO + RBAC (always forced on in live production) |
| `AUTH_SECRET` | `""` | Signing secret (≥ 32 chars) for session and OIDC PKCE cookies |
| `AZURE_TENANT_ID` | `""` | Azure Entra ID tenant ID (live Graph mode / SSO) |
| `AZURE_CLIENT_ID` | `""` | Azure Entra ID app client ID (live Graph mode / SSO) |
| `AZURE_CLIENT_SECRET` | `""` | Azure Entra ID app client secret (live Graph mode / SSO) |
| `GRAPH_WEBHOOK_SECRET` | `change-me-in-production` | Timing-safe `clientState` secret for Graph webhooks (≥ 16 chars live) |
| `GRAPH_SENDER_EMAIL` | `""` | Optional sender mailbox for real Graph `Mail.Send` emails in live mode |
| `CRON_SECRET` | `""` | Bearer secret protecting `/api/cron/graph-subscriptions` and `/api/cron/sla-check` |
| `ALLOW_DEMO_RESET` | `false` | Explicitly re-enables `/api/candidate/reset` if desired outside mock mode |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Base URL (`https://...` in live mode for OAuth & webhooks) |

---

## Connecting to Live Microsoft 365 / Entra ID (Going Live)

SchedulerX uses the same **dual-mode pattern** for both Microsoft Graph and authentication: local clones run with zero external accounts, and porting to a live corporate tenant requires only `.env` configuration, one cron trigger, and swapping SQLite for PostgreSQL — **no app code rewrites**.

### 1. Register an App in Azure Entra ID
1. Open **Azure Portal → Microsoft Entra ID → App registrations → New registration**.
2. Choose **Single tenant** and register a **Web** redirect URI:
   ```text
   https://scheduler.yourcompany.com/api/auth/callback
   ```
3. Copy the **Directory (tenant) ID** (`AZURE_TENANT_ID`) and **Application (client) ID** (`AZURE_CLIENT_ID`).
4. Under **Certificates & secrets**, create a client secret (`AZURE_CLIENT_SECRET`).
5. Under **API permissions → Microsoft Graph → Application permissions**, add and grant **Admin consent** for:
   - `Calendars.ReadWrite` *(required — Outlook free/busy, creating/cancelling Teams events)*
   - `User.Read.All` *(optional — enables directory search in "+ Add Panelist"; falls back to manual entry if omitted)*
6. *(Recommended)* Scope `Calendars.ReadWrite` with **RBAC for Applications in Exchange Online** so the app can access only recruiting/interviewer mailboxes instead of the entire tenant.

### 2. Switch `.env` to Live Mode & Enable SSO
Generate strong secrets and update `.env`:

```env
GRAPH_MOCK_MODE="false"
AUTH_ENABLED="true"
AUTH_SECRET="<32+ random chars>"
GRAPH_WEBHOOK_SECRET="<16+ random chars>"
CRON_SECRET="<24+ random chars>"

AZURE_TENANT_ID="<your-tenant-id>"
AZURE_CLIENT_ID="<your-client-id>"
AZURE_CLIENT_SECRET="<your-client-secret>"
NEXT_PUBLIC_APP_URL="https://scheduler.yourcompany.com"
```

- Built-in **Entra ID OIDC (Authorization Code + PKCE)** with JWKS ID-token verification (`src/lib/auth.ts`) activates automatically and fails closed in production (`NODE_ENV=production` + `GRAPH_MOCK_MODE="false"`).
- External candidate booking endpoints (`/api/candidate/slots`, `/book`, `/reschedule`) stay public-by-token.
- Panelists can only **view and modify** their own availability (and recruiter/settings tabs are hidden and redirected to `/panelist`); internal management endpoints require `RECRUITER` or `ADMIN`.
- `/api/candidate/reset` automatically returns `403 Forbidden` in live mode.
- The top navigation badge automatically switches from **Mock Mode** to **Outlook Connected**.

### 3. Migrate SQLite → PostgreSQL (3 Steps)
The repo defaults to SQLite for zero-config local clones, and [`prisma/schema.prisma`](prisma/schema.prisma) is already PostgreSQL-compatible. For serverless (e.g., Vercel) or multi-user production hosting:
1. Change `provider = "sqlite"` to `provider = "postgresql"` in `prisma/schema.prisma`.
2. Point `DATABASE_URL` in `.env` (or your host's environment settings) to your managed Postgres instance (e.g., Neon, Supabase, RDS).
3. Run:
   ```bash
   npx prisma generate && npx prisma db push
   # (or initialize versioned migrations: npx prisma migrate dev --name init && npx prisma migrate deploy)
   ```

### 4. Schedule Daily Graph Webhook Subscription Renewal
Microsoft Graph calendar subscriptions expire roughly every 3 days. This repo includes a stateless renewal manager ([`src/lib/graph-subscriptions.ts`](src/lib/graph-subscriptions.ts) — no extra DB table required) and a bearer-protected endpoint at `POST /api/cron/graph-subscriptions`.

Point any daily scheduler at it:

```bash
# Example daily cron / GitHub Actions step
curl -X POST https://scheduler.yourcompany.com/api/cron/graph-subscriptions \
  -H "Authorization: Bearer $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"ensureUserEmails":["recruiter@yourcompany.com"]}'
```

*(On Vercel, `vercel.json` already runs `/api/cron/sla-check` daily once `CRON_SECRET` is configured; add a daily entry for `/api/cron/graph-subscriptions` as well when enabling live Outlook webhooks.)* Incoming notifications to `/api/webhooks/microsoft-graph` validate `clientState` against `GRAPH_WEBHOOK_SECRET` using constant-time comparison (`crypto.timingSafeEqual`).

---

## Project Structure

```text
├── .github/workflows/ci.yml      # GitHub Actions: typecheck, lint, build
├── vercel.json                   # Daily Vercel cron for /api/cron/sla-check
├── prisma/
│   ├── schema.prisma             # 8 relational models (SQLite local default)
│   ├── schema.postgresql.prisma  # Same 8 models for Vercel + Supabase PostgreSQL
│   └── seed.ts                   # Deterministic sample dataset across all 4 loop formats
├── scripts/
│   ├── verify-milestone-2.ts     # Core engine & saga verification suite
│   ├── verify-panelist-onboarding.ts
│   └── verify-http-routes.ts
└── src/
    ├── app/
    │   ├── api/                  # 19 REST route handlers (incl. auth, notifications & crons)
    │   ├── book/[bookingToken]/  # Candidate self-serve booking portal
    │   ├── panelist/             # Panelist availability portal
    │   ├── recruiter/            # Recruiter operations hub
    │   └── settings/             # Scheduling settings (company defaults)
    ├── components/               # Reusable UI primitives, Bell inbox, modal & roster drawer
    └── lib/                      # Config resolver, scheduler, saga engine, notifications, Graph adapter
```

---

## Production Notes

- **Database:** Defaults to SQLite (`file:./dev.db`) for zero-config local exploration; follow the 3-step PostgreSQL instructions above for serverless or multi-user deployments.
- **Prisma 7 Config Migration:** Move the seed configuration from `package.json#prisma` to `prisma.config.ts` prior to upgrading to Prisma 7.
- **User Provisioning for SSO:** In live mode, Entra ID sign-in uses default-deny against the Prisma `User` table — seed or insert your initial `ADMIN` / `RECRUITER` user row before signing in.

---

## License

Released under the [MIT License](LICENSE).
