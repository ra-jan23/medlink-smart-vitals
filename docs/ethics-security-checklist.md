# Ethics, privacy & sustainability checklist — Smart Vitals

Companion to Output 3 (ethical, privacy and sustainability considerations, including a genuine tension). Tick-state is deliberately honest: some items are satisfied in code, others are documented limitations of an assessment prototype.

## 1. Privacy & data protection (UK GDPR)

| Item | Status | Evidence / note |
|---|---|---|
| Lawful basis identified | ◐ Partial | Design assumes **public task / provision of health care (Art. 6(1)(e) + Art. 9(2)(h))**; a real deployment must record it in a ROPA. Stated here and in README. |
| Data minimisation | ● Done by design | Only six vitals + minimal demographics stored; glucose collected **only for diabetic patients** (A12); no free-text identifiers; synthetic data only. |
| Purpose limitation | ● Done | Readings/alerts used solely for monitoring & early warning; audit log for accountability; no marketing/analytics surface. |
| Storage limitation / retention | ◐ Partial | Prototype keeps data indefinitely in SQLite; a real service needs a retention schedule (e.g. readings 1 year, audit 6 years) and automated purge — **future work**. |
| Security of processing (Art. 32) | ● Mostly | scrypt password hashing (salted, timing-safe); HMAC-signed stateless sessions (7-day expiry); httpOnly cookies + bearer dual channel; server-side clinician scoping; device-key gate; in-process rate limiting (8/5 min portal, 10/5 min clinician login); secrets from environment only (`.env.example`, nothing hardcoded). |
| Accountability (Art. 5(2)) | ● Done | Every privileged action writes an audit entry (logins, failed logins, rate-limit trips, alert lifecycle, threshold edits, model train/activate, notifications, reseeds) viewable in Admin. |
| DPIA | ◐ Partial | A DPIA **screening** is effectively this document + assumptions; a full DPIA would be required before processing real data (large-scale special-category processing). Listed as future work. |
| Patient rights (access/portability) | ◐ Partial | Patient portal shows a patient their own live readings and thresholds (an access channel); export/erasure workflows are future work. |
| Confidentiality of clinician data | ● Done | Clinician scoping enforced server-side (TC-04); admin sees audit trail by role. |

## 2. The genuine tension: safety vs privacy (and vs alert fatigue)

**Monitoring saves lives; monitoring surveils.** Continuous vitals collection is the core safety mechanism (earlier deterioration detection, fewer ICU admissions), yet the same stream is intimate, continuous bodily data collected in a person's home. We resolve this explicitly rather than pretending both are maximisable:

- **Privacy-respecting safety**: collect the minimum fields that carry clinical signal (six vitals; glucose only where clinically relevant); store no location/audio/video; patient portal gives the patient visibility of exactly what is held about them.
- **Safety-respecting privacy**: no data is exposed beyond the owning clinician, admin audit and the patient themselves; the device key never grants data reads (ingest-only).
- **Honest position**: a real deployment would still need to justify continuous monitoring to each patient (consent materials, opt-outs where clinically safe), which a prototype cannot test. This trade-off is written into the report rather than claimed away.

**Second tension: alert fatigue.** A system that maximises critical recall at the cost of precision desensitises clinicians (the "cry-wolf" effect, documented in human-factors literature on alarm fatigue). Our design responds structurally: deduplication windows (10 min critical / 1 h warning per type), the uncertainty guard that downgrades low-confidence model-rule disagreements, and the explanation block on every alert so a clinician can triage in seconds instead of re-deriving context. We accept slightly lower recall than an un-deduped configuration in exchange for a usable alert stream.

## 3. Bias & fairness

| Risk | Mitigation / status |
|---|---|
| Model learns cohort-specific physiology | Features are largely **patient-relative** (deltas vs personal baseline); risk category is a feature, not a gate; per-patient thresholds personalise limits. ◐ |
| Training distribution realism | The generator covers LOW/MEDIUM/HIGH cohorts, diabetic and non-diabetic, ages 46–81; but it is still synthetic — no ethnic/comorbidity tail diversity. **Limitation, stated in report.** |
| Deployment inequity | Wearable-based monitoring can under-serve patients without devices/connectivity. Out of scope for the prototype; flagged for real-world design. |
| Evaluation honesty | Patient-wise split + always-NORMAL baseline + critical recall reporting (TC-15) — chosen so the headline number cannot flatter the system. ● |

## 4. Safety engineering

- BAD (implausible) readings are stored for audit but **never classified or alerted** (TC-06); flatlines mark SUSPECT (TC-11); watchdog escalates silence to INFO alerts, resolving automatically when the device returns.
- Fixed CRITICAL limits that clinicians cannot tune away (safety floor/ceiling).
- Rules remain an independent fallback: if no model is active, banding still protects patients; if model and rules disagree on a critical call, a documented guard intervenes.
- Alert messages include patient ID, timestamp and full vitals snapshot (TC-07) so a receiving clinician can act without re-querying.

## 5. Sustainability

| Aspect | Assessment |
|---|---|
| Energy per classification | MLP inference ≈ 0.011 ms CPU per reading; 10 patients at 5 s cadence ≈ 2 classifications/sec — negligible server energy; models are KB-scale (7.9 KB MLP), not datacentre GPU workloads. ● |
| Edge vs cloud | Feature engineering and inference run in the cloud layer here; a real device gateway could run the model at the edge to cut round trips and bandwidth (architectural note in report). ◐ |
| Data storage footprint | SQLite single file, KB-scale per patient-day; retention schedule (future work) is the real sustainability lever. |
| Organisational sustainability | Deduplication + explanations reduce clinician minutes per alert — the scarce resource in healthcare IS. ● |
| Code sustainability | Dependency-free ML implementations documented in-repo; approaches.md records why each exists — future maintainers can re-derive decisions. ● |

## 6. Remaining ethical risks (open and declared)

1. **Simulated-notification gap**: until a real messaging integration exists, "clinician notified" is an audit record, not a guaranteed human contact — the UI wording is honest about this.
2. **Portal code strength**: 6 digits + in-memory rate limiting is demo-grade; real deployment needs 2FA/lockout (README limitation).
3. **No consent flow** in the prototype (patients are synthetic); a real rollout needs patient-facing consent and information governance sign-off.
4. **Model drift**: no automated monitoring of live label distribution vs training distribution — future work (a drift dashboard would be straightforward from existing pipeline metrics).

## 7. References (Harvard)

- Royal College of Physicians (2017) *National Early Warning Score (NEWS) 2: standardising the assessment of acute-illness severity in the NHS*. Updated report of a working party. London: RCP.
- Information Commissioner's Office (2018–) *Guide to the UK General Data Protection Regulation (UK GDPR)*. Available at: https://ico.org.uk/ (Accessed: 26 November 2026).
- Data Protection Act 2018, c. 12. London: HMSO.
- UK Health Security Agency / NHS England guidance on clinical risk management: NHS Digital (2020) *Clinical Risk Management Standards (DCB0129/DCB0160)* — applied here as design discipline (hazard log ≈ §4/§6).
- World Health Organization (2021) *Global strategy on digital health 2020–2025*. Geneva: WHO.
