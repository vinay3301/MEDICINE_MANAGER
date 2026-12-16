// Pure reminder calculations shared by the dashboard and automated tests.
const DAY_MS = 24 * 60 * 60 * 1000;

function utcDay(value) {
  if (value instanceof Date) return Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const stamp = Date.UTC(year, month - 1, day);
  const check = new Date(stamp);
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day ? stamp : null;
}

export function assessMedicine(medicine, today = new Date()) {
  const dailyUse = Number(medicine.tablets_per_dose) * Number(medicine.doses_per_day);
  const stock = Number(medicine.available_tablets);
  const validUse = Number.isFinite(dailyUse) && dailyUse > 0;
  const validStock = Number.isFinite(stock) && stock >= 0;
  const daysRemaining = validUse && validStock ? stock / dailyUse : null;
  const refillDays = Number(medicine.refill_alert_days ?? 2);
  let refillLevel = "unknown";
  if (daysRemaining !== null) {
    if (daysRemaining <= 0) refillLevel = "out";
    else if (Number.isFinite(refillDays) && daysRemaining <= refillDays) refillLevel = "soon";
    else refillLevel = "ok";
  }

  const expiryStamp = utcDay(medicine.expiry_date);
  const todayStamp = utcDay(today);
  const expiryDays = expiryStamp !== null && todayStamp !== null ? Math.round((expiryStamp - todayStamp) / DAY_MS) : null;
  let expiryLevel = "none";
  if (expiryDays !== null) {
    if (expiryDays < 0) expiryLevel = "expired";
    else if (expiryDays <= 30) expiryLevel = "soon";
    else expiryLevel = "ok";
  }
  return { daysRemaining, refillLevel, expiryDays, expiryLevel };
}

export function summarizeMedicines(medicines, today = new Date()) {
  const summary = { total: medicines.length, refillSoon: 0, outOfStock: 0, expired: 0, expiringSoon: 0, needsAttention: 0 };
  for (const medicine of medicines) {
    const result = assessMedicine(medicine, today);
    if (result.refillLevel === "soon") summary.refillSoon++;
    if (result.refillLevel === "out") summary.outOfStock++;
    if (result.expiryLevel === "expired") summary.expired++;
    if (result.expiryLevel === "soon") summary.expiringSoon++;
    if (["soon", "out"].includes(result.refillLevel) || ["soon", "expired"].includes(result.expiryLevel)) summary.needsAttention++;
  }
  return summary;
}
