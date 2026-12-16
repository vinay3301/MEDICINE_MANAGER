// Set this to the deployed Worker URL after the API is deployed.
import { assessMedicine, summarizeMedicines } from "./reminders.mjs";

const API_BASE = window.MEDICINE_MANAGER_API || "https://medicine-manager-api.vinaykinnera3301.workers.dev";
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
function renderReminderSummary() {
  const summary = summarizeMedicines(state.medicines);
  const root = $("reminder-summary"); root.replaceChildren();
  const items = [
    ["Needs attention", summary.needsAttention],
    ["Out of stock", summary.outOfStock],
    ["Refill soon", summary.refillSoon],
    ["Expired", summary.expired],
    ["Expiring within 30 days", summary.expiringSoon]
  ];
  for (const [label, value] of items) {
    const tile = el("div", "reminder-tile");
    tile.append(el("strong", "", String(value)), el("span", "muted", label));
    root.append(tile);
  }
}
function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}
function renderMedicines() {
  const root = $("people"); root.replaceChildren();
  renderReminderSummary();
  if (!state.people.length) { root.append(el("p","muted","No family members added yet.")); return; }
  for (const person of state.people) {
    const card = el("article","person member-card");
    const heading = el("div","member-heading");
    heading.append(el("div","",person.display_name),el("span","muted",person.relationship||"Family member"));
    const assigned = state.medicines.filter(m=>m.person_id===person.id);
    heading.append(el("span","member-count",`${assigned.length} medicine${assigned.length===1?"":"s"}`));
    card.append(heading);
    if (!assigned.length) card.append(el("p","muted","No medicines added for this member yet."));
    for (const item of assigned) {
      const result = assessMedicine(item), days = result.daysRemaining;
      const status = result.refillLevel === "unknown" ? "Check schedule" : result.refillLevel === "out" ? "Out of stock" : result.refillLevel === "soon" ? "Refill soon" : "Stock available";
      const tone = result.refillLevel === "out" ? "urgent" : result.refillLevel === "soon" ? "soon" : result.refillLevel === "ok" ? "good" : "";
      const medicine = el("div","member-medicine");
      const details = el("div");
      details.append(el("h3","",item.name),el("p","muted",item.strength||""));
      const stock = el("div",`stock ${tone}`);
      stock.append(el("strong","",`${Number(item.available_tablets)} tablets`),el("small","",days===null?status:`${status} · ${days.toFixed(1)} days left`));
      if(result.expiryLevel==="expired")stock.append(el("small","urgent","Expired — check with pharmacist before use"));
      else if(result.expiryLevel==="soon")stock.append(el("small","soon",result.expiryDays===0?"Expires today":`Expires in ${result.expiryDays} day(s)`));
      const actions=el("div","medicine-actions");
      const edit=el("button","secondary","Edit");edit.type="button";edit.addEventListener("click",()=>openMedicineForm(item));
      const adjust=el("button","secondary","Adjust stock");adjust.type="button";adjust.addEventListener("click",()=>adjustStock(item));
      const archive=el("button","danger","Archive");archive.type="button";archive.addEventListener("click",()=>archiveMedicine(item));
      actions.append(edit,adjust,archive);medicine.append(details,stock,actions);card.append(medicine);
    }
    root.append(card);
  }
  $("medicine-list").replaceChildren();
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
  fillPeople(); renderMedicines(); await Promise.all([refreshPurchases(),refreshRefillRequests().catch(error=>{const root=$("refill-request-list");root.replaceChildren(el("p","muted","Refill request service is not available yet. Deploy the latest medicine API and migration."));$("refill-request-count").textContent="Unavailable";})]); $("last-sync").textContent=`Updated ${new Date().toLocaleTimeString()}`;
}
async function loadDashboard() {
  const me=await api("/api/me"); state.families=me.families||[];
  const family=state.families.find(f=>f.role==="admin"); if(!family) throw new Error("This PIN does not have administrator access.");
  state.familyId=family.id; $("family-name").textContent=family.name;
  await refreshData(); await refreshDevices(); $("login-panel").hidden=true; $("dashboard").hidden=false; setConnection("Synced",true);
  if(!state.requestPoll) state.requestPoll=window.setInterval(()=>refreshRefillRequests().catch(()=>{}),60000);
}
$("register-form").addEventListener("submit", async event => {
  event.preventDefault(); $("register-error").textContent = ""; $("register-error").className = "error";
  const pin = $("register-pin").value, confirmPin = $("register-pin-confirm").value;
  if (!/^\d{4}$/.test(pin)) { $("register-error").textContent = "Enter a 4-digit PIN."; return; }
  if (pin !== confirmPin) { $("register-error").textContent = "The PINs do not match."; return; }
  try {
    await api("/api/register", { method: "POST", body: JSON.stringify({
      familyName: $("register-family").value.trim(), memberName: $("register-member").value.trim(),
      relationship: $("register-relationship").value.trim(), adminPin: pin
    }) });
    $("register-form").reset();
    $("register-error").textContent = "Family account created. Sign in with your new PIN.";
    $("register-error").className = "success";
  } catch (error) { $("register-error").textContent = error.message; }
});
$("person-form").addEventListener("submit", async event => {
  event.preventDefault(); $("person-error").textContent = "";
  try {
    await api(`/api/families/${state.familyId}/people`, { method: "POST", body: JSON.stringify({
      display_name: $("person-name").value.trim(), relationship: $("person-relationship").value.trim()
    }) });
    $("person-form").reset(); await refreshData();
  } catch (error) { $("person-error").textContent = error.message; }
});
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

