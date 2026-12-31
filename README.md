# SchedulerX — Interview Scheduling & Coordination Engine

![CI](https://github.com/jp1821996/schedulerx-interview-engine/actions/workflows/ci.yml/badge.svg)
[![Live Demo](https://img.shields.io/badge/Live_Demo-schedulerx--demo.vercel.app-2563EB?logo=vercel&logoColor=white)](https://schedulerx-demo.vercel.app)
![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Next.js](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6)
![Prisma](https://img.shields.io/badge/Prisma-6-2D3748)

**🚀 Try the live interactive demo:** **[https://schedulerx-demo.vercel.app](https://schedulerx-demo.vercel.app)**

> *No login required — runs on simulated Outlook calendars backed by Supabase PostgreSQL. Feel free to create interview loops, send reminders, switch timezones, book rounds, or reset demo bookings back to open slots.*

---

## Visual Preview

<p align="center">
  <img src="docs/screenshots/recruiter.png" alt="SchedulerX Recruiter Operations Hub" width="100%" />
</p>

| Landing Page | Panelist Availability |
| :---: | :---: |
| ![SchedulerX Home](docs/screenshots/home.png) | ![Panelist Availability Portal](docs/screenshots/panelist.png) |

| Candidate Self-Serve Booking | Scheduling Settings |
| :---: | :---: |
| ![Candidate Booking Portal](docs/screenshots/candidate-booking.png) | ![Scheduling Settings](docs/screenshots/settings.png) |

---

## Try It in 60 Seconds

Start from the **[Live Demo](https://schedulerx-demo.vercel.app)**, or jump straight into any persona or interview format:

1. **Act as a Recruiter →** Open **[Recruiter Hub](https://schedulerx-demo.vercel.app/recruiter)**
   - Click the KPI cards (`Active Loops`, `Action Required`, `Ready for Candidate`, `Confirmed Bookings`) to filter loops.
   - Click **`+ Create Interview Loop`**, assign an interviewer, and watch the **Bell icon** in the top bar light up with an unread alert.
   - Open **`Panelists (4)`** to inspect the interviewer pool or **`Add Panelist`** to search the mock company directory.
2. **Act as an Interviewer →** Open **[Panelist Portal](https://schedulerx-demo.vercel.app/panelist)**
   - Switch between seeded interviewers (`Alex Chen`, `Elena Rostova`, `Marcus Vance`, `Priya Sharma`).
   - Compare **1-on-1** vs. **Panel** rounds (co-panelist overlaps highlight in green) or click **`Apply Weekly Template`**.
3. **Act as a Candidate →** Pick any tokenized booking link below:
   - **[1-on-1 Architecture Screen](https://schedulerx-demo.vercel.app/book/token-david-arch-1on1)** — Single interviewer (David Kim / Alex Chen)
   - **[Panel Interview](https://schedulerx-demo.vercel.app/book/token-amina-panel-round)** — Mutual overlap across Elena Rostova & Marcus Vance
   - **[Back-to-Back Rounds](https://schedulerx-demo.vercel.app/book/token-lucas-round1-seq)** — Same-day sequential rounds booked together
   - **[Multi-Stage (Pass to Unlock)](https://schedulerx-demo.vercel.app/book/token-sophia-stage2-people)** — Round 2 unlocked after Round 1 passed
   - Change the **Display Timezone**, confirm a slot, then click **`Reset to Open Slots (Demo)`** to test again.
4. **Act as an Admin →** Open **[Scheduling Settings](https://schedulerx-demo.vercel.app/settings)**
   - Adjust company-wide durations, breaks, daily/weekly limits, response deadlines, and Outlook filtering rules.

---

## Product Case Study

### The Problem
Coordinating multi-round technical interviews creates slowdowns and frustration across three groups at once:
- **Recruiters** spend hours chasing availability across calendars, spreadsheets, and email threads.
- **Interviewers** push back when automated tools expose their whole "free" calendar — free on Outlook doesn't mean willing to take an interview during deep work or back-to-back meetings.
- **Candidates** experience dropped momentum, timezone confusion, or embarrassing reschedules when rounds conflict or panelists go Out of Office.

### Users & Jobs-to-be-Done
| Persona | Core Job | Workspace |
| :--- | :--- | :--- |
| **Recruiter / Coordinator** | Launch loops, spot blocked rounds early, nudge pending interviewers, swap panelists, and resolve conflicts | `/recruiter` |
| **Interviewer (Panelist)** | Pick preferred open times without exposing their full Outlook calendar, protect daily/weekly limits, and align with co-panelists | `/panelist` |
| **Candidate** | Book a round in their local timezone with instant Teams confirmation and safe self-serve rescheduling | `/book/[bookingToken]` |
| **Talent Ops / Admin** | Set company defaults once while letting individuals and specific rounds override when needed | `/settings` |

### Key Product Decisions & Tradeoffs
1. **Hand-picked availability over raw calendar exposure:** Letting candidates book any empty Outlook hour maximizes slots, but erodes interviewer trust. SchedulerX asks interviewers to select preferred slots — intersected with live Outlook busy / Out of Office checks — while giving recruiters an explicit override when a deadline slips.
2. **3-layer cascading rules (Company Default → Personal → Per-Round):** Rigid global policies break across departments, while per-interview setup creates fatigue. Cascading defaults apply the *strictest* daily/weekly limit and *largest* break across co-panelists automatically.
3. **Zero-login candidate links with double-booking protection:** External candidates shouldn't create an account just to pick a time. One-click tokenized links reduce drop-off, while just-in-time calendar re-verification and transactional rollback prevent double-bookings across concurrent requests and back-to-back chains.
4. **Role-gated UX + dual-mode architecture:** In live mode, signed-in panelists cannot see Recruiter/Settings tabs or other interviewers' availability, and direct visits to `/recruiter` redirect straight to `/panelist`. In demo mode, reviewers explore everything immediately with zero external accounts.
5. **Dual-schema deployment tradeoff:** Keeping `prisma/schema.prisma` on SQLite preserves zero-config local clones, while `prisma/schema.postgresql.prisma` powers the live Vercel + Supabase PostgreSQL deployment.

### Edge Cases Explicitly Designed For
- **Panel zero-overlap & alignment:** Green overlap guides help the second interviewer match slots already offered by the first; recruiters get early warnings when mutual overlap drops to zero.
- **All-day notices vs. Out of Office:** Optional filtering ignores 24h company banners (e.g., hackathons) without ever booking over real Out of Office time off.
- **Back-to-back integrity:** If Round 2 of a same-day sequential chain fails to book, Round 1's Teams invite is automatically cancelled so candidates are never left half-scheduled.
- **Reschedule guardrails:** Configurable deadline cutoffs and self-reschedule limits balance candidate flexibility against last-minute panel disruption.
- **Overdue availability & post-booking changes:** In-app Bell alerts, cooldown-protected **`Remind`** buttons, a daily deadline-check job (`/api/cron/sla-check`) with optional auto-Outlook fallback, and Graph webhook handling flip impacted rounds to `Reschedule Needed` when Outlook events change externally.
- **Plain-language UX:** Replaced internal jargon (`SLA`, `Tier 1–3`, `Pre-Flight`, `OOF`, `Slot Curation`) with human-readable labels across every screen, aligned light/dark mode contrast, and kept forms focused and compact.

### How Success Would Be Measured (Target Metrics)
- **Time-to-schedule:** Loop creation → confirmed booking
- **Interviewer response time:** Assignment → availability submitted within target deadline
- **Reliability:** Double-booking rate (target: 0%) and post-booking reschedule rate
- **Override rate:** How often recruiters need to bypass manual slot selection and open full Outlook calendars

### Scope: v1 Shipped vs. v2 Roadmap
| Shipped in v1 (Live Today) | Intentionally Deferred to v2 (Why) |
| :--- | :--- |
| 4 interview formats (`1-on-1`, `Panel`, `Back-to-Back`, `Multi-Stage`) | **ATS integrations** (Greenhouse / Lever / Ashby) — validate core scheduling workflows before building vendor-specific syncs |
| In-app Bell Inbox, manual `Remind`, optional Graph email (`Mail.Send`), daily overdue check cron | **Teams Bot / Slack DM nudges** — higher adoption than email in engineering orgs, but requires workspace app reviews |
| Entra ID SSO, RBAC, role-gated UI, Graph webhook renewal endpoint | **Interviewer load-balancing & analytics** — recommend least-loaded trained panelists once real booking history exists |
| Live Vercel + Supabase demo with deterministic mock Outlook data | **Multi-tenant SaaS accounts** — scoped first for single-company internal deployment |

### How I Built This
Built as an end-to-end **Product Manager portfolio project** to move beyond static specs: starting from problem framing and workflow design, iterating through live UX and plain-language reviews, edge-case auditing, and shipping a working production prototype using AI-assisted engineering.

---

## Architecture & Tech Stack

```mermaid
flowchart TD
    subgraph UI["Next.js 16 App Router UI"]
        R["Recruiter Hub (/recruiter)"]
        P["Panelist Portal (/panelist)"]
        C["Candidate Booking (/book/token)"]
        S["Scheduling Settings (/settings)"]
        B["Bell Inbox (notification-bell.tsx)"]
    end

    subgraph Engine["Scheduling & Notification Layer (src/lib/)"]
        CR["config-resolver.ts (3-Layer Rules)"]
        SE["scheduler.ts (Slot Math & Checks)"]
        SB["saga-booking.ts (Booking & Rollback)"]
        NT["notifications.ts (In-App + Mail.Send)"]
        MG["microsoft-graph.ts (Live / Mock)"]
    end

    subgraph Infra["Cloud & Integrations"]
        DB["Prisma ORM (SQLite local / Supabase Postgres prod)"]
        MS["Microsoft Graph API (Outlook, Teams, Entra ID)"]
        VC["Vercel bom1 + Daily Cron (/api/cron/sla-check)"]
    end

    R --> CR & SE & NT
    P --> SE & MG
    B --> NT
    C --> SB & SE
    S --> CR
    VC --> NT & DB

    CR --> DB
    SE --> DB & MG
    SB --> DB & MG
    NT --> DB & MS
    MG --> MS
```

| Layer | Technology |
| :--- | :--- |
| **Frontend & API** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5 |
| **Styling** | Tailwind CSS v4, Lucide React, Light / Dark mode |
| **Database** | Prisma ORM 6 — SQLite locally, **Supabase PostgreSQL** (with RLS enabled) in production |
| **Hosting & Jobs** | **Vercel** (`bom1` Mumbai, co-located with Supabase `ap-south-1`), daily Cron Job |
| **Auth & Security** | Optional Microsoft Entra ID OIDC (PKCE) + JWKS via `jose`, timing-safe webhook/cron checks |
| **Calendar & Email** | `@microsoft/microsoft-graph-client`, `@azure/identity` (Live or deterministic Mock mode) |
| **Quality** | ESLint 9, strict TypeScript (`tsc --noEmit`), GitHub Actions CI |

---

## Engineering & Setup Guides

<details>
<summary><strong>1. Quick Start (Local Development — Zero External Accounts)</strong></summary>

### Prerequisites
- **Node.js** 20+ (tested on Node 22 / 24)
- **npm** 10+

```bash
# 1. Clone the repository
git clone https://github.com/jp1821996/schedulerx-interview-engine.git
cd schedulerx-interview-engine

# 2. Install dependencies
npm install

# 3. Copy environment template (defaults to SQLite + Mock Mode)
cp .env.example .env

# 4. Generate Prisma client, push schema, and seed sample loops
npm run setup

# 5. Start the development server
npm run dev
```

Open **http://localhost:3000**.

### Scripts & Verification
```bash
npm run dev          # Start Next.js dev server
npm run build        # Local production build
npm run build:vercel # Generate PostgreSQL Prisma client + Next.js build (Vercel)
npm run start        # Start production server
npm run typecheck    # TypeScript compiler check (tsc --noEmit)
npm run lint         # ESLint across the repository
npm run setup        # prisma generate && prisma db push && prisma db seed
npm run db:push:pg   # Push prisma/schema.postgresql.prisma to PostgreSQL
npm run db:seed      # Reset and re-seed sample interview data
```

Verification scripts in `scripts/`:
```bash
npx tsx scripts/verify-milestone-2.ts          # Core engine, booking rollback & stage gating
npx tsx scripts/verify-panelist-onboarding.ts  # Directory search, onboarding & deletion guards (requires running server)
npx tsx scripts/verify-http-routes.ts          # HTTP smoke test across routes (requires running server)
```

</details>

<details>
<summary><strong>2. Environment Variables</strong></summary>

See [`.env.example`](.env.example) for the complete template:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | `file:./dev.db` | Prisma database URL (SQLite locally; Supabase transaction pooler `6543` with `?pgbouncer=true` on Vercel) |
| `DIRECT_URL` | `""` | PostgreSQL direct/session pooler URL (`5432`) for `schema.postgresql.prisma` migrations |
| `GRAPH_MOCK_MODE` | `true` | Uses deterministic mock Outlook/Teams/Directory data when `true` |
| `AUTH_ENABLED` | `false` | Enables Entra ID SSO + RBAC (always forced on in live production) |
| `AUTH_SECRET` | `""` | Signing secret (≥ 32 chars) for session and OIDC PKCE cookies |
| `AZURE_TENANT_ID` | `""` | Azure Entra ID tenant ID (live mode / SSO) |
| `AZURE_CLIENT_ID` | `""` | Azure Entra ID app client ID (live mode / SSO) |
| `AZURE_CLIENT_SECRET` | `""` | Azure Entra ID app client secret (live mode / SSO) |
| `GRAPH_WEBHOOK_SECRET` | `change-me-in-production` | Timing-safe `clientState` secret for Graph webhooks (≥ 16 chars live) |
| `GRAPH_SENDER_EMAIL` | `""` | Optional sender mailbox for real Graph `Mail.Send` emails in live mode |
| `CRON_SECRET` | `""` | Bearer secret protecting `/api/cron/sla-check` and `/api/cron/graph-subscriptions` |
| `ALLOW_DEMO_RESET` | `false` | Re-enables `/api/candidate/reset` outside mock mode if explicitly needed |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Base URL (`https://...` in live mode for OAuth & email links) |

</details>

<details>
<summary><strong>3. Connecting to Live Microsoft 365 / Entra ID (Going Live)</strong></summary>

SchedulerX uses a **dual-mode pattern** so moving from offline demo to a live company tenant requires only environment variables and Azure consent — no application code rewrites.

#### Step 1 — Register an App in Azure Entra ID
1. Open **Azure Portal → Microsoft Entra ID → App registrations → New registration**.
2. Choose **Single tenant** and add a **Web** redirect URI:
   ```text
   https://scheduler.yourcompany.com/api/auth/callback
   ```
3. Copy **Directory (tenant) ID** (`AZURE_TENANT_ID`) and **Application (client) ID** (`AZURE_CLIENT_ID`), then create a client secret (`AZURE_CLIENT_SECRET`).
4. Under **API permissions → Microsoft Graph → Application permissions**, add and grant **Admin consent** for:
   - `Calendars.ReadWrite` *(required — Outlook free/busy and Teams meeting creation/cancellation)*
   - `User.Read.All` *(optional — enables corporate directory search in `Add Panelist`; falls back to manual entry)*
   - `Mail.Send` *(optional — enables real email notifications when `GRAPH_SENDER_EMAIL` is set; otherwise stays in-app)*
5. *(Recommended)* Scope mailbox permissions via **RBAC for Applications in Exchange Online** so the app accesses only recruiting/interviewer mailboxes.

#### Step 2 — Switch `.env` to Live Mode & Enable SSO
```env
GRAPH_MOCK_MODE="false"
AUTH_ENABLED="true"
AUTH_SECRET="<32+ random chars>"
GRAPH_WEBHOOK_SECRET="<16+ random chars>"
CRON_SECRET="<24+ random chars>"
GRAPH_SENDER_EMAIL="interviews@yourcompany.com"

AZURE_TENANT_ID="<your-tenant-id>"
AZURE_CLIENT_ID="<your-client-id>"
AZURE_CLIENT_SECRET="<your-client-secret>"
NEXT_PUBLIC_APP_URL="https://scheduler.yourcompany.com"
```
- Entra ID OIDC (Authorization Code + PKCE) with JWKS verification activates automatically and fails closed in production.
- External candidate booking links remain public-by-token; `/api/candidate/reset` returns `403` automatically.
- Signed-in panelists can only view/edit their own availability and notifications; recruiter/settings tabs are hidden and redirected to `/panelist`.
- Top nav status badge switches automatically from **Mock Mode** to **Outlook Connected**.
- Provision your initial `ADMIN` / `RECRUITER` user row in the `User` table before first sign-in (default-deny).

#### Step 3 — Deploying on Vercel + PostgreSQL (e.g., Supabase)
- [`prisma/schema.postgresql.prisma`](prisma/schema.postgresql.prisma) is ready to deploy with `DATABASE_URL` (pooler `6543`, `?pgbouncer=true`) and `DIRECT_URL` (`5432`).
- Set Vercel's build command to `npm run build:vercel` (`prisma generate --schema=prisma/schema.postgresql.prisma && next build`).
- Enable Row Level Security (default-deny) on all `public` tables in Supabase so the PostgREST Data API stays locked down while Prisma connects server-side.

#### Step 4 — Scheduled Jobs
- **`/api/cron/sla-check`** is already scheduled daily in [`vercel.json`](vercel.json) (`0 3 * * *` — 8:30 AM IST) and requires `CRON_SECRET`.
- **`/api/cron/graph-subscriptions`** renews live Microsoft Graph calendar webhooks (which expire every ~3 days):
  ```bash
  curl -X POST https://scheduler.yourcompany.com/api/cron/graph-subscriptions \
    -H "Authorization: Bearer $CRON_SECRET" \
    -H "Content-Type: application/json" \
    -d '{"ensureUserEmails":["recruiter@yourcompany.com"]}'
  ```

</details>

<details>
<summary><strong>4. Project Structure</strong></summary>

```text
├── .github/workflows/ci.yml      # GitHub Actions: typecheck, lint, build
├── vercel.json                   # Daily Vercel cron for /api/cron/sla-check
├── prisma/
│   ├── schema.prisma             # 8 relational models (SQLite local default)
│   ├── schema.postgresql.prisma  # Same 8 models for Vercel + Supabase PostgreSQL
│   └── seed.ts                   # Deterministic sample dataset across all 4 formats
├── scripts/
│   ├── verify-milestone-2.ts     # Core engine & rollback verification suite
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
    └── lib/                      # Config resolver, scheduler, booking engine, notifications, Graph adapter
```

> **Prisma 7 note:** Move seed config from `package.json#prisma` to `prisma.config.ts` prior to upgrading to Prisma 7.

</details>

---

## License

Released under the [MIT License](LICENSE).
