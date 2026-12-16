// Set this to the deployed Worker URL after the API is deployed.
const API_BASE = window.MEDICINE_MANAGER_API || "";
const $ = (id) => document.getElementById(id);
const state = { token: sessionStorage.getItem("mm-session"), families: [], familyId: null, people: [], medicines: [], editingId: null };
function setConnection(label, ok = false) {
  $("connection").textContent = label;
  $("connection").style.background = ok ? "#e5f5ec" : "#e8edf4";
  $("connection").style.color = ok ? "#18794e" : "#475569";
}
async function api(path, options = {}) {
  if (!API_BASE) throw new Error("The secure API is not connected yet. Worker deployment and API URL configuration are still required.");
  const response = await fetch(API_BASE + path, { ...options, headers: { "content-type":"application/json", ...(state.token ? {authorization:`Bearer ${state.token}`} : {}), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function daysLeft(m) {
  const daily = Number(m.tablets_per_dose) * Number(m.doses_per_day);
  return daily > 0 ? Number(m.available_tablets) / daily : null;
}
function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}
function renderMedicines() {
  const root = $("medicine-list"); root.replaceChildren();
  if (!state.medicines.length) { root.append(el("p","muted","No medicines added yet.")); return; }
  for (const item of state.medicines) {
    const days = daysLeft(item), threshold = Number(item.refill_alert_days ?? 2);
    const status = days === null ? "Check schedule" : days <= 0 ? "Out of stock" : days <= threshold ? "Refill soon" : "Stock available";
    const tone = days === null ? "" : days <= 0 ? "urgent" : days <= threshold ? "soon" : "good";
    const card = el("article","medicine");
    const info = el("div"); info.append(el("h3","",item.name),el("p","muted",[item.person_name,item.strength].filter(Boolean).join(" · ")));
    const stock = el("div",`stock ${tone}`); stock.append(el("div","",`${Number(item.available_tablets)} tablets`),el("small","",days === null ? status : `${status} · ${days.toFixed(1)} days left`));
    const actions = el("div","medicine-actions");
    const edit = el("button","secondary","Edit"); edit.type="button"; edit.addEventListener("click",()=>openMedicineForm(item));
    const adjust = el("button","secondary","Adjust stock"); adjust.type="button"; adjust.addEventListener("click",()=>adjustStock(item));
    const archive = el("button","danger","Archive"); archive.type="button"; archive.addEventListener("click",()=>archiveMedicine(item));
    actions.append(edit,adjust,archive); card.append(info,stock,actions); root.append(card);
  }
}
function fillPeople(selected = "") {
  const select=$("medicine-person"); select.replaceChildren();
  for (const p of state.people) { const option=el("option","",p.display_name); option.value=p.id; option.selected=p.id===selected; select.append(option); }
}
function openMedicineForm(item = null) {
  state.editingId=item?.id || null; $("medicine-form").reset(); fillPeople(item?.person_id || state.people[0]?.id || "");
  $("medicine-form-title").textContent=item ? "Edit medicine" : "Add medicine";
  $("medicine-stock-field").hidden=!!item;
  $("medicine-name").value=item?.name || ""; $("medicine-strength").value=item?.strength || "";
  $("tablets-per-sheet").value=item?.tablets_per_sheet ?? 10; $("tablets-per-dose").value=item?.tablets_per_dose ?? 1;
  $("doses-per-day").value=item?.doses_per_day ?? 1; $("available-tablets").value=item?.available_tablets ?? 0;
  $("refill-days").value=item?.refill_alert_days ?? 2; $("expiry-date").value=item?.expiry_date || "";
  $("instructions").value=item?.instructions || ""; $("medicine-panel").hidden=false;
  $("medicine-name").focus();
}
function closeMedicineForm(){ $("medicine-panel").hidden=true; state.editingId=null; }
async function refreshData() {
  const [people,medicines]=await Promise.all([api(`/api/families/${state.familyId}/people`),api(`/api/families/${state.familyId}/medicines`)]);
  state.people=people.people||[]; state.medicines=medicines.medicines||[];
  $("people").replaceChildren();
  for(const p of state.people){const card=el("article","person");card.append(el("strong","",p.display_name),el("span","muted",p.relationship||"Family member"));$("people").append(card);}
  fillPeople(); renderMedicines(); $("last-sync").textContent=`Updated ${new Date().toLocaleTimeString()}`;
}
async function loadDashboard() {
  const me=await api("/api/me"); state.families=me.families||[];
  const family=state.families.find(f=>f.role==="admin"); if(!family) throw new Error("This PIN does not have administrator access.");
  state.familyId=family.id; $("family-name").textContent=family.name;
  await refreshData(); $("login-panel").hidden=true; $("dashboard").hidden=false; setConnection("Synced",true);
}
$("login-form").addEventListener("submit",async event=>{
  event.preventDefault(); $("login-error").textContent="";
  const pin=$("pin").value;
  if(!/^\d{4}$/.test(pin)){ $("login-error").textContent="Enter all 4 digits."; return; }
  try{const result=await api("/api/login",{method:"POST",body:JSON.stringify({pin})});state.token=result.token;sessionStorage.setItem("mm-session",result.token);$("pin").value="";await loadDashboard();}
  catch(error){$("login-error").textContent=error.message;setConnection("Not connected");}
});
$("add-medicine").addEventListener("click",()=>openMedicineForm());
$("cancel-medicine").addEventListener("click",closeMedicineForm);
$("medicine-form").addEventListener("submit",async event=>{
  event.preventDefault(); $("medicine-error").textContent="";
  const payload={person_id:$("medicine-person").value,name:$("medicine-name").value.trim(),strength:$("medicine-strength").value.trim(),tablets_per_sheet:Number($("tablets-per-sheet").value),tablets_per_dose:Number($("tablets-per-dose").value),doses_per_day:Number($("doses-per-day").value),available_tablets:Number($("available-tablets").value),refill_alert_days:Number($("refill-days").value),expiry_date:$("expiry-date").value||null,instructions:$("instructions").value.trim()};
  try{await api(`/api/families/${state.familyId}/medicines${state.editingId?`/${state.editingId}`:""}`,{method:state.editingId?"PUT":"POST",body:JSON.stringify(payload)});closeMedicineForm();await refreshData();}
  catch(error){$("medicine-error").textContent=error.message;}
});
async function adjustStock(item){
  const raw=prompt(`Current stock: ${item.available_tablets} tablets. Enter change in tablets (e.g. 10 to add, -2 to remove):`);
  if(raw===null)return; const delta=Number(raw); if(!Number.isFinite(delta)||delta===0){alert("Enter a non-zero number.");return;}
  const note=prompt("Reason for this stock change:");
  if(!note?.trim())return;
  try{await api(`/api/families/${state.familyId}/medicines/${item.id}/stock`,{method:"POST",body:JSON.stringify({tablets_delta:delta,note})});await refreshData();}
  catch(error){alert(error.message);}
}
async function archiveMedicine(item){
  if(!confirm(`Archive ${item.name}? Its stock history will be retained.`))return;
  try{await api(`/api/families/${state.familyId}/medicines/${item.id}`,{method:"DELETE"});await refreshData();}
  catch(error){alert(error.message);}
}
$("logout").addEventListener("click",async()=>{try{await api("/api/logout",{method:"POST"});}catch{}state.token=null;sessionStorage.removeItem("mm-session");$("dashboard").hidden=true;$("login-panel").hidden=false;setConnection("Signed out");});
if(state.token)loadDashboard().catch(error=>{state.token=null;sessionStorage.removeItem("mm-session");setConnection("Sign in required");$("login-error").textContent=error.message;});
