// Set this to the deployed Worker URL after the Worker is deployed.
const API_BASE = "";
const $ = (id) => document.getElementById(id);
const state = { token: sessionStorage.getItem("mm-session"), families: [], familyId: null };

function setConnection(label, ok = false) {
  $("connection").textContent = label;
  $("connection").style.background = ok ? "#e5f5ec" : "#e8edf4";
  $("connection").style.color = ok ? "#18794e" : "#475569";
}
async function api(path, options = {}) {
  if (!API_BASE) throw new Error("The secure API is not connected yet. Complete Worker deployment first.");
  const response = await fetch(API_BASE + path, {
    ...options,
    headers: { "content-type": "application/json", ...(state.token ? { authorization: `Bearer ${state.token}` } : {}), ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function daysLeft(medicine) {
  const daily = Number(medicine.tablets_per_dose) * Number(medicine.doses_per_day);
  return daily > 0 ? Number(medicine.available_tablets) / daily : null;
}
function renderMedicines(items) {
  const root = $("medicine-list");
  root.replaceChildren();
  if (!items.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = "No medicines added yet."; root.append(p); return; }
  for (const item of items) {
    const days = daysLeft(item);
    const threshold = Number(item.refill_alert_days ?? 2);
    const status = days === null ? "Check schedule" : days <= 0 ? "Out of stock" : days <= threshold ? "Refill soon" : "Stock available";
    const tone = days === null ? "" : days <= 0 ? "urgent" : days <= threshold ? "soon" : "good";
    const card = document.createElement("article"); card.className = "medicine";
    const info = document.createElement("div");
    const heading = document.createElement("h3"); heading.textContent = item.name;
    const detail = document.createElement("p"); detail.textContent = [item.person_name, item.strength].filter(Boolean).join(" · ");
    info.append(heading, detail);
    const stock = document.createElement("div"); stock.className = `stock ${tone}`;
    const count = document.createElement("div"); count.textContent = `${Number(item.available_tablets)} tablets`;
    const remaining = document.createElement("small"); remaining.textContent = days === null ? status : `${status} · ${days.toFixed(1)} days left`;
    stock.append(count, remaining); card.append(info, stock); root.append(card);
  }
}
async function loadDashboard() {
  const me = await api("/api/me");
  state.families = me.families || [];
  const adminFamily = state.families.find((family) => family.role === "admin");
  if (!adminFamily) throw new Error("This PIN does not have administrator access.");
  state.familyId = adminFamily.id;
  $("family-name").textContent = adminFamily.name;
  const [people, medicines] = await Promise.all([
    api(`/api/families/${state.familyId}/people`),
    api(`/api/families/${state.familyId}/medicines`)
  ]);
  $("people").replaceChildren();
  for (const person of people.people || []) {
    const card = document.createElement("article"); card.className = "person";
    const name = document.createElement("strong"); name.textContent = person.display_name;
    const relation = document.createElement("span"); relation.className = "muted"; relation.textContent = person.relationship || "Family member";
    card.append(name, relation); $("people").append(card);
  }
  renderMedicines(medicines.medicines || []);
  $("last-sync").textContent = `Updated ${new Date().toLocaleTimeString()}`;
  $("login-panel").hidden = true; $("dashboard").hidden = false; setConnection("Synced", true);
}
$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault(); $("login-error").textContent = "";
  const pin = $("pin").value;
  if (!/^\\d{4}$/.test(pin)) { $("login-error").textContent = "Enter all 4 digits."; return; }
  try {
    const result = await api("/api/login", { method: "POST", body: JSON.stringify({ pin }) });
    state.token = result.token; sessionStorage.setItem("mm-session", result.token);
    $("pin").value = "";
    await loadDashboard();
  } catch (error) { $("login-error").textContent = error.message; setConnection("Not connected"); }
});
$("logout").addEventListener("click", async () => {
  try { await api("/api/logout", { method: "POST" }); } catch {}
  state.token = null; sessionStorage.removeItem("mm-session"); $("dashboard").hidden = true; $("login-panel").hidden = false; setConnection("Signed out");
});
if (state.token) loadDashboard().catch((error) => {
  state.token = null; sessionStorage.removeItem("mm-session"); setConnection("Sign in required"); $("login-error").textContent = error.message;
});
