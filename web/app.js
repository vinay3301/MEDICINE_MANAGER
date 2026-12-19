// Set this to the deployed Worker URL after the API is deployed.
import { assessMedicine, summarizeMedicines } from "./reminders.mjs";

const API_BASE = window.MEDICINE_MANAGER_API || "https://medicine-manager-api.vinaykinnera3301.workers.dev";
const $ = (id) => document.getElementById(id);
const state = { token: sessionStorage.getItem("mm-session"), families: [], familyId: null, people: [], medicines: [], editingId: null };

function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function setConnection(label, ok = false) {
  $("connection").textContent = label;
  $("connection").classList.toggle("ok", ok);
}

async function api(path, options = {}) {
  if (!API_BASE) throw new Error("The secure API is not connected yet. Worker deployment and API URL configuration are still required.");
  const response = await fetch(API_BASE + path, { ...options, headers: { "content-type":"application/json", ...(state.token ? {authorization:`Bearer ${state.token}`} : {}), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

/* ---------- Theme ---------- */
const THEME_KEY = "mm-theme";
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const toggle = $("theme-toggle");
  toggle.textContent = theme === "dark" ? "☀️ Light" : "🌙 Dark";
  toggle.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
}
applyTheme(localStorage.getItem(THEME_KEY) || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
$("theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
});

/* ---------- Tabs ---------- */
const tabButtons = [...document.querySelectorAll(".tab-btn")];
function setActiveTab(tab) {
  for (const btn of tabButtons) {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  }
  for (const panel of document.querySelectorAll(".tab-panel")) panel.hidden = panel.id !== `tab-${tab}`;
}
for (const btn of tabButtons) btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
setActiveTab("medicines");

/* ---------- Modal (replaces native prompt/confirm/alert dialogs) ---------- */
function field(labelText, input) {
  const wrap = document.createElement("label");
  wrap.append(document.createTextNode(labelText), input);
  return { wrap, input };
}
function textField(labelText, opts = {}) {
  const input = document.createElement("input");
  input.type = opts.type || "text";
  if (opts.value !== undefined) input.value = opts.value;
  if (opts.placeholder) input.placeholder = opts.placeholder;
  return field(labelText, input);
}
function numberField(labelText, opts = {}) {
  const input = document.createElement("input");
  input.type = "number"; input.step = opts.step || "any";
  if (opts.value !== undefined) input.value = opts.value;
  if (opts.placeholder) input.placeholder = opts.placeholder;
  return field(labelText, input);
}
function buildModalBody(nodes) {
  const wrap = document.createElement("div");
  wrap.style.display = "grid";
  wrap.style.gap = "12px";
  for (const n of [].concat(nodes)) wrap.append(n);
  return wrap;
}
function openModal({ title, body, confirmLabel = "Confirm", danger = false, hideCancel = false, focusEl, onConfirm }) {
  return new Promise((resolve) => {
    const overlay = $("modal-overlay"), titleEl = $("modal-title"), bodyEl = $("modal-body");
    const confirmBtn = $("modal-confirm"), cancelBtn = $("modal-cancel");
    titleEl.textContent = title;
    bodyEl.replaceChildren(body);
    confirmBtn.textContent = confirmLabel;
    confirmBtn.className = danger ? "danger" : "";
    cancelBtn.hidden = hideCancel;
    overlay.hidden = false;
    document.body.classList.add("modal-open");
    const finish = (value) => {
      overlay.hidden = true;
      document.body.classList.remove("modal-open");
      confirmBtn.removeEventListener("click", handleConfirm);
      cancelBtn.removeEventListener("click", handleCancel);
      overlay.removeEventListener("mousedown", handleOverlay);
      document.removeEventListener("keydown", handleKey);
      resolve(value);
    };
    const handleConfirm = async () => {
      if (!onConfirm) { finish(true); return; }
      const result = await onConfirm();
      if (result === false) return; // validation failed; caller already showed the error, keep modal open
      finish(result === undefined ? true : result);
    };
    const handleCancel = () => finish(null);
    const handleOverlay = (event) => { if (event.target === overlay) finish(null); };
    const handleKey = (event) => { if (event.key === "Escape") finish(null); };
    confirmBtn.addEventListener("click", handleConfirm);
    cancelBtn.addEventListener("click", handleCancel);
    overlay.addEventListener("mousedown", handleOverlay);
    document.addEventListener("keydown", handleKey);
    setTimeout(() => (focusEl || (hideCancel ? confirmBtn : cancelBtn)).focus(), 20);
  });
}
function confirmAction({ title, message, confirmLabel = "Confirm", danger = false }) {
  const body = el("p", "", message);
  return openModal({ title, body, confirmLabel, danger }).then((value) => value === true);
}
function notify(message, { title = "Notice", danger = false } = {}) {
  const body = el("p", "", message);
  return openModal({ title, body, confirmLabel: "OK", danger, hideCancel: true });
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
function renderMedicines() {
  const root = $("people"); root.replaceChildren();
  renderReminderSummary();
  if (!state.people.length) { root.append(el("p","muted","No family members added yet.")); return; }
  for (const person of state.people) {
    const assigned = state.medicines.filter(m=>m.person_id===person.id);
    const card = el("details","person member-card");
    const heading = el("summary","member-heading");
    heading.append(el("div","",person.display_name),el("span","muted",person.relationship||"Family member"),
      el("span","member-count",`${assigned.length} medicine${assigned.length===1?"":"s"} · ${person.has_pin?"PIN set":"PIN needed"}`));
    card.append(heading);
    const content=el("div","member-medicine-list");
    const editMemberButton=el("button","secondary","Edit member");
    editMemberButton.type="button";editMemberButton.addEventListener("click",()=>editMember(person));
    const tools=el("div","member-tools");tools.append(editMemberButton);content.append(tools);
    if(!assigned.length)content.append(el("p","muted","No medicines added for this member yet."));
    for(const item of assigned){
      const result=assessMedicine(item),days=result.daysRemaining;
      const medicine=el("article","member-medicine compact-medicine");
      const details=el("div","medicine-title");details.append(el("h3","",item.name),el("p","muted",item.strength||""));
      const stock=el("div",`stock ${result.refillLevel==="out"?"urgent":result.refillLevel==="soon"?"soon":"good"}`);
      stock.append(el("strong","",`${Number(item.available_tablets)} tablets`),el("small","",days===null?"Check schedule":`${days.toFixed(1)} days left`));
      let times=[];try{times=JSON.parse(item.dose_schedule_json||"[]")}catch{}
      const schedule=el("small","muted",times.length?times.join(" · "):"Dose times not set");
      const actions=el("div","medicine-actions");
      for(const [label,cls,fn] of [["Edit","secondary",()=>openMedicineForm(item)],["Adjust stock","secondary",()=>adjustStock(item)],["Archive","danger",()=>archiveMedicine(item)]]){
        const button=el("button",cls,label);button.type="button";button.addEventListener("click",fn);actions.append(button);
      }
      medicine.append(details,stock,schedule,actions);
      if(result.expiryLevel==="expired")medicine.append(el("small","urgent","Expired — check with pharmacist before use"));
      else if(result.expiryLevel==="soon")medicine.append(el("small","soon",result.expiryDays===0?"Expires today":`Expires in ${result.expiryDays} day(s)`));
      content.append(medicine);
    }
    card.append(content);root.append(card);
  }
  $("medicine-list").replaceChildren();
}
async function editMember(person){
  const name=textField("Family member name",{value:person.display_name});
  const relationship=textField("Relationship",{value:person.relationship||"",placeholder:"Optional"});
  const pin=textField("Set or change 6-digit personal PIN",{type:"password",placeholder:"Leave blank to keep the current PIN"});
  pin.input.inputMode="numeric";pin.input.maxLength=6;pin.input.autocomplete="new-password";
  const confirm=textField("Confirm new PIN",{type:"password",placeholder:"Only needed when setting a new PIN"});
  confirm.input.inputMode="numeric";confirm.input.maxLength=6;confirm.input.autocomplete="new-password";
  const note=el("p","muted","The PIN is saved securely and is not shown again. Changing it disconnects the member's previously paired phone.");
  const error=el("p","error");
  const result=await openModal({title:"Edit family member",body:buildModalBody([name.wrap,relationship.wrap,pin.wrap,confirm.wrap,note,error]),confirmLabel:"Save changes",onConfirm:()=>{
    if(!name.input.value.trim()){error.textContent="Enter a member name.";return false;}
    if(pin.input.value&&!/^\d{6}$/.test(pin.input.value)){error.textContent="Enter exactly 6 digits.";return false;}
    if(pin.input.value!==confirm.input.value){error.textContent="PINs do not match.";return false;}
    return {display_name:name.input.value.trim(),relationship:relationship.input.value.trim(),pin:pin.input.value};
  }});
  if(!result)return;
  try{await api(`/api/families/${state.familyId}/people/${person.id}`,{method:"PUT",body:JSON.stringify(result)});await refreshData();}
  catch(e){await notify(e.message,{title:"Could not update family member",danger:true});}
}

function fillPeople(selected = "") {
  const select=$("medicine-person"); select.replaceChildren();
  for (const p of state.people) { const option=el("option","",p.display_name); option.value=p.id; option.selected=p.id===selected; select.append(option); }
}
function renderDoseTimeFields(count,values=[]){
  const root=$("dose-time-fields");root.replaceChildren();
  const n=Math.max(1,Math.min(6,Number(count)||1));
  for(let i=0;i<n;i++){const label=document.createElement("label");label.textContent=n===1?"Medicine time":`Dose ${i+1} time`;const input=document.createElement("input");input.type="time";input.required=true;input.value=values[i]||"";label.append(input);root.append(label);}
}
$("doses-per-day").addEventListener("change",()=>renderDoseTimeFields($("doses-per-day").value));
function openMedicineForm(item = null) {
  state.editingId=item?.id || null; $("medicine-form").reset(); fillPeople(item?.person_id || state.people[0]?.id || "");
  $("medicine-form-title").textContent=item ? "Edit medicine" : "Add medicine";
  $("medicine-stock-field").hidden=!!item;
  $("medicine-name").value=item?.name || ""; $("medicine-strength").value=item?.strength || "";
  $("tablets-per-sheet").value=item?.tablets_per_sheet ?? 10; $("tablets-per-dose").value=item?.tablets_per_dose ?? 1;
  $("doses-per-day").value=item?.doses_per_day ?? 1; $("available-tablets").value=item?.available_tablets ?? 0;
  let schedule=[];try{schedule=JSON.parse(item?.dose_schedule_json||"[]")}catch{} renderDoseTimeFields($("doses-per-day").value,schedule);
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
  setActiveTab("medicines");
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
  const doseTimes=[...$("dose-time-fields").querySelectorAll("input[type=time]")].map(input=>input.value);
  if(doseTimes.some(v=>!v)||new Set(doseTimes).size!==doseTimes.length){$("medicine-error").textContent="Enter a different time for every daily dose.";return;}
  const payload={person_id:$("medicine-person").value,name:$("medicine-name").value.trim(),strength:$("medicine-strength").value.trim(),tablets_per_sheet:Number($("tablets-per-sheet").value),tablets_per_dose:Number($("tablets-per-dose").value),doses_per_day:Number($("doses-per-day").value),dose_schedule_json:JSON.stringify(doseTimes),available_tablets:Number($("available-tablets").value),refill_alert_days:Number($("refill-days").value),expiry_date:$("expiry-date").value||null,instructions:$("instructions").value.trim()};
  try{await api(`/api/families/${state.familyId}/medicines${state.editingId?`/${state.editingId}`:""}`,{method:state.editingId?"PUT":"POST",body:JSON.stringify(payload)});closeMedicineForm();await refreshData();}
  catch(error){$("medicine-error").textContent=error.message;}
});
async function adjustStock(item){
  const deltaField = textField(`Change in tablets (current stock: ${item.available_tablets})`, { placeholder: "e.g. 10 to add, -2 to remove" });
  // A number input invokes Android numeric keypad layouts that may omit the minus key.
  // Use a text keyboard here so signed stock adjustments can be entered on mobile.
  deltaField.input.inputMode = "text";
  deltaField.input.autocomplete = "off";
  const noteField = textField("Reason for this change", { placeholder: "e.g. Counted sheet, pharmacist correction" });
  const errorEl = el("p","error");
  const body = buildModalBody([deltaField.wrap, noteField.wrap, errorEl]);
  const result = await openModal({
    title: `Adjust stock · ${item.name}`, body, confirmLabel: "Save change", focusEl: deltaField.input,
    onConfirm: () => {
      const delta = Number(deltaField.input.value);
      if (deltaField.input.value === "" || !Number.isFinite(delta) || delta === 0) { errorEl.textContent = "Enter a non-zero number."; return false; }
      const note = noteField.input.value.trim();
      if (!note) { errorEl.textContent = "Enter a reason for this change."; return false; }
      return { delta, note };
    }
  });
  if (!result) return;
  try{await api(`/api/families/${state.familyId}/medicines/${item.id}/stock`,{method:"POST",body:JSON.stringify({tablets_delta:result.delta,note:result.note})});await refreshData();}
  catch(error){await notify(error.message, { title: "Could not save stock change", danger: true });}
}
async function archiveMedicine(item){
  const confirmed = await confirmAction({ title: "Archive medicine", message: `Archive ${item.name}? Its stock history will be retained.`, confirmLabel: "Archive", danger: true });
  if (!confirmed) return;
  try{await api(`/api/families/${state.familyId}/medicines/${item.id}`,{method:"DELETE"});await refreshData();}
  catch(error){await notify(error.message, { title: "Could not archive medicine", danger: true });}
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
  $("refill-badge").textContent=pending||""; $("refill-badge").hidden=!pending;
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
  const confirmed = await confirmAction({ title: "Confirm refill request update", message: `Are you sure you want to ${label} for ${request.medicine_name}?`, confirmLabel: status==="ordered" ? "Mark ordered" : "Dismiss" });
  if (!confirmed) return;
  try{await api(`/api/families/${state.familyId}/refill-requests/${request.id}/status`,{method:"POST",body:JSON.stringify({status})});await refreshRefillRequests();}
  catch(error){await notify(error.message, { title: "Could not update request", danger: true });}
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
  const tabletsFieldObj = numberField(`Actual tablets received for ${p.medicine_name}`, { value: expected });
  const expiryFieldObj = textField("Expiry date (optional — leave blank to keep the current one)", { type: "date" });
  const errorEl = el("p","error");
  const body = buildModalBody([tabletsFieldObj.wrap, expiryFieldObj.wrap, errorEl]);
  const result = await openModal({
    title: "Confirm receipt", body, confirmLabel: "Mark received", focusEl: tabletsFieldObj.input,
    onConfirm: () => {
      const tablets = Number(tabletsFieldObj.input.value);
      if (tabletsFieldObj.input.value === "" || !Number.isFinite(tablets) || tablets <= 0) { errorEl.textContent = "Enter a positive number of tablets received."; return false; }
      return { tablets, expiry: expiryFieldObj.input.value || null };
    }
  });
  if (!result) return;
  try{await api(`/api/families/${state.familyId}/purchases/${p.id}/receive`,{method:"POST",body:JSON.stringify({tablets_received:result.tablets,expiry_date:result.expiry})});await refreshData();}
  catch(error){await notify(error.message, { title: "Could not confirm receipt", danger: true });}
}
async function cancelPurchase(p){
  const confirmed = await confirmAction({ title: "Cancel order", message: `Cancel the order for ${p.medicine_name}? Available stock will not change.`, confirmLabel: "Cancel order", danger: true });
  if (!confirmed) return;
  try{await api(`/api/families/${state.familyId}/purchases/${p.id}/cancel`,{method:"POST"});await refreshPurchases();}
  catch(error){await notify(error.message, { title: "Could not cancel order", danger: true });}
}

if(state.token)loadDashboard().catch(error=>{state.token=null;sessionStorage.removeItem("mm-session");setConnection("Sign in required");$("login-error").textContent=error.message;});

async function refreshDevices() {
  if (!state.familyId) return;
  const data = await api(`/api/families/${state.familyId}/devices`);
  const root = $("device-list"); root.replaceChildren();
  for (const device of data.devices || []) {
    const row = el("article", "purchase");
    const details = el("div");
    details.append(el("strong", "", device.person_name ? `${device.person_name} · ${device.label}` : device.label));
    details.append(el("p", "muted", `Created ${new Date(device.created_at + "Z").toLocaleDateString()} · Last sync: ${device.last_seen_at ? new Date(device.last_seen_at + "Z").toLocaleString() : "Never"}`));
    if (device.revoked_at) row.append(details, el("span", "purchase-status cancelled", "REVOKED"));
    else {
      const stateLabel = device.paired_at ? "PAIRED" : device.pairing_pending ? "WAITING FOR PAIRING" : "PAIRING EXPIRED";
      row.append(details, el("span", "purchase-status received", stateLabel));
      const revoke = el("button", "danger", "Revoke access"); revoke.type = "button";
      revoke.addEventListener("click", async () => {
        const confirmed = await confirmAction({ title: "Revoke device", message: `Revoke widget access for ${device.label}?`, confirmLabel: "Revoke access", danger: true });
        if (!confirmed) return;
        try { await api(`/api/families/${state.familyId}/devices/${device.id}/revoke`, { method: "POST" }); await refreshDevices(); }
        catch (error) { await notify(error.message, { title: "Could not revoke device", danger: true }); }
      });
      const actions = el("div", "purchase-actions"); actions.append(revoke);
      row.append(actions);
    }
    root.append(row);
  }
  if (!(data.devices || []).length) root.append(el("p", "muted", "No family member phones are connected yet."));
}
// Member phones pair directly with the six-digit PIN set in Edit member.
