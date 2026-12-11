# MedLink IPMS — Smart Vitals
### Intelligent Patient Monitoring System · CMS22301 Intelligent Systems Assessment Project

A production-grade **full-stack IoT clinical monitoring platform**: wearable vitals devices stream patient readings to a cloud ingestion pipeline, where they are quality-checked, feature-engineered and classified by a **machine-learning model with clinical rule cross-checking**, producing real-time dashboards, automated clinician alerts, an audited alert workflow, a model-training laboratory and a patient portal.

> **Educational prototype.** All data is synthetic/simulated — no real patients, no real PHI. Not for clinical use.

---

## Table of contents

1. [Features at a glance](#features-at-a-glance)
2. [System architecture](#system-architecture)
3. [Technology stack](#technology-stack)
4. [Quick start](#quick-start)
5. [Demo accounts & access codes](#demo-accounts--access-codes)
6. [Application walkthrough](#application-walkthrough)
7. [The ingestion pipeline](#the-ingestion-pipeline)
8. [Clinical decision support](#clinical-decision-support)
9. [Machine-learning subsystem (Model Lab)](#machine-learning-subsystem-model-lab)
10. [IoT device-fleet simulator](#iot-device-fleet-simulator)
11. [Realtime event hub](#realtime-event-hub)
12. [API reference](#api-reference)
13. [Database schema](#database-schema)
14. [Security, sessions & audit](#security-sessions--audit)
15. [Built-in integration test suite](#built-in-integration-test-suite)
16. [Demo video](#demo-video)
17. [Project structure](#project-structure)
18. [Environment variables](#environment-variables)
19. [Troubleshooting](#troubleshooting)

---

## Features at a glance

| Capability | Where |
|---|---|
| Live patient monitoring grid (HR, SpO₂, BP, temperature, glucose) | **Dashboard** |
| Automated ML + rule-driven alerting with deduplication | **Pipeline / Alerts** |
| Alert acknowledge → resolve workflow with audit trail | **Alerts** |
| Per-patient vitals charts, history and quality flags | **Patient detail** |
| Clinician-tunable warning limits (NEWS2-inspired, safety-capped) | **Patient detail** |
| Train / evaluate / compare / activate ML models (RULES · LOGREG · MLP) | **Model Lab** |
| Prediction playground with per-feature explanations | **Model Lab** |
| Device-fleet control (start/stop, intervals, fault injection, clinical scenarios) | **Admin** |
| User management + UK-GDPR-style audit log | **Admin** |
| 12-check live integration test suite | **Documentation** |
| Access-code patient portal (own readings + thresholds) | **Patient portal** |
| Realtime push via socket.io (no polling for events) | **All views** |
| 5-minute silent demo video with burned-in subtitles | In-app (Documentation view) |

---

## System architecture

```
┌─────────────────────────────  EDGE LAYER  ─────────────────────────────┐
│  Patient wearables (simulated)                                         │
│  device-simulator microservice  ·  port 3101  ·  bun --hot             │
│  · builds readings from per-patient baselines every intervalSec        │
│  · injects realistic faults: dropout, flatline, spikes, delayed posts  │
│  · POSTs batches to the cloud ingest API with x-device-key             │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTP (device API key)
┌───────────────────────────────────▼────────────────────────────────────┐
│                     CLOUD LAYER — Next.js 16 (port 3000)                │
│                                                                        │
│  /api/iot/ingest ──► PIPELINE (src/lib/pipeline.ts)                    │
│      1. device-key auth            4. feature engineering (25 feats)   │
│      2. patient context cache      5. active-model inference           │
│      3. quality gate (GOOD/SUSPECT/BAD)  6. clinical rule cross-check  │
│      7. alert engine: threshold breach + label fusion + dedup +        │
│         clinician routing  →  Prisma/SQLite persist                    │
│      8. realtime fan-out + audit log                                   │
│                                                                        │
│  REST API (auth, dashboard, alerts, patients, model, admin, portal,    │
│  system/health, tests/run)  ·  HMAC-signed sessions (cookie + Bearer)  │
│  watchdog: detects sensor dropout → INFO alerts, no false vitals       │
└───────────────┬────────────────────────────────────┬───────────────────┘
                │ internal emit (key)                │ SQL (Prisma)
┌───────────────▼──────────────────┐   ┌─────────────▼──────────────────┐
│  REALTIME HUB  ·  port 3102      │   │  SQLite via Prisma             │
│  socket.io fan-out of pipeline   │   │  db/custom.db                  │
│  events + 120-event replay       │   │  9 models (see schema)         │
│  browsers: io('/?XTransformPort= │   └────────────────────────────────┘
│  3102')                          │
└───────────────┬──────────────────┘
                │ websocket (through gateway)
┌───────────────▼─────────────────────────────────────────────────────────┐
│  CLINICIAN BROWSER (SPA shell)          PATIENT PORTAL (access code)    │
│  Dashboard · Alerts · Model Lab ·       Own live readings, trend        │
│  Admin · Documentation + demo video     charts, personal thresholds     │
└──────────────────────────────────────────────────────────────────────────┘
```

All services sit behind the sandbox gateway (`Caddyfile`, port 81). Cross-service browser calls must use relative URLs with `?XTransformPort=<port>`; the Next.js API itself is always plain `/api/...`.

---

## Technology stack

| Layer | Choice |
|---|---|
| Framework | **Next.js 16** (App Router, TypeScript 5, `force-dynamic` API routes) |
| UI | **React 19**, **shadcn/ui** (New York), Tailwind CSS 4, lucide-react icons, sonner toasts |
| Charts | recharts (trend lines, BP scatter, timelines) |
| State | Zustand store (`src/components/sv/store.ts`) + polling; TanStack Query available |
| ORM / DB | **Prisma 6 + SQLite** (`db/custom.db`) |
| ML | From-scratch NumPy-free TS implementations: multinomial logistic regression (softmax, full-batch GD + L2) and MLP (25→24→12→3, ReLU + softmax, mini-batch SGD + momentum) |
| Realtime | socket.io microservice (port 3102) with internal emitter key + replay buffer |
| Auth | scrypt password hashing, HMAC-SHA256 signed stateless tokens, httpOnly cookie **and** `Authorization: Bearer` dual-channel |
| Runtime | Bun (`bun run dev`), mini-services run with `bun --hot` |

---

## Quick start

```bash
# 1 — install
bun install

# 2 — create/update the database from the Prisma schema
bun run db:push

# 3 — start the main Next.js app (port 3000)
bun run dev          # logs tail to dev.log

# 4 — start the two microservices (separate terminals)
cd mini-services/device-simulator && bun run dev    # port 3101
cd mini-services/realtime        && bun run dev    # port 3102
```

**First run bootstrap.** Open the app and sign in as the admin (accounts below). The system seeds itself on first boot via `POST /api/admin/seed` (no session needed while `Clinician` table is empty): 1 admin + 3 clinicians, 10 synthetic patients with personalised thresholds and baselines, 24 h of historical readings with scripted clinical events (AF tachycardia, COPD desaturation, hypoglycaemia, hypertensive urgency, sensor faults…), historical alerts, and a first model-training pass.

You can also **wipe + reseed** at any time: *Admin → Danger zone → Reseed demo data* (admin session required, `{ confirm: true }`).

Linting: `bun run lint`.

---

## Demo accounts & access codes

### Clinician sign-in (top-right *Sign in*)

| Name | Email | Password | Role / specialty |
|---|---|---|---|
| Dr Priya Nair | `admin@medlink.nhs.uk` | `MedLink#2026` | ADMIN · Digital Health |
| Dr Amara Chen | `a.chen@medlink.nhs.uk` | `Demo#2026` | CLINICIAN · Cardiology |
| Dr Jonah Okafor | `j.okafor@medlink.nhs.uk` | `Demo#2026` | CLINICIAN · Endocrinology |
| Dr Sofia Khan | `s.khan@medlink.nhs.uk` | `Demo#2026` | CLINICIAN · Respiratory Medicine |

### Patient portal (access codes, no password)

| Patient | MRN | Portal code | Profile |
|---|---|---|---|
| Margaret Ellison | SV-1001 | `610234` | 74 F · hypertension, AF, T2D (HIGH) |
| Reginald Osei | SV-1002 | `715508` | 68 M · arrhythmia, heart failure (HIGH) |
| Dorothy Hale | SV-1003 | `334271` | 81 F · hypertension, CKD-3 (HIGH) |
| Arthur Pemberton | SV-1004 | `908415` | 77 M · hypertension, T2D (MEDIUM) |
| Fatima Noor | SV-1005 | `581204` | 58 F · T2D (MEDIUM) |
| Brian Whitcombe | SV-1006 | `227719` | 63 M · T2D, obesity (MEDIUM) |
| Grace Adeyemi | SV-1007 | `440966` | 46 F · prediabetes (LOW) |
| Henry Caldwell | SV-1008 | `802153` | 71 M · hypertension (MEDIUM) |
| Ivy Chambers | SV-1009 | `663307` | 69 F · COPD, hypertension (HIGH) |
| Thomas Riley | SV-1010 | `194582` | 59 M · controlled hypertension (LOW) |

Patients are assigned to clinicians (Chen 1001–1004, Okafor 1005–1008, Khan 1009–1010) and clinicians only see their own cohort — enforced server-side.

---

## Application walkthrough

The whole product is a single-page application in the `/` route (`src/components/sv/app-root.tsx`) with client-side navigation. In the sandbox preview panel only `/` is exposed; the shell handles session bootstrap (`GET /api/auth/me`, reconnect-safe token storage) and the realtime socket.

- **Sign in / patient portal toggle** — clinician email+password, or access-code portal login. Login returns a signed token stored in `localStorage` and attached by `apiFetch()` (see [Security](#security-sessions--audit)).
- **Dashboard** — live grid of assigned patients: latest vitals, classification badge (NORMAL/WARNING/CRITICAL), device status (ONLINE/STALE/OFFLINE + battery/RSSI), trend sparkline per vital, pipeline feed of recent readings and quality gate, system-health strip (DB, realtime hub, simulator, active model). Header “*Watch 5-min demo*” button plays the bundled demo video.
- **Alerts** — filterable list (status, severity, trigger ML/RULE/BOTH/SYSTEM); open alert shows a vitals snapshot, ML confidence and rule breaches side-by-side; acknowledge → resolve actions write `acknowledgedAt/By`, `resolvedAt/By` and audit entries. Realtime updates arrive without refresh.
- **Patient detail** — 24 h multi-vital recharts timeline, per-reading quality flags, adjustable per-patient thresholds (each field nullable = fall back to defaults; changes are persisted in `PatientThreshold` and diffed into `ThresholdEdit` history).
- **Model Lab** — RULES / LOGREG / MLP cards: train on the synthetic dataset generator (`src/lib/ml/synth.ts`, seeded RNG → reproducible), view accuracy/precision/recall/F1 (macro), confusion matrix, class distribution, loss curve, model size and inference latency; leaderboard compares all runs; **Activate** switches the live pipeline to the chosen model (rules remain as cross-check); playground posts arbitrary vitals to `/api/model/predict` and returns label + probabilities + top contributing features. Sign-in is enforced for training/activating/predicting — the UI gates those controls when unauthenticated.
- **Admin (admin role only)** — device-fleet simulator control (start/stop, cadence, per-fault dropout/flatline/spike/delay rates, scenario triggers such as *critical desaturation* or *data storm*), user management (create clinicians, reset passwords), audit log browser, reseeding.
- **Documentation** — full in-app reference: requirements mapping, architecture, clinical logic (threshold tables, quality gate, NEWS2 adaptation), ML notes, and **Run self-tests** executing the 12-check integration suite against the live system.
- **Patient portal** — access-code sign-in shows only that patient’s own current readings, trends and the thresholds their clinician set; patients cannot see other patients or any clinical workflow.

---

## The ingestion pipeline

`src/lib/pipeline.ts` — the heart of the system. For each batch posted to `/api/iot/ingest` (≤ 500 readings, device-key authenticated):

1. **Device auth** — `x-device-key` header must equal `DEVICE_API_KEY`.
2. **Patient context** — per-patient cache (risk category, diabetic flag, personalised thresholds, resting baselines) to avoid per-reading DB hits.
3. **Quality gate** (`src/lib/clinical.ts`) — flags flatlines (frozen values), implausible spikes (e.g. HR > 250), missing channels and delayed delivery; marks readings `GOOD | SUSPECT | BAD`. **BAD readings are stored for audit but never classified or alerted** (requirement: sensor faults must not produce false vital alerts). Watchdog (`src/lib/watchdog.ts`) escalates silence: 45 s → `STALE`, 3 min → `OFFLINE`, raising INFO `SENSOR_DROPOUT` alerts (deduped per 30 min).
4. **Feature engineering** — 25 features (`src/lib/ml/features.ts`): raw vitals, missing-value indicators, MAP, pulse pressure, shock index, temperature deviation, deltas vs personal baseline, short-window slopes, one-hot risk category.
5. **ML inference** — the **active** `ModelRun` (loaded once, cached) predicts `NORMAL | WARNING | CRITICAL` with softmax probabilities; falls back to clinical rules if no model is active.
6. **Rule cross-check** — NEWS2-inspired band evaluation (`evaluateVitals`) against effective thresholds; final label fuses ML + rules (`BOTH` trigger when they agree on WARNING/CRITICAL).
7. **Alert engine** — creates `Alert` rows with severity, human-readable message and vitals payload; deduplicates repeated warnings (cooldown window), routes to the owning clinician, emits realtime events and audit entries.
8. **Persist + fan-out** — reading, labels, device status/battery/RSSI; socket event `reading` broadcast to dashboards.

---

## Clinical decision support

`src/lib/clinical.ts` implements NEWS2-adapted banding **plus** clinician-tunable limits:

- `DEFAULT_THRESHOLDS` — warning bands (e.g. HR 50–110, SpO₂ ≥ 93 %, MAP-relevant BP 100–160 systolic, temp 36.0–38.0 °C, glucose 70–180 mg/dL).
- `CRITICAL_LIMITS` — fixed safety floor/ceiling clinicians **cannot** configure below/above (e.g. HR < 40 or > 130, SpO₂ < 91).
- Per-patient `PatientThreshold` overrides any default field with `null` semantics; every change is versioned in `ThresholdEdit` (who, when, JSON diff).
- Risk-category awareness (LOW/MEDIUM/HIGH from chronic conditions) feeds model features and alert wording; glucose is only ingested/monitored for diabetic patients.

---

## Machine-learning subsystem (Model Lab)

Pure-TypeScript, dependency-free, reproducible (seeded `mulberry32` RNG):

| Model | File | Notes |
|---|---|---|
| `RULES` | `clinical.ts` | Non-learned baseline; always available; used as cross-check and fallback. |
| `LOGREG` | `ml/logreg.ts` | Multinomial (softmax) logistic regression, standardised inputs, full-batch GD + L2; interpretable per-class weights power the playground explanations. |
| `MLP` | `ml/mlp.ts` | 25 → 24 → 12 → 3 feed-forward net, ReLU + softmax, mini-batch SGD + momentum, z-score normalisation stored inside the artifact. |

- **Dataset** — `ml/synth.ts` synthesises labelled training samples from patient baselines + scripted derangements (tachycardia, desaturation, hypoglycaemia, hypertensive urgency, fever, sepsis-like combined patterns) so evaluation metrics are honest and classes balanced-ish by construction.
- **Metrics** — `ml/metrics.ts`: accuracy, per-class + macro precision/recall/F1, confusion matrix.
- **Registry** — `ml/model-store.ts` trains, evaluates (train/test split), stores metrics + weights JSON in `ModelRun`, and manages the single `isActive` model consumed by the live pipeline.
- Everything is UI-visible in **Model Lab**; activation is audited.

---

## IoT device-fleet simulator

`mini-services/device-simulator/index.ts` (port 3101) plays the wearable fleet:

- Pulls the roster from `GET /api/iot/roster` (device-key authenticated) and keeps one virtual device per patient, each with battery + RSSI decay and personal baselines.
- Emits a batch every `intervalSec` (default 5, adjustable in Admin).
- Faults: random **dropout** (missed ticks), **flatline** (frozen value), implausible **spike**, **delayed** delivery — proving the quality gate and watchdog handle them without false alerts.
- Admin can trigger clinical **scenarios** (e.g. *critical desaturation* on a chosen patient for N minutes, or a *data storm* that floods the pipeline).

---

## Realtime event hub

`mini-services/realtime/index.ts` (port 3102):

- socket.io server relaying `broadcast` envelopes from the Next.js internal emitter (authenticated with `INTERNAL_EMIT_KEY`) to all browsers.
- Keeps a 120-event replay buffer so late/reconnecting dashboards catch up.
- Browser connection string is always `io("/?XTransformPort=3102")` (relative, gateway-routed).

---

## API reference

All JSON; auth via session cookie or `Authorization: Bearer`. Errors are `{ error: string }` with proper status codes.

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/auth/login` | — | Clinician login → `{ user, token }` + cookie |
| `POST /api/auth/logout` | clinician | Clear session |
| `GET /api/auth/me` | clinician | Session bootstrap |
| `POST /api/portal/login` | — | Access-code login → `{ patient, token }` |
| `GET /api/portal/me` | patient | Own readings + thresholds |
| `POST /api/portal/logout` | patient | Clear portal session |
| `GET /api/dashboard` | clinician | Roster + latest vitals + feed + health |
| `GET /api/patients` | clinician | Assigned cohort |
| `GET /api/patients/[id]` | clinician (scoped) | Patient detail + history |
| `GET /api/patients/[id]/readings` | clinician | Chartable readings window |
| `PATCH /api/patients/[id]/thresholds` | clinician | Update limits (audited, safety-capped) |
| `GET /api/alerts` | clinician | Filterable alert list |
| `PATCH /api/alerts/[id]` | clinician | Acknowledge / resolve (audited) |
| `POST /api/model/train` | clinician | Train RULES/LOGREG/MLP run |
| `GET /api/model/train` | clinician | Leaderboard (all runs + metrics) |
| `POST /api/model/activate` | clinician | Switch live-pipeline model |
| `POST /api/model/predict` | clinician | Playground inference + explanation |
| `GET /api/iot/roster` | device key | Simulator roster |
| `POST /api/iot/ingest` | device key | Batch ingestion (full pipeline) |
| `POST /api/admin/simulator` | admin | Control simulator + scenarios |
| `GET /api/admin/users` · `POST` | admin | Manage clinicians |
| `GET /api/admin/patients` | admin | All patients + assignment |
| `GET /api/admin/audit` | admin | Audit log |
| `POST /api/admin/seed` | admin (or first-run) | Wipe + reseed demo data |
| `GET /api/system/health` | clinician | DB, hub, simulator, active model |
| `POST /api/tests/run` | clinician | 12-check integration suite |

---

## Database schema

`prisma/schema.prisma` (SQLite) — 9 models:

- **Clinician** — admin/clinician roles, scrypt `passwordHash`, specialty, cohort relations.
- **Patient** — MRN, demographics, risk category, conditions JSON, diabetic flag, portal access code, personal baselines JSON, device status/battery/RSSI, last label, clinician assignment.
- **VitalsReading** — six vitals (nullable), device vs received timestamps, `delayMs`, quality + note, rule/ML/final labels, ML confidence, source.
- **PatientThreshold** — per-patient warning limits (nullable = inherit defaults).
- **ThresholdEdit** — JSON diff + actor of every threshold change.
- **Alert** — severity/type/title/message/payload, `OPEN → ACKNOWLEDGED → RESOLVED` lifecycle with actor timestamps, `trigger` (ML/RULE/BOTH/SYSTEM).
- **ModelRun** — model name/version, sample count, metrics JSON, weights artifact JSON, `isActive`, train seconds.
- **AuditLog** — actor type/id/name, action, target, detail, timestamp (UK GDPR Art. 5(2) accountability).

---

## Security, sessions & audit

- **Passwords**: scrypt with per-user salt, `timingSafeEqual` verification.
- **Sessions**: HMAC-SHA256-signed stateless tokens (`src/lib/auth.ts`), 7-day expiry, delivered as httpOnly cookie **and** returned in the login JSON as a bearer token. The client `apiFetch()` wrapper (`src/lib/api-client.ts`) attaches the bearer from `localStorage` (`sv.auth.token`) — this dual channel keeps auth working inside cross-site iframes (e.g. preview panels) where browsers drop `SameSite=Lax` cookies as third-party cookies.
- **Token kinds are isolated**: clinician tokens never satisfy patient routes and vice-versa.
- **Authorisation**: clinicians are hard-scoped to their own patients (server-side, not just UI); admin-only routes use `requireAdmin`; portal sessions expose exactly one patient.
- **Devices**: shared `x-device-key` for the IoT feed, separate from user auth.
- **Audit**: every privileged action (login, alert lifecycle, threshold edit, model train/activate, user admin, reseed) writes an `AuditLog` row with actor identity.
- **Privacy**: no real patient data anywhere; portal codes and demo passwords are documented above for assessment purposes.

---

## Built-in integration test suite

*Documentation → Run self-tests* executes `POST /api/tests/run` against the **live running system** (it calls itself over HTTP — genuine end-to-end evidence):

| ID | Check |
|---|---|
| TC-01 | Database reachable and seeded |
| TC-02 | Authentication rejects wrong password |
| TC-03 | Unauthenticated API access denied |
| TC-04 | Clinician scoping — cannot view unassigned patients |
| TC-05 | IoT ingest requires device key |
| TC-06 | Implausible reading (spike) does not trigger an alert |
| TC-07 | Critical reading triggers automated clinician alert |
| TC-08 | Alert acknowledge → resolve workflow |
| TC-09 | Active ML model classifies a reading with valid probabilities |
| TC-10 | Clinical rule engine band checks |
| TC-11 | Flatline sensor detected as SUSPECT |
| TC-12 | Per-patient threshold configuration persists |

Each check reports pass/fail, detail and duration in ms; results are designed to be screenshotted directly into the project report.

---

## Demo video

A **5-minute, 1080p, silent (no audio track) screencast with burned-in subtitles** walks the entire system — sign-in, live dashboard, alert workflow, patient thresholds, Model Lab training/activation/playground, admin simulator, self-tests and the patient portal — and is:

- playable in-app: header button **“Watch 5-min demo”** (Documentation view too), served from `public/demo/smart-vitals-demo.mp4`;
- shipped as a standalone file (see `download/` for the workspace archive which includes it).

---

## Project structure

```
├─ prisma/schema.prisma          # 9-model database schema (SQLite)
├─ db/custom.db                  # seeded demo database
├─ src/
│  ├─ app/
│  │  ├─ page.tsx                # renders the SPA shell (only exposed route)
│  │  └─ api/…                   # REST routes (see API reference)
│  ├─ components/
│  │  ├─ sv/                     # Smart-Vitals SPA
│  │  │  ├─ app-root.tsx         # shell: session bootstrap, socket, nav
│  │  │  ├─ store.ts             # Zustand store + polling + realtime wiring
│  │  │  ├─ charts.tsx           # recharts visualisations
│  │  │  ├─ demo-video.tsx       # in-app player for the demo MP4
│  │  │  ├─ shared.tsx / types.ts
│  │  │  └─ views/               # login, dashboard, patient, alerts, model-lab,
│  │  │                          # admin, portal, docs views
│  │  └─ ui/                     # shadcn/ui component library
│  ├─ lib/
│  │  ├─ api.ts                  # handle/json/readJson/HttpError helpers
│  │  ├─ api-client.ts           # apiFetch() bearer wrapper (client)
│  │  ├─ session-token.ts        # localStorage token store (client)
│  │  ├─ auth.ts                 # scrypt + HMAC tokens (cookie & bearer)
│  │  ├─ clinical.ts             # thresholds, rule engine, quality gate
│  │  ├─ pipeline.ts             # ingestion pipeline (edge→cloud)
│  │  ├─ bus.ts                  # realtime emit + audit helper
│  │  ├─ watchdog.ts             # sensor-dropout detector
│  │  ├─ seed.ts                 # idempotent demo dataset builder
│  │  ├─ env.ts                  # config (secrets/ports, .env-overridable)
│  │  ├─ db.ts                   # Prisma client singleton
│  │  └─ ml/                     # features, synth dataset, logreg, mlp,
│  │                             # metrics, model-store, seeded rng
│  └─ hooks/                     # use-toast, use-mobile
├─ mini-services/
│  ├─ device-simulator/          # port 3101 — virtual wearable fleet
│  └─ realtime/                  # port 3102 — socket.io fan-out hub
├─ public/demo/smart-vitals-demo.mp4   # 5-min subtitled silent demo video
├─ Caddyfile                     # gateway (81 → 3000, XTransformPort routing)
├─ examples/                     # socket.io reference demo
└─ download/                     # shared deliverables (archive + README copy)
```

---

## Environment variables

`.env` (defaults in `src/lib/env.ts` are safe for the demo; override as needed):

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `file:./db/custom.db` | Prisma SQLite location |
| `SESSION_SECRET` | `medlink-ipms-demo-secret-2026` | HMAC signing of session tokens |
| `DEVICE_API_KEY` | `medlink-device-key-2026` | IoT ingest/roster auth |
| `INTERNAL_EMIT_KEY` | `medlink-internal-2026` | Next.js → realtime-hub emitter auth |
| `REALTIME_PORT` | `3102` | Realtime hub port |
| `SIMULATOR_URL` | `http://localhost:3101` | Simulator control endpoint |
| `SELF_BASE_URL` | `http://localhost:3000` | Used by the self-test suite |

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Login loops or 401s in the preview panel | By design the app also uses bearer tokens; if you cleared browser storage, simply sign in again. Verify `GET /api/auth/me` returns 200 with credentials attached. |
| Dashboard shows “waiting for data” | Ensure the device simulator is running (port 3101) and started in *Admin → Device fleet*; check `GET /api/system/health`. |
| No realtime updates | Confirm the realtime hub (port 3102) is up; the socket connects via `/?XTransformPort=3102` — must stay relative through the gateway. |
| “Sign in required to train models” in Model Lab | You are not authenticated (or your token expired). Sign in again; training/activate/predict are credential-gated. |
| Empty database after fresh clone | Run `bun run db:push`, then `POST /api/admin/seed` with `{ confirm: true }` (no session required while no clinicians exist). |
| Simulator errors in log | It self-heals: it re-fetches the roster and retries ingestion; check `DEVICE_API_KEY` matches on both sides. |
| Port conflicts | Ports are fixed: app 3000, gateway 81, simulator 3101, realtime 3102. |

---

## Requirements mapping (CMS22301)

1. **Intelligent sensor data ingestion** → device simulator + `/api/iot/ingest` pipeline.
2. **ML-based patient monitoring & analysis** → feature engineering + LOGREG/MLP with rule cross-check.
3. **Automated alerts to healthcare providers** → alert engine with dedup + clinician routing + realtime push.
4. **Interactive clinician dashboard** → Dashboard/Patient views with live vitals and trends.
5. **Alert management workflow** → acknowledge/resolve lifecycle with audit.
6. **Personalised thresholds** → per-patient limit configuration with edit history.
7. **Model lifecycle management** → Model Lab train/evaluate/compare/activate.
8. **Sensor-fault resilience** → quality gate + watchdog + fault-injection scenarios.
9. **Security & privacy** → scrypt, HMAC sessions, scoping, audit log (UK GDPR Art. 5(2)).
10. **Documentation & testing** → in-app Documentation view + 12-check self-test suite + this README + demo video.

---

*MedLink IPMS “Smart Vitals” — simulated data only, for the CMS22301 Intelligent Systems assessment.*