function fillPurchaseMedicines() {
  const select=$("purchase-medicine"); select.replaceChildren();
  for(const m of state.medicines){const option=el("option","",`${m.name}${m.strength?` · ${m.strength}`:""} · ${m.person_name}`);option.value=m.id;option.dataset.personId=m.person_id;select.append(option);}
  const personSelect=$("purchase-person");personSelect.replaceChildren();
  for(const p of state.people){const option=el("option","",p.display_name);option.value=p.id;personSelect.append(option);}
  const selected=select.selectedOptions[0];if(selected)personSelect.value=selected.dataset.personId;
  $("purchase-form").querySelector("button[type=submit]").disabled=!state.medicines.length;
}
async function refreshRefillRequests(){
  if(!state.familyId)return;
  const data=await api(`/api/families/${state.familyId}/refill-requests`);
  const root=$("refill-request-list");root.replaceChildren();
  const requests=data.requests||[],pending=requests.filter(r=>r.status==="pending").length;
  $("refill-request-count").textContent=pending?`${pending} pending`:"No pending requests";
  for(const request of requests){
    const card=el("article","purchase refill-request"),details=el("div");
    details.append(el("strong","",request.medicine_name),el("p","muted",`${request.person_name} · ${request.device_label} · ${new Date(request.requested_at+"Z").toLocaleString()}`));
    card.append(details,el("span",`purchase-status ${request.status==="pending"?"soon":request.status}`,request.status.toUpperCase()));
    if(request.status==="pending"){
      const actions=el("div","purchase-actions");
      const ordered=el("button","","Mark ordered");ordered.type="button";ordered.addEventListener("click",()=>updateRefillRequest(request,"ordered"));
      const dismiss=el("button","secondary","Dismiss");dismiss.type="button";dismiss.addEventListener("click",()=>updateRefillRequest(request,"dismissed"));
      actions.append(ordered,dismiss);card.append(actions);
    }
    root.append(card);
  }
  if(!requests.length)root.append(el("p","muted","No refill requests have been sent yet."));
}
async function updateRefillRequest(request,status){
  const label=status==="ordered"?"mark this refill request as ordered":"dismiss this refill request";
  if(!confirm(`Are you sure you want to ${label} for ${request.medicine_name}?`))return;
  try{await api(`/api/families/${state.familyId}/refill-requests/${request.id}/status`,{method:"POST",body:JSON.stringify({status})});await refreshRefillRequests();}
  catch(error){alert(error.message);}
}

