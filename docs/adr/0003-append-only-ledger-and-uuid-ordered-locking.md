# ADR-0003: Append-Only Ledger, UUID-Ordered Locking & Cold-Start Feature Freeze of CamCoin/PIN

- **Status:** Accepted (Refined per 6-Expert Audit Panel Review)
- **Date:** 2026-12-12
- **Context:** CamPass includes an ACID non-monetary community reputation ledger (`camcoin_ledger_entries`) designed with `SELECT ... FOR UPDATE`, deterministic sorted UUID lock ordering to prevent deadlocks, a PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger (`prevent_camcoin_ledger_mutation`), and optional 6-digit encrypted handover PINs.

## Decision
1. **Keep the ACID Engine Hardened:**
   - All balance changes execute inside `db.transaction()` acquiring row locks in sorted UUID order (`[buyerId, sellerId].sort()`) and deduplicating via `idempotency_key`.
   - Handover PIN verification uses `verifyEncryptedPin()` (`crypto.timingSafeEqual`) **AND** enforces a permanent lockout after **5 failed attempts** (`meetup_appointments.pin_failed_attempts >= 5`) to eliminate online `10^6` brute-force attacks.
2. **Reject Unilateral `NO_SHOW_FORFEIT` Coin Burning:**
   - Without an independent physical arbiter (GPS/photo proof), burning a counterparty's staked coins on a one-sided "No-Show" report creates a severe griefing vector whenever a meetup negotiation falls through. `NO_SHOW_FORFEIT` is explicitly NOT shipped.
3. **Freeze CamCoin & PIN UI During Cold-Start (`ENABLE_CAMCOIN_ECONOMY=false`):**
   - For a `40,000–150,000 VNĐ` textbook or dorm fan, requiring students to stake points and exchange 6-digit PINs creates prohibitive UX friction compared to Facebook Groups.
   - Default MVP launches with a frictionless **3-Step 1-Tap Meetup Flow**: *Chat -> Confirm Meetup (unlocks decrypted phone + 1-Tap Call/Zalo buttons) -> 1-Tap Complete*.
   - Organic `.edu.vn` search ranking priority replaces paid/point-based Boosts while supply is `< 500 listings/district`. The ledger can be enabled cleanly via env flag only if measured real-world no-show rates exceed `15%`.
