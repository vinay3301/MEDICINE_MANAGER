const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const fail = (message, status = 400) => json({ error: message }, status);
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomId = () => crypto.randomUUID();
async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function passwordHash(value, pepper, salt = crypto.randomUUID()) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(value + pepper), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 310000, hash: "SHA-256" }, key, 256);
  return `pbkdf2-sha256:310000:${salt}:${hex(bits)}`;
}
async function verifyPin(pin, stored, pepper) {
  const [scheme, rounds, salt, expected] = String(stored || "").split(":");
  if (scheme !== "pbkdf2-sha256" || Number(rounds) !== 310000 || !salt || !expected) return false;
  const actual = (await passwordHash(pin, pepper, salt)).split(":")[3];
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}
function cors(request, env) {
  const origin = request.headers.get("Origin");
  return origin && origin === env.APP_ORIGIN ? {
    "access-control-allow-origin": env.APP_ORIGIN,
    "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "vary": "Origin"
  } : {};
}
function withCors(response, request, env) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(cors(request, env))) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}
async function authenticate(request, env) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || token.length !== 64) return null;
  return await env.DB.prepare("SELECT u.id,s.id AS session_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND u.is_active=1")
    .bind(await sha256(token)).first();
}
async function roleFor(env, userId, familyId) {
  const row = await env.DB.prepare("SELECT role FROM family_user_access WHERE user_id=? AND family_id=?").bind(userId, familyId).first();
  return row?.role || null;
}
async function bootstrap(request, env) {
  if (!env.BOOTSTRAP_KEY || !env.PIN_PEPPER) return fail("Initial setup secrets are not configured.", 404);
  const supplied = request.headers.get("X-Bootstrap-Key");
  if (!supplied || supplied.length > 256 || await sha256(supplied) !== await sha256(env.BOOTSTRAP_KEY)) return fail("Invalid setup key.", 401);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  if (Number(count?.n || 0)) return fail("Initial setup has already been completed.", 409);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.familyName !== "string" || typeof body.adminPin !== "string") return fail("Family name and 4-digit administrator PIN are required.");
  const familyName = body.familyName.trim();
  if (!familyName || familyName.length > 100 || !/^\d{4}$/.test(body.adminPin)) return fail("Enter a family name and a 4-digit PIN.");
  const familyId = randomId(), userId = randomId(), personId = randomId();
  const pinHash = await passwordHash(body.adminPin, env.PIN_PEPPER);
  const legacyHash = await passwordHash(randomId(), env.PIN_PEPPER);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO families (id,name) VALUES (?,?)").bind(familyId, familyName),
    env.DB.prepare("INSERT INTO users (id,email,password_hash,pin_hash) VALUES (?,?,?,?)").bind(userId, `admin+${userId}@local.invalid`, legacyHash, pinHash),
    env.DB.prepare("INSERT INTO family_user_access (family_id,user_id,role) VALUES (?,?,'admin')").bind(familyId, userId),
    env.DB.prepare("INSERT INTO family_people (id,family_id,display_name,relationship) VALUES (?,?,?,?)").bind(personId, familyId, "Father", "Father")
  ]);
  return json({ success: true }, 201);
}
async function login(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.pin !== "string" || !/^\d{4}$/.test(body.pin)) return fail("Enter your 4-digit PIN.");
  const attempts = await env.DB.prepare("SELECT failed_count,locked_until FROM pin_login_attempts WHERE id=1").first();
  if (attempts?.locked_until && Date.parse(attempts.locked_until) > Date.now()) return fail("Too many incorrect attempts. Try again after the temporary lockout.", 429);
  const user = await env.DB.prepare("SELECT id,pin_hash FROM users WHERE is_active=1 AND pin_hash IS NOT NULL ORDER BY created_at LIMIT 1").first();
  if (!user || !(await verifyPin(body.pin, user.pin_hash, env.PIN_PEPPER))) {
    const failures = Number(attempts?.failed_count || 0) + 1;
    const locked = failures >= 5 ? new Date(Date.now() + 900000).toISOString() : null;
    await env.DB.prepare("INSERT INTO pin_login_attempts(id,failed_count,locked_until,updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET failed_count=excluded.failed_count,locked_until=excluded.locked_until,updated_at=excluded.updated_at")
      .bind(failures, locked, new Date().toISOString()).run();
    return fail(locked ? "Too many incorrect attempts. Sign-in is locked for 15 minutes." : "Incorrect PIN.", 401);
  }
  await env.DB.prepare("DELETE FROM pin_login_attempts WHERE id=1").run();
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hours = Math.max(1, Math.min(720, Number(env.SESSION_TTL_HOURS || 168)));
  const expires = new Date(Date.now() + hours * 3600000).toISOString();
  await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(randomId(), user.id, await sha256(token), expires).run();
  return json({ token, expiresAt: expires });
}
function validNumber(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
function validateMedicine(body) {
  if (!body || typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160) return "Medicine name is required (maximum 160 characters).";
  if (body.strength != null && String(body.strength).length > 80) return "Strength is too long.";
  for (const [key, label, min, max] of [
    ["tablets_per_sheet","Tablets per sheet",0.01,10000],
    ["tablets_per_dose","Tablets per dose",0.01,1000],
    ["doses_per_day","Doses per day",0.01,24],
    ["refill_alert_days","Refill alert days",0,90]
  ]) if (validNumber(body[key], min, max) === null) return `${label} is invalid.`;
  if (body.available_tablets !== undefined && validNumber(body.available_tablets, 0, 1000000) === null) return "Available tablets must be zero or more.";
  if (body.expiry_date && !/^\d{4}-\d{2}-\d{2}$/.test(body.expiry_date)) return "Expiry date must be a valid date.";
  if (body.instructions != null && String(body.instructions).length > 1000) return "Instructions are too long.";
  if (body.dose_schedule_json != null && (typeof body.dose_schedule_json !== "string" || body.dose_schedule_json.length > 2000)) return "Schedule is invalid.";
  return null;
}
async function api(request, env, url) {
  const user = await authenticate(request, env);
  if (!user) return fail("Authentication required.", 401);
  if (url.pathname === "/api/logout" && request.method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE id=?").bind(user.session_id).run();
    return json({ success: true });
  }
  if (url.pathname === "/api/me" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT f.id,f.name,a.role FROM family_user_access a JOIN families f ON f.id=a.family_id WHERE a.user_id=?").bind(user.id).all();
    return json({ user: { id: user.id }, families: rows.results || [] });
  }
  const match = url.pathname.match(/^\/api\/families\/([0-9a-f-]+)\/(people|medicines)(?:\/([0-9a-f-]+)\/(stock))?$/i);
  if (!match) return fail("Not found.", 404);
  const [, familyId, resource, medicineId, subresource] = match;
  const role = await roleFor(env, user.id, familyId);
  if (!role) return fail("Family not found.", 404);
  if (request.method !== "GET" && role !== "admin") return fail("Viewer access is read-only.", 403);
  if (resource === "people" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT id,display_name,relationship,is_active FROM family_people WHERE family_id=? AND is_active=1 ORDER BY display_name").bind(familyId).all();
    return json({ people: rows.results || [] });
  }
  if (resource !== "medicines") return fail("Not found.", 404);
  if (request.method === "GET" && !medicineId) {
    const rows = await env.DB.prepare("SELECT m.id,m.person_id,p.display_name AS person_name,m.name,m.strength,m.tablets_per_sheet,m.tablets_per_dose,m.doses_per_day,m.dose_schedule_json,m.available_tablets,m.refill_alert_days,m.expiry_date,m.instructions FROM medicines m JOIN family_people p ON p.id=m.person_id AND p.family_id=m.family_id WHERE m.family_id=? AND m.is_active=1 ORDER BY p.display_name,m.name").bind(familyId).all();
    return json({ medicines: rows.results || [] });
  }
  if (request.method === "POST" && !medicineId) {
    const body = await request.json().catch(() => null);
    const error = validateMedicine(body);
    if (error) return fail(error);
    const person = await env.DB.prepare("SELECT id FROM family_people WHERE id=? AND family_id=? AND is_active=1").bind(body.person_id, familyId).first();
    if (!person) return fail("Choose a valid family member.");
    const id = randomId(), stock = Number(body.available_tablets || 0);
    const statements = [env.DB.prepare("INSERT INTO medicines(id,family_id,person_id,name,strength,tablets_per_sheet,tablets_per_dose,doses_per_day,dose_schedule_json,available_tablets,refill_alert_days,expiry_date,instructions) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id,familyId,body.person_id,body.name.trim(),body.strength || null,Number(body.tablets_per_sheet),Number(body.tablets_per_dose),Number(body.doses_per_day),body.dose_schedule_json || "[]",stock,Number(body.refill_alert_days),body.expiry_date || null,body.instructions || null)];
    if (stock > 0) statements.push(env.DB.prepare("INSERT INTO stock_movements(id,family_id,medicine_id,movement_type,tablets_delta,note,created_by) VALUES(?,?,?,'correction',?,?,?)").bind(randomId(),familyId,id,stock,"Opening stock",user.id));
    await env.DB.batch(statements);
    return json({ success: true, id }, 201);
  }
  if (medicineId && subresource === "stock" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    const delta = validNumber(body?.tablets_delta, -1000000, 1000000);
    if (delta === null || delta === 0 || typeof body.note !== "string" || !body.note.trim() || body.note.length > 250) return fail("Enter a non-zero stock change and a short reason.");
    const medicine = await env.DB.prepare("SELECT available_tablets FROM medicines WHERE id=? AND family_id=? AND is_active=1").bind(medicineId,familyId).first();
    if (!medicine) return fail("Medicine not found.",404);
    const next = Number(medicine.available_tablets) + delta;
    if (next < 0) return fail("Stock cannot become negative.");
    await env.DB.batch([
      env.DB.prepare("UPDATE medicines SET available_tablets=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=?").bind(next,medicineId,familyId),
      env.DB.prepare("INSERT INTO stock_movements(id,family_id,medicine_id,movement_type,tablets_delta,note,created_by) VALUES(?,?,?,'correction',?,?,?)").bind(randomId(),familyId,medicineId,delta,body.note.trim(),user.id)
    ]);
    return json({ success: true, available_tablets: next });
  }
  if (medicineId && request.method === "PUT") {
    const body = await request.json().catch(() => null);
    const error = validateMedicine(body);
    if (error) return fail(error);
    const person = await env.DB.prepare("SELECT id FROM family_people WHERE id=? AND family_id=? AND is_active=1").bind(body.person_id,familyId).first();
    if (!person) return fail("Choose a valid family member.");
    const result = await env.DB.prepare("UPDATE medicines SET person_id=?,name=?,strength=?,tablets_per_sheet=?,tablets_per_dose=?,doses_per_day=?,dose_schedule_json=?,refill_alert_days=?,expiry_date=?,instructions=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=? AND is_active=1")
      .bind(body.person_id,body.name.trim(),body.strength || null,Number(body.tablets_per_sheet),Number(body.tablets_per_dose),Number(body.doses_per_day),body.dose_schedule_json || "[]",Number(body.refill_alert_days),body.expiry_date || null,body.instructions || null,medicineId,familyId).run();
    if (!result.meta?.changes) return fail("Medicine not found.",404);
    return json({ success: true });
  }
  if (medicineId && request.method === "DELETE") {
    const result = await env.DB.prepare("UPDATE medicines SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=? AND is_active=1").bind(medicineId,familyId).run();
    if (!result.meta?.changes) return fail("Medicine not found.",404);
    return json({ success: true });
  }
  return fail("Method not allowed.",405);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return withCors(new Response(null,{status:204}),request,env);
    let response;
    try {
      if (url.pathname === "/health" && request.method === "GET") response = json({ok:true,service:"medicine-manager-api"});
      else if (url.pathname === "/api/setup" && request.method === "POST") response = await bootstrap(request,env);
      else if (url.pathname === "/api/login" && request.method === "POST") response = await login(request,env);
      else if (url.pathname.startsWith("/api/")) response = await api(request,env,url);
      else response = fail("Not found.",404);
    } catch (error) {
      console.error("Request failed",error);
      response = fail("Internal server error.",500);
    }
    return withCors(response,request,env);
  }
};