async function refreshPurchases(){
  if(!state.familyId)return;
  const data=await api(`/api/families/${state.familyId}/purchases`);
  const root=$("purchase-list");root.replaceChildren();fillPurchaseMedicines();
  for(const p of data.purchases||[]){
    const card=el("article","purchase"),details=el("div");
    details.append(el("strong","",p.medicine_name),el("p","muted",`${p.person_name} · ${p.sheets} sheet(s) ordered · ${p.supplier||"Supplier not specified"}`));
    if(p.status==="received")details.append(el("p","muted",`${p.tablets_received} tablets added to stock · Received ${new Date(p.received_at+"Z").toLocaleDateString()}`));
    else if(p.status==="ordered")details.append(el("p","muted",`Ordered ${p.ordered_at?new Date(p.ordered_at+"Z").toLocaleDateString():""} · Stock not yet increased`));
    card.append(details,el("span",`purchase-status ${p.status}`,p.status.toUpperCase()));
    if(p.status==="ordered"){const actions=el("div","purchase-actions"),receive=el("button","","Mark received"),cancel=el("button","secondary","Cancel order");receive.type=cancel.type="button";receive.addEventListener("click",()=>receivePurchase(p));cancel.addEventListener("click",()=>cancelPurchase(p));actions.append(receive,cancel);card.append(actions);}
    root.append(card);
  }
  if(!(data.purchases||[]).length)root.append(el("p","muted","No purchase orders yet."));
}
$("purchase-medicine").addEventListener("change",()=>{const option=$("purchase-medicine").selectedOptions[0];if(option)$("purchase-person").value=option.dataset.personId;});
$("purchase-form").addEventListener("submit",async event=>{
  event.preventDefault();$("purchase-error").textContent="";
  const payload={medicine_id:$("purchase-medicine").value,person_id:$("purchase-person").value,sheets:Number($("purchase-sheets").value),supplier:$("purchase-supplier").value.trim(),notes:$("purchase-notes").value.trim()};
  try{await api(`/api/families/${state.familyId}/purchases`,{method:"POST",body:JSON.stringify(payload)});$("purchase-form").reset();fillPurchaseMedicines();await refreshPurchases();}
  catch(error){$("purchase-error").textContent=error.message;}
});
async function receivePurchase(p){
  const medicine=state.medicines.find(m=>m.id===p.medicine_id),expected=medicine?Number(p.sheets)*Number(medicine.tablets_per_sheet):"";
  const raw=prompt(`Enter the actual number of tablets received for ${p.medicine_name}. Stock increases only after confirmation.`,String(expected));
  if(raw===null)return;const tablets=Number(raw);if(!Number.isFinite(tablets)||tablets<=0){alert("Enter a positive number of tablets received.");return;}
  const expiry=prompt("Expiry date (YYYY-MM-DD), or leave blank to keep the existing expiry date:")||"";
  if(expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry)){alert("Use YYYY-MM-DD for the expiry date.");return;}
  try{await api(`/api/families/${state.familyId}/purchases/${p.id}/receive`,{method:"POST",body:JSON.stringify({tablets_received:tablets,expiry_date:expiry||null})});await refreshData();}
  catch(error){alert(error.message);}
}
async function cancelPurchase(p){
  if(!confirm(`Cancel the order for ${p.medicine_name}? Available stock will not change.`))return;
  try{await api(`/api/families/${state.familyId}/purchases/${p.id}/cancel`,{method:"POST"});await refreshPurchases();}
  catch(error){alert(error.message);}
}

if(state.token)loadDashboard().catch(error=>{state.token=null;sessionStorage.removeItem("mm-session");setConnection("Sign in required");$("login-error").textContent=error.message;});


async function refreshDevices() {
  if (!state.familyId) return;
  const data = await api(`/api/families/${state.familyId}/devices`);
  const root = $("device-list"); root.replaceChildren();
  for (const device of data.devices || []) {
    const row = el("article", "purchase");
    const details = el("div");
    details.append(el("strong", "", device.label));
    details.append(el("p", "muted", `Created ${new Date(device.created_at + "Z").toLocaleDateString()} · Last sync: ${device.last_seen_at ? new Date(device.last_seen_at + "Z").toLocaleString() : "Never"}`));
    if (device.revoked_at) row.append(details, el("span", "purchase-status cancelled", "REVOKED"));
    else {
      const stateLabel = device.paired_at ? "PAIRED" : device.pairing_pending ? "WAITING FOR PAIRING" : "PAIRING EXPIRED";
      row.append(details, el("span", "purchase-status received", stateLabel));
      const revoke = el("button", "danger", "Revoke access"); revoke.type = "button";
      revoke.addEventListener("click", async () => {
        if (!confirm(`Revoke widget access for ${device.label}?`)) return;
        try { await api(`/api/families/${state.familyId}/devices/${device.id}/revoke`, { method: "POST" }); await refreshDevices(); }
        catch (error) { alert(error.message); }
      });
      row.append(revoke);
    }
    root.append(row);
  }
  if (!(data.devices || []).length) root.append(el("p", "muted", "No widget devices have been provisioned."));
}
$("device-form").addEventListener("submit", async event => {
  event.preventDefault(); $("device-error").textContent = "";
  const label = $("device-label").value.trim();
  try {
    const result = await api(`/api/families/${state.familyId}/devices`, { method: "POST", body: JSON.stringify({ label }) });
    prompt("Copy this one-time 6-digit pairing code into Medicine Manager on the family phone. It expires in 10 minutes and can be used once:", result.pairingCode);
    $("device-form").reset(); await refreshDevices();
  } catch (error) { $("device-error").textContent = error.message; }
});
