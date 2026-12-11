# Assumptions

Per the assessment brief, every assumption made while building Smart Vitals is recorded here. Each entry states the assumption, why it was necessary, and what would change in a real deployment.

## A1 — Data is synthetic; no real patients
The system stores, classifies and displays only simulated data (seed generator + device-fleet simulator). No real PHI is processed, so UK GDPR applies as a design discipline rather than as live processing. *In production*: a real deployment would require a lawful basis, DPIA and data-processing agreements before the first reading is stored.

## A2 — Wearables are approximated by a device-fleet simulator
The "edge layer" is `mini-services/device-simulator` (port 3101): one virtual device per patient, readings every `intervalSec` (default 5 s), with injected dropout / flatline / spike / delay fault rates. *In production*: real devices would use BLE/LoRaWAN → gateway → cloud; the `/api/iot/ingest` contract (batched JSON, device key, timestamped readings) is the integration point.

## A3 — Device authentication is a shared API key
All simulated devices share `DEVICE_API_KEY` (from the environment). This is appropriate for a fleet simulator but is explicitly noted as a security limitation: real deployments need per-device credentials (e.g. X.509 or device-scoped tokens) and key rotation. Recorded in the README limitations; a per-device key schema is future work.

## A4 — Clinician assignment is static
Each patient has exactly one owning clinician (`Patient.clinicianId`); scoping is enforced server-side. Cover/handover (multiple clinicians per ward round) is out of scope. *In production*: team-based care with role/roster models.

## A5 — Alert deduplication windows are fixed constants
Critical alerts: max 1 open per patient per 10 min; warning alerts: max 1 per patient+type per hour; duplicate deliveries are ignored for 30 min; stale readings (> 10 min old) are stored but never alert. These are clinical-policy decisions a real service would configure per trust/ward.

## A6 — The 6-digit portal access code is sufficient identity for the demo
Portal patients authenticate with a 6-digit code, brute-force-throttled in-process (8 attempts / 5 min / IP, returning 429). This mirrors "letter with access code" workflows, but a real patient portal needs a second factor and durable lockout. Documented as a limitation, not hidden.

## A7 — Simulated clinician notification
"Alert to clinician" is fulfilled in-app (realtime push + alert inbox) plus an auditable simulated notification record (`CLINICIAN_NOTIFIED` audit entries simulating email/SMS dispatch). No external email/SMS provider is used. *In production*: integrate an NHS-approved messaging gateway with delivery receipts.

## A8 — Single-server, single-region deployment
The app runs as one Next.js instance + two microservices with in-memory state (rate limiters, dedup maps, replay buffer). Horizontal scaling would require shared stores (Redis) — noted in limitations. Session tokens are stateless, so multiple app replicas would already work for auth, but dedup/rate-limit state would not be shared.

## A9 — Clinical thresholds are NEWS2-adapted, not clinically validated
Default bands (HR 50–110, SpO₂ ≥ 93 %, systolic 100–160, temp 36.0–38.0 °C, glucose 70–180 mg/dL) are adapted from the Royal College of Physicians' NEWS2 (RCP 2017) and simplified for a prototype. Clinician-tunable limits are safety-capped by fixed CRITICAL limits. Nothing here is a medical device or clinical advice.

## A10 — Ground-truth labels come from the generator's clinical bands
Training labels are derived from clinical rules applied to true (pre-noise) values plus trend escalation, with ~4 % annotator-noise. The label circularity consequence is discussed in `docs/approaches.md` and the report limitations — models partly re-learn the rule function; their value is trend detection, noise robustness and patient-relative baselines.

## A11 — Time is server time
All timestamps are server-side (UTC); the UI renders in the browser locale. The 5 s device cadence is a simulator property, not a requirement.

## A12 — Glucose is only monitored for diabetic patients
Readings set glucose to null for non-diabetic patients (data minimisation by design) and portal/clinician views reflect that.

## A13 — The stack deviates from the Python starter deliberately
The brief's starter kit suggests Python (pytest, scikit-learn, notebook); Python is an example, not a mandate. This project uses TypeScript/Next.js to deliver one coherent full-stack system (SPA + API + ML + realtime in a single language). **This stack choice was to be confirmed with the tutor** — an ADR-style justification is in the README (why the deviation is beneficial), and the ML implementations are dependency-free and documented file-by-file.

## A14 — The sandbox gateway shapes deployment details
In the authoring sandbox, browsers reach services through one gateway port (`XTransformPort` routing), which is why cross-service browser calls use relative URLs. `docker-compose.yml` expresses the same system with standard DNS names (`app`, `simulator`, `realtime`) for any Docker host.
