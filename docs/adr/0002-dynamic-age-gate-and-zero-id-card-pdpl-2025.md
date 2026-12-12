# ADR-0002: Dynamic Age Gate (`Asia/Ho_Chi_Minh`) & Zero-ID-Card Policy Under Vietnam PDPL 2025

- **Status:** Accepted
- **Date:** 2026-12-12
- **Context:** CamPass serves Vietnamese high schoolers (16–17) and university students (18+) under Vietnam Civil Code 2015 Art. 21 and the Personal Data Protection Law (PDPL 2025, effective 2026-01-01). Storing government IDs (CCCD/CMND) or Student ID photos creates unacceptable breach liability for a solo-maintained community platform.

## Decision
1. **No Static Minor Column:** `users` stores only `date_of_birth DATE NOT NULL`. Age tier (`UNDER_16 | MINOR_16_17 | ADULT_18_PLUS`) is computed dynamically on every request via `evaluateDynamicAgeTier(dateOfBirth)` in `Asia/Ho_Chi_Minh` timezone (`src/lib/age-guard.ts`). A 17-year-old automatically graduates to `ADULT_18_PLUS` at `00:00:00 +07:00` on their 18th birthday with zero batch jobs.
2. **Zero-ID-Card Verification:** University affiliation is verified exclusively via 6-digit HMAC-SHA256-hashed OTPs sent to `.edu.vn` email addresses. No CCCD or Student ID images are ever requested or stored.
3. **Minor-Specific Guardrails:** `MINOR_16_17` users are server-enforced to listings `<= 3,000,000 VNĐ`, blocked from `requires_adult_18_plus` categories, and restricted to `is_minor_safe_spot = true` public landmarks between `07:00 – 19:00` (`+07:00`) with an explicit companion safety banner.
4. **Self-Service Right to Erasure:** `/dashboard/profile` executes atomic PII anonymization (`phone_encrypted = NULL`, email/name scrubbing, session revocation, ImageKit asset deletion) without manual Admin intervention.

## Honest Limitations (Audit Panel Review)
- Self-declared `date_of_birth` cannot cryptographically prevent a minor from entering a fake birth year without collecting CCCD (which we intentionally reject under Zero-ID-Card). The system enforces good-faith statutory compliance, clear parental/companion safety nudges, and public-spot daytime rules rather than invasive KYC.
- Sentry v11 is explicitly locked down (`dataCollection` disabling `userInfo`, `cookies`, `httpHeaders`, `httpBodies`, `databaseQueryData`, `stackFrameVariables`) plus a regex `beforeSend` scrubber stripping Vietnamese phone numbers, emails, and `v1:` ciphertexts.
