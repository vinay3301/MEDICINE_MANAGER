import assert from "node:assert/strict";
import { assessMedicine, summarizeMedicines } from "./reminders.mjs";

const today = "2026-12-16";
const base = { tablets_per_dose: 1, doses_per_day: 2, refill_alert_days: 2, available_tablets: 14, expiry_date: null };

assert.deepEqual(assessMedicine(base, today), {
  daysRemaining: 7, refillLevel: "ok", expiryDays: null, expiryLevel: "none"
});
assert.equal(assessMedicine({ ...base, available_tablets: 4 }, today).refillLevel, "soon");
assert.equal(assessMedicine({ ...base, available_tablets: 0 }, today).refillLevel, "out");
assert.equal(assessMedicine({ ...base, tablets_per_dose: 0 }, today).refillLevel, "unknown");
assert.equal(assessMedicine({ ...base, expiry_date: "2026-12-16" }, today).expiryLevel, "soon");
assert.equal(assessMedicine({ ...base, expiry_date: "2026-12-15" }, today).expiryLevel, "expired");
assert.equal(assessMedicine({ ...base, expiry_date: "2027-01-15" }, today).expiryLevel, "soon");
assert.equal(assessMedicine({ ...base, expiry_date: "2027-02-01" }, today).expiryLevel, "ok");
assert.equal(assessMedicine({ ...base, expiry_date: "2026-02-30" }, today).expiryLevel, "none");

const summary = summarizeMedicines([
  { ...base, available_tablets: 4, expiry_date: "2026-12-15" },
  { ...base, available_tablets: 0 },
  { ...base, expiry_date: "2026-12-20" },
  base
], today);
assert.deepEqual(summary, {
  total: 4, refillSoon: 1, outOfStock: 1, expired: 1, expiringSoon: 1, needsAttention: 3
});
console.log("PASS refill and expiry reminder calculations");
