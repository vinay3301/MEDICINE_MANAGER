const API_BASE = ""; // Set to the deployed Worker URL before publishing Pages.
const $ = (id) => document.getElementById(id);
const state = { token: null, families: [], familyId: null };
const cachedToken = sessionStorage.getItem("mm-session");
if (cachedToken) state.token = cachedToken;

function setConnection(label, ok = false) {
  $("connection").textContent = label;
  $("connection").style.background = ok ? "#e5f5ec" : "#e8edf4";
  $("connection").style.color = ok ? "#18794e" : "#475569";
}
async function api(path, options = {}) {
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
  if (!items.length) { root.innerHTML = '<p class="muted">No medicines added yet.</p>'; return; }
  for (const item of items) {
    const days = daysLeft(item);
    const threshold = Number(item.refill_alert_days ?? 2);
    const status = days === null ? "Check schedule" : days <= 0 ? "Out of stock" : days <= threshold ? "Refill soon" : "Stock available";
    const tone = days === null ? "" : days <= 0 ? "urgent" : days <= threshold ? "soon" : "good";
    const card = document.createElement("article");
    card.className = "medicine";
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
  if (!state.families.length) throw new Error("Your account is not linked to a family.");
  state.familyId = state.families[0].id;
  $("family-name").textContent = state.families[0].name;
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
  try {
    const result = await api("/api/login", { method: "POST", body: JSON.stringify({ email: $("email").value, password: $("password").value }) });
    state.token = result.token; sessionStorage.setItem("mm-session", result.token);
    await loadDashboard();
  } catch (error) { $("login-error").textContent = error.message; setConnection("Not connected"); }
});
$("logout").addEventListener("click", () => {
  state.token = null; sessionStorage.removeItem("mm-session"); $("dashboard").hidden = true; $("login-panel").hidden = false; setConnection("Signed out");
});
if (state.token) loadDashboard().catch((error) => { state.token = null; sessionStorage.removeItem("mm-session"); setConnection("Sign in required"); $("login-error").textContent = error.message; });
