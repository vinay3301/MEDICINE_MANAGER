const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const fail = (message, status = 400) => json({ error: message }, status);
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomId = () => crypto.randomUUID();
async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function pinLookupHash(pin, pepper) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(pin)));
}
export const PBKDF2_ITERATIONS = 100000;
export async function passwordHash(value, pepper, salt = crypto.randomUUID(), iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(value + pepper), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations, hash: "SHA-256" }, key, 256);
  return `pbkdf2-sha256:${iterations}:${salt}:${hex(bits)}`;
}
export async function verifyPin(pin, stored, pepper) {
  const [scheme, rounds, salt, expected] = String(stored || "").split(":");
  const iterations = Number(rounds);
  // Workers rejects PBKDF2 iteration counts above 100,000. Reject unsupported
  // legacy hashes safely instead of throwing during sign-in.
  if (scheme !== "pbkdf2-sha256" || !Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS || !salt || !expected) return false;
  const actual = (await passwordHash(pin, pepper, salt, iterations)).split(":")[3];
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
export function extractBearerToken(request) {
  return request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || null;
}
async function authenticate(request, env) {
  const token = extractBearerToken(request);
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
  const lookupHash = await pinLookupHash(body.adminPin, env.PIN_PEPPER);
  const legacyHash = await passwordHash(randomId(), env.PIN_PEPPER);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO families (id,name) VALUES (?,?)").bind(familyId, familyName),
    env.DB.prepare("INSERT INTO users (id,email,password_hash,pin_hash,pin_lookup_hash) VALUES (?,?,?,?,?)").bind(userId, `admin+${userId}@local.invalid`, legacyHash, pinHash, lookupHash),
    env.DB.prepare("INSERT INTO family_user_access (family_id,user_id,role) VALUES (?,?,'admin')").bind(familyId, userId),
    env.DB.prepare("INSERT INTO family_people (id,family_id,display_name,relationship) VALUES (?,?,?,?)").bind(personId, familyId, "Father", "Father")
  ]);
  return json({ success: true }, 201);
}
async function register(request, env) {
  if (!env.PIN_PEPPER) return fail("Account registration is not configured.", 503);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.familyName !== "string" || typeof body.adminPin !== "string" || typeof body.memberName !== "string") return fail("Family name, administrator PIN and first family member name are required.");
  const familyName = body.familyName.trim(), memberName = body.memberName.trim();
  const relationship = typeof body.relationship === "string" ? body.relationship.trim() : "";
  if (!familyName || familyName.length > 100 || !memberName || memberName.length > 100 || relationship.length > 60 || !/^\d{4}$/.test(body.adminPin)) return fail("Enter a family name, member name and a valid 4-digit PIN.");
  const lookupHash = await pinLookupHash(body.adminPin, env.PIN_PEPPER);
  const existing = await env.DB.prepare("SELECT id FROM users WHERE pin_lookup_hash=? AND is_active=1").bind(lookupHash).first();
  if (existing) return fail("This PIN is already taken. Please choose a different PIN.", 409);
  const familyId = randomId(), userId = randomId(), personId = randomId();
  const pinHash = await passwordHash(body.adminPin, env.PIN_PEPPER);
  const legacyHash = await passwordHash(randomId(), env.PIN_PEPPER);
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO families(id,name) VALUES(?,?)").bind(familyId, familyName),
      env.DB.prepare("INSERT INTO users(id,email,password_hash,pin_hash,pin_lookup_hash) VALUES(?,?,?,?,?)").bind(userId, `admin+${userId}@local.invalid`, legacyHash, pinHash, lookupHash),
      env.DB.prepare("INSERT INTO family_user_access(family_id,user_id,role) VALUES(?,?,'admin')").bind(familyId, userId),
      env.DB.prepare("INSERT INTO family_people(id,family_id,display_name,relationship) VALUES(?,?,?,?)").bind(personId, familyId, memberName, relationship || null)
    ]);
  } catch (error) {
    if (/unique constraint|constraint failed/i.test(String(error?.message || error))) return fail("This PIN is already taken. Please choose a different PIN.", 409);
    throw error;
  }
  return json({ success: true }, 201);
}
async function login(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.pin !== "string" || !/^\d{4}$/.test(body.pin)) return fail("Enter your 4-digit PIN.");
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const throttleKey = await sha256(ip + env.PIN_PEPPER);
  const attempts = await env.DB.prepare("SELECT failed_count,locked_until FROM pin_login_throttles WHERE throttle_key=?").bind(throttleKey).first();
  if (attempts?.locked_until && Date.parse(attempts.locked_until) > Date.now()) return fail("Too many incorrect attempts. Try again after the temporary lockout.", 429);
  const lookupHash = await pinLookupHash(body.pin, env.PIN_PEPPER);
  const user = await env.DB.prepare("SELECT id FROM users WHERE is_active=1 AND pin_lookup_hash=?").bind(lookupHash).first();
  if (!user) {
    const failures = Number(attempts?.failed_count || 0) + 1;
    const locked = failures >= 5 ? new Date(Date.now() + 900000).toISOString() : null;
    await env.DB.prepare("INSERT INTO pin_login_throttles(throttle_key,failed_count,locked_until,updated_at) VALUES(?,?,?,?) ON CONFLICT(throttle_key) DO UPDATE SET failed_count=excluded.failed_count,locked_until=excluded.locked_until,updated_at=excluded.updated_at")
      .bind(throttleKey, failures, locked, new Date().toISOString()).run();
    return fail(locked ? "Too many incorrect attempts. Sign-in is locked for 15 minutes." : "Incorrect PIN.", 401);
  }
  await env.DB.prepare("DELETE FROM pin_login_throttles WHERE throttle_key=?").bind(throttleKey).run();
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
export function validDoseSchedule(dosesPerDay, schedule) {
  const count = Number(dosesPerDay);
  if (!Number.isInteger(count) || count < 1 || count > 6 || !Array.isArray(schedule) || schedule.length !== count) return false;
  return schedule.every((time) => typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) && new Set(schedule).size === schedule.length;
}
function validateMedicine(body) {
  if (!body || typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160) return "Medicine name is required (maximum 160 characters).";
  if (body.strength != null && String(body.strength).length > 80) return "Strength is too long.";
  for (const [key, label, min, max] of [
    ["tablets_per_sheet","Tablets per sheet",0.01,10000],
    ["tablets_per_dose","Tablets per dose",0.01,1000],
    ["doses_per_day","Doses per day",1,6],
    ["refill_alert_days","Refill alert days",0,90]
  ]) if (validNumber(body[key], min, max) === null) return label + " is invalid.";
  if (!Number.isInteger(Number(body.doses_per_day))) return "Doses per day must be a whole number.";
  let schedule = [];
  try { schedule = JSON.parse(body.dose_schedule_json || "[]"); } catch { return "Medicine times are invalid."; }
  if (!validDoseSchedule(body.doses_per_day, schedule)) return "Enter one distinct medicine time for each daily dose.";
  if (body.available_tablets !== undefined && validNumber(body.available_tablets, 0, 1000000) === null) return "Available tablets must be zero or more.";
  if (body.expiry_date && !/^\d{4}-\d{2}-\d{2}$/.test(body.expiry_date)) return "Expiry date must be a valid date.";
  if (body.instructions != null && String(body.instructions).length > 1000) return "Instructions are too long.";
  return null;
}
async function memberPair(request, env) {
  if (!env.PIN_PEPPER) return fail("Family PIN access is not configured.", 503);
  const body = await request.json().catch(() => null);
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  const label = typeof body?.label === "string" ? body.label.trim() : "Android phone";
  if (!/^\d{6}$/.test(pin)) return fail("Enter the member's 6-digit personal PIN.");
  if (!label || label.length > 80) return fail("Enter a valid device name.");
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const throttleKey = await sha256("member-pin:" + ip + env.PIN_PEPPER);
  const attempts = await env.DB.prepare("SELECT failed_count,locked_until FROM device_pairing_throttles WHERE throttle_key=?").bind(throttleKey).first();
  if (attempts?.locked_until && Date.parse(attempts.locked_until) > Date.now()) return fail("Too many incorrect attempts. Try again after 15 minutes.", 429);
  const lookupHash = await pinLookupHash(pin, env.PIN_PEPPER);
  const matches = await env.DB.prepare("SELECT id,family_id,display_name,pin_hash FROM family_people WHERE pin_lookup_hash=? AND is_active=1").bind(lookupHash).all();
  const person = (matches.results || []).length === 1 ? matches.results[0] : null;
  const valid = person && await verifyPin(pin, person.pin_hash, env.PIN_PEPPER);
  if (!valid) {
    const failures = Number(attempts?.failed_count || 0) + 1;
    const locked = failures >= 5 ? new Date(Date.now() + 900000).toISOString() : null;
    await env.DB.prepare("INSERT INTO device_pairing_throttles(throttle_key,failed_count,locked_until,updated_at) VALUES(?,?,?,?) ON CONFLICT(throttle_key) DO UPDATE SET failed_count=excluded.failed_count,locked_until=excluded.locked_until,updated_at=excluded.updated_at")
      .bind(throttleKey, failures, locked, new Date().toISOString()).run();
    return fail(locked ? "Too many incorrect attempts. Sign-in is locked for 15 minutes." : "Incorrect personal PIN.", 401);
  }
  await env.DB.prepare("DELETE FROM device_pairing_throttles WHERE throttle_key=?").bind(throttleKey).run();
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const id = randomId();
  await env.DB.prepare("INSERT INTO read_only_devices(id,family_id,person_id,label,token_hash,paired_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)")
    .bind(id, person.family_id, person.id, label, await sha256(token)).run();
  return json({ token, paired: true, person: { id: person.id, display_name: person.display_name } }, 201);
}
async function deviceSnapshot(request, env) {
  const token = extractBearerToken(request);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return fail("Device authorisation required.", 401);
  const device = await env.DB.prepare("SELECT id,family_id,person_id FROM read_only_devices WHERE token_hash=? AND revoked_at IS NULL").bind(await sha256(token)).first();
  if (!device || !device.person_id) return fail("This device access has been revoked or is invalid.", 401);
  await env.DB.prepare("UPDATE read_only_devices SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?").bind(device.id).run();
  const rows = await env.DB.prepare("SELECT m.id,m.person_id,p.display_name AS person_name,m.name,m.strength,m.tablets_per_dose,m.doses_per_day,m.dose_schedule_json,m.available_tablets,m.refill_alert_days,m.expiry_date FROM medicines m JOIN family_people p ON p.id=m.person_id AND p.family_id=m.family_id WHERE m.family_id=? AND m.person_id=? AND m.is_active=1 AND p.is_active=1 ORDER BY CASE WHEN m.available_tablets<=0 OR (m.expiry_date IS NOT NULL AND m.expiry_date<date('now')) OR (m.available_tablets/(m.tablets_per_dose*m.doses_per_day))<=m.refill_alert_days THEN 0 ELSE 1 END,p.display_name,m.name").bind(device.family_id,device.person_id).all();
  const people = await env.DB.prepare("SELECT id,display_name FROM family_people WHERE id=? AND family_id=? AND is_active=1").bind(device.person_id,device.family_id).all();
  return json({ family_id: device.family_id, medicines: rows.results || [], people: people.results || [], synced_at: new Date().toISOString() });
}
async function deviceHistory(request, env) {
  const token = extractBearerToken(request);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return fail("Device authorisation required.", 401);
  const device = await env.DB.prepare("SELECT id,family_id,person_id FROM read_only_devices WHERE token_hash=? AND revoked_at IS NULL").bind(await sha256(token)).first();
  if (!device || !device.person_id) return fail("This device is not linked to a family member.", 401);
  const rows = await env.DB.prepare("SELECT l.id,l.medicine_id,m.name AS medicine_name,l.scheduled_date,l.scheduled_time,l.tablets_scheduled,l.tablets_deducted,l.status,l.created_at FROM medicine_dose_logs l JOIN medicines m ON m.id=l.medicine_id WHERE l.family_id=? AND l.person_id=? ORDER BY l.scheduled_date DESC,l.scheduled_time DESC LIMIT 100")
    .bind(device.family_id,device.person_id).all();
  return json({ history: rows.results || [] });
}
async function deviceRefillRequest(request, env) {
  const token = extractBearerToken(request);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return fail("Device authorisation required.", 401);
  const device = await env.DB.prepare("SELECT id,family_id,person_id FROM read_only_devices WHERE token_hash=? AND revoked_at IS NULL").bind(await sha256(token)).first();
  if (!device || !device.person_id) return fail("This device access has been revoked or is invalid.", 401);
  const body = await request.json().catch(() => null);
  const medicineId = typeof body?.medicine_id === "string" ? body.medicine_id : "";
  if (!medicineId || medicineId.length > 80) return fail("Choose a valid medicine.");
  const medicine = await env.DB.prepare("SELECT id,person_id FROM medicines WHERE id=? AND family_id=? AND person_id=? AND is_active=1").bind(medicineId,device.family_id,device.person_id).first();
  if (!medicine) return fail("Medicine not found in this family.",404);
  const id = randomId();
  const inserted = await env.DB.prepare("INSERT OR IGNORE INTO medicine_refill_requests(id,family_id,person_id,medicine_id,device_id) VALUES(?,?,?,?,?)")
    .bind(id,device.family_id,medicine.person_id,medicine.id,device.id).run();
  if (!inserted.meta?.changes) {
    const existing = await env.DB.prepare("SELECT id,status,requested_at FROM medicine_refill_requests WHERE family_id=? AND medicine_id=? AND status='pending'").bind(device.family_id,medicine.id).first();
    if (existing) return json({ success:true, already_pending:true, request:existing });
    return fail("The refill request could not be saved. Please try again.",409);
  }
  return json({ success:true, already_pending:false, request:{id,status:"pending"} },201);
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
  const personPinMatch = url.pathname.match(/^\/api\/families\/([0-9a-f-]+)\/people\/([0-9a-f-]+)\/pin$/i);
  if (personPinMatch && request.method === "POST") {
    const [, familyId, personId] = personPinMatch;
    if (await roleFor(env,user.id,familyId) !== "admin") return fail("Administrator access required.",403);
    const body = await request.json().catch(() => null);
    const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
    if (!/^\d{6}$/.test(pin)) return fail("Enter a 6-digit personal PIN.");
    const lookupHash = await pinLookupHash(pin,env.PIN_PEPPER);
    const duplicate = await env.DB.prepare("SELECT id FROM family_people WHERE pin_lookup_hash=? AND id<>? AND is_active=1").bind(lookupHash,personId).first();
    if (duplicate) return fail("That PIN is already used by another family member.",409);
    const person = await env.DB.prepare("SELECT id FROM family_people WHERE id=? AND family_id=? AND is_active=1").bind(personId,familyId).first();
    if (!person) return fail("Family member not found.",404);
    if (!env.PIN_PEPPER) return fail("Family PIN access is not configured.",503);
    await env.DB.batch([
      env.DB.prepare("UPDATE family_people SET pin_hash=?,pin_lookup_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=?").bind(await passwordHash(pin,env.PIN_PEPPER),lookupHash,personId,familyId),
      env.DB.prepare("UPDATE read_only_devices SET revoked_at=CURRENT_TIMESTAMP WHERE person_id=? AND revoked_at IS NULL").bind(personId)
    ]);
    return json({success:true});
  }
  const personEditMatch = url.pathname.match(/^\/api\/families\/([0-9a-f-]+)\/people\/([0-9a-f-]+)$/i);
  if (personEditMatch && request.method === "PUT") {
    const [, familyId, personId] = personEditMatch;
    if (await roleFor(env,user.id,familyId) !== "admin") return fail("Administrator access required.",403);
    const body = await request.json().catch(() => null);
    const displayName = typeof body?.display_name === "string" ? body.display_name.trim() : "";
    const relationship = typeof body?.relationship === "string" ? body.relationship.trim() : "";
    const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
    if (!displayName || displayName.length > 100 || relationship.length > 60) return fail("Enter a valid member name and relationship.");
    const person = await env.DB.prepare("SELECT id FROM family_people WHERE id=? AND family_id=? AND is_active=1").bind(personId,familyId).first();
    if (!person) return fail("Family member not found.",404);
    if (pin) {
      if (!/^\d{6}$/.test(pin)) return fail("Enter a 6-digit personal PIN.");
      if (!env.PIN_PEPPER) return fail("Family PIN access is not configured.",503);
      const lookupHash = await pinLookupHash(pin,env.PIN_PEPPER);
      const duplicate = await env.DB.prepare("SELECT id FROM family_people WHERE pin_lookup_hash=? AND id<>? AND is_active=1").bind(lookupHash,personId).first();
      if (duplicate) return fail("That PIN is already used by another family member.",409);
      await env.DB.batch([
        env.DB.prepare("UPDATE family_people SET display_name=?,relationship=?,pin_hash=?,pin_lookup_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=?").bind(displayName,relationship || null,await passwordHash(pin,env.PIN_PEPPER),lookupHash,personId,familyId),
        env.DB.prepare("UPDATE read_only_devices SET revoked_at=CURRENT_TIMESTAMP WHERE person_id=? AND revoked_at IS NULL").bind(personId)
      ]);
    } else {
      await env.DB.prepare("UPDATE family_people SET display_name=?,relationship=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=?").bind(displayName,relationship || null,personId,familyId).run();
    }
    return json({success:true});
  }
  const deviceMatch = url.pathname.match(new RegExp("^/api/families/([0-9a-f-]+)/devices(?:/([0-9a-f-]+)/revoke)?$", "i"));
  if (deviceMatch) {
    const [, familyId, deviceId] = deviceMatch;
    const role = await roleFor(env, user.id, familyId);
    if (role !== "admin") return fail("Administrator access required.", 403);
    if (request.method === "GET" && !deviceId) {
      const rows = await env.DB.prepare("SELECT d.id,d.label,d.person_id,p.display_name AS person_name,d.created_at,d.last_seen_at,d.revoked_at,d.paired_at FROM read_only_devices d LEFT JOIN family_people p ON p.id=d.person_id WHERE d.family_id=? ORDER BY d.created_at DESC").bind(familyId).all();
      return json({ devices: rows.results || [] });
    }
    if (request.method === "POST" && deviceId) {
      const result = await env.DB.prepare("UPDATE read_only_devices SET revoked_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=? AND revoked_at IS NULL").bind(deviceId,familyId).run();
      if (!result.meta?.changes) return fail("Active device not found.",404);
      return json({ success: true });
    }
    return fail("Method not allowed.",405);
  }
  const refillMatch = url.pathname.match(/^\/api\/families\/([0-9a-f-]+)\/refill-requests(?:\/([0-9a-f-]+)\/status)?$/i);
  if (refillMatch) {
    const [, familyId, requestId] = refillMatch;
    const role = await roleFor(env,user.id,familyId);
    if (role !== "admin") return fail("Administrator access required.",403);
    if (request.method === "GET" && !requestId) {
      const rows = await env.DB.prepare("SELECT r.id,r.status,r.requested_at,r.handled_at,m.id AS medicine_id,m.name AS medicine_name,m.strength,p.id AS person_id,p.display_name AS person_name,d.label AS device_label FROM medicine_refill_requests r JOIN medicines m ON m.id=r.medicine_id JOIN family_people p ON p.id=r.person_id JOIN read_only_devices d ON d.id=r.device_id WHERE r.family_id=? ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.requested_at DESC LIMIT 100").bind(familyId).all();
      return json({ requests:rows.results || [] });
    }
    if (request.method === "POST" && requestId) {
      const body = await request.json().catch(()=>null);
      const status = body?.status;
      if (!["ordered","dismissed"].includes(status)) return fail("Choose Ordered or Dismissed.");
      const result = await env.DB.prepare("UPDATE medicine_refill_requests SET status=?,handled_at=CURRENT_TIMESTAMP,handled_by=? WHERE id=? AND family_id=? AND status='pending'").bind(status,user.id,requestId,familyId).run();
      if (!result.meta?.changes) return fail("Pending refill request not found.",404);
      return json({ success:true,status });
    }
    return fail("Method not allowed.",405);
  }
  const purchaseMatch = url.pathname.match(/^\/api\/families\/([0-9a-f-]+)\/purchases(?:\/([0-9a-f-]+)\/(receive|cancel))?$/i);
  if (purchaseMatch) {
    const [, familyId, purchaseId, action] = purchaseMatch;
    const role = await roleFor(env, user.id, familyId);
    if (!role) return fail("Family not found.", 404);
    if (request.method !== "GET" && role !== "admin") return fail("Viewer access is read-only.", 403);
    if (request.method === "GET" && !purchaseId) {
      const rows = await env.DB.prepare("SELECT p.id,p.status,p.supplier,p.ordered_at,p.received_at,p.notes,pi.id AS item_id,pi.sheets,pi.tablets_received,pi.expiry_date,m.id AS medicine_id,m.name AS medicine_name,m.strength,m.tablets_per_sheet,fp.display_name AS person_name FROM purchases p JOIN purchase_items pi ON pi.purchase_id=p.id JOIN medicines m ON m.id=pi.medicine_id JOIN family_people fp ON fp.id=p.person_id WHERE p.family_id=? ORDER BY p.created_at DESC LIMIT 100").bind(familyId).all();
      return json({ purchases: rows.results || [] });
    }
    if (request.method === "POST" && !purchaseId) {
      const body = await request.json().catch(() => null);
      const sheets = validNumber(body?.sheets, 0.01, 10000);
      if (!body || sheets === null || typeof body.medicine_id !== "string" || typeof body.person_id !== "string") return fail("Choose a medicine and enter a valid number of sheets.");
      if (body.supplier != null && String(body.supplier).length > 120) return fail("Supplier name is too long.");
      if (body.notes != null && String(body.notes).length > 500) return fail("Notes are too long.");
      const medicine = await env.DB.prepare("SELECT id,person_id FROM medicines WHERE id=? AND family_id=? AND is_active=1").bind(body.medicine_id,familyId).first();
      if (!medicine || medicine.person_id !== body.person_id) return fail("Choose a medicine belonging to the selected family member.");
      const id = randomId(), itemId = randomId();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO purchases(id,family_id,person_id,supplier,ordered_at,status,notes,created_by) VALUES(?,?,?, ?,CURRENT_TIMESTAMP,'ordered',?,?)").bind(id,familyId,body.person_id,String(body.supplier || "").trim() || null,String(body.notes || "").trim() || null,user.id),
        env.DB.prepare("INSERT INTO purchase_items(id,purchase_id,medicine_id,sheets) VALUES(?,?,?,?)").bind(itemId,id,body.medicine_id,sheets)
      ]);
      return json({ success: true, id, item_id: itemId, status: "ordered" }, 201);
    }
    if (purchaseId && action === "cancel" && request.method === "POST") {
      const result = await env.DB.prepare("UPDATE purchases SET status='cancelled' WHERE id=? AND family_id=? AND status='ordered'").bind(purchaseId,familyId).run();
      if (!result.meta?.changes) return fail("Only an order that has not been received can be cancelled.",409);
      return json({ success: true, status: "cancelled" });
    }
    if (purchaseId && action === "receive" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const tablets = validNumber(body?.tablets_received, 0.01, 1000000);
      if (tablets === null) return fail("Enter the actual number of tablets received.");
      if (body?.expiry_date && !/^\d{4}-\d{2}-\d{2}$/.test(body.expiry_date)) return fail("Enter a valid expiry date.");
      const item = await env.DB.prepare("SELECT pi.id AS item_id,pi.medicine_id,p.status FROM purchase_items pi JOIN purchases p ON p.id=pi.purchase_id WHERE p.id=? AND p.family_id=?").bind(purchaseId,familyId).first();
      if (!item) return fail("Purchase order not found.",404);
      if (item.status !== "ordered") return fail("This purchase order has already been processed.",409);
      const expiry = body.expiry_date || null;
      await env.DB.batch([
        env.DB.prepare("UPDATE purchases SET status='received',received_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=? AND status='ordered'").bind(purchaseId,familyId),
        env.DB.prepare("UPDATE purchase_items SET tablets_received=?,expiry_date=COALESCE(?,expiry_date) WHERE id=? AND purchase_id=? AND tablets_received=0 AND EXISTS (SELECT 1 FROM purchases WHERE id=? AND status='received')").bind(tablets,expiry,item.item_id,purchaseId,purchaseId),
        env.DB.prepare("UPDATE medicines SET available_tablets=available_tablets+?,expiry_date=COALESCE(?,expiry_date),updated_at=CURRENT_TIMESTAMP WHERE id=? AND family_id=? AND EXISTS (SELECT 1 FROM purchases WHERE id=? AND status='received') AND EXISTS (SELECT 1 FROM purchase_items WHERE id=? AND tablets_received=?) AND NOT EXISTS (SELECT 1 FROM stock_movements WHERE purchase_item_id=?)").bind(tablets,expiry,item.medicine_id,familyId,purchaseId,item.item_id,tablets,item.item_id),
        env.DB.prepare("INSERT INTO stock_movements(id,family_id,medicine_id,purchase_item_id,movement_type,tablets_delta,note,created_by) SELECT ?,?,?,?,'purchase_received',?,'Purchase received',? WHERE EXISTS (SELECT 1 FROM purchases WHERE id=? AND family_id=? AND status='received') AND EXISTS (SELECT 1 FROM purchase_items WHERE id=? AND tablets_received=?) AND NOT EXISTS (SELECT 1 FROM stock_movements WHERE purchase_item_id=?)").bind(randomId(),familyId,item.medicine_id,item.item_id,tablets,user.id,purchaseId,familyId,item.item_id,tablets,item.item_id)
      ]);
      const movement = await env.DB.prepare("SELECT id FROM stock_movements WHERE purchase_item_id=? AND movement_type='purchase_received'").bind(item.item_id).first();
      if (!movement) return fail("The order could not be marked received. Refresh and try again.",409);
      return json({ success: true, status: "received", tablets_added: tablets });
    }
    return fail("Method not allowed.",405);
  }
  const match = url.pathname.match(/^\/api\/families\/([0-9a-f-]+)\/(people|medicines)(?:\/([0-9a-f-]+)\/(stock))?$/i);
  if (!match) return fail("Not found.", 404);
  const [, familyId, resource, medicineId, subresource] = match;
  const role = await roleFor(env, user.id, familyId);
  if (!role) return fail("Family not found.", 404);
  if (request.method !== "GET" && role !== "admin") return fail("Viewer access is read-only.", 403);
  if (resource === "people" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT id,display_name,relationship,is_active,CASE WHEN pin_hash IS NULL THEN 0 ELSE 1 END AS has_pin FROM family_people WHERE family_id=? AND is_active=1 ORDER BY display_name").bind(familyId).all();
    return json({ people: rows.results || [] });
  }
  if (resource === "people" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    const displayName = typeof body?.display_name === "string" ? body.display_name.trim() : "";
    const relationship = typeof body?.relationship === "string" ? body.relationship.trim() : "";
    if (!displayName || displayName.length > 100 || relationship.length > 60) return fail("Enter a family member name and relationship.");
    const id = randomId();
    await env.DB.prepare("INSERT INTO family_people(id,family_id,display_name,relationship) VALUES(?,?,?,?)")
      .bind(id,familyId,displayName,relationship || null).run();
    return json({ success: true, id }, 201);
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

async function processDueDoses(env, now = new Date()) {
  const rows = await env.DB.prepare("SELECT m.id,m.family_id,m.person_id,m.name,m.tablets_per_dose,m.dose_schedule_json,f.timezone,(SELECT user_id FROM family_user_access WHERE family_id=m.family_id AND role='admin' LIMIT 1) AS admin_id FROM medicines m JOIN families f ON f.id=m.family_id JOIN family_people p ON p.id=m.person_id AND p.is_active=1 WHERE m.is_active=1").all();
  let processed = 0;
  for (const medicine of rows.results || []) {
    let schedule;
    try { schedule = JSON.parse(medicine.dose_schedule_json || "[]"); } catch { continue; }
    if (!Array.isArray(schedule) || !medicine.admin_id) continue;
    const timezone = medicine.timezone || "Asia/Kolkata";
    let parts;
    try { parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(now); } catch { continue; }
    const value = Object.fromEntries(parts.map(part => [part.type,part.value]));
    const date = value.year + "-" + value.month + "-" + value.day;
    const currentTime = value.hour + ":" + value.minute;
    for (const time of schedule) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || time > currentTime) continue;
      const exists = await env.DB.prepare("SELECT id FROM medicine_dose_logs WHERE medicine_id=? AND scheduled_date=? AND scheduled_time=?").bind(medicine.id,date,time).first();
      if (exists) continue;
      const current = await env.DB.prepare("SELECT available_tablets FROM medicines WHERE id=? AND is_active=1").bind(medicine.id).first();
      if (!current) continue;
      const dose = Number(medicine.tablets_per_dose);
      const deducted = Math.min(Number(current.available_tablets),dose);
      const logId = randomId();
      const status = deducted >= dose ? "auto_recorded" : deducted > 0 ? "partially_recorded" : "stock_empty";
      await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO medicine_dose_logs(id,family_id,person_id,medicine_id,scheduled_date,scheduled_time,tablets_scheduled,tablets_deducted,status) VALUES(?,?,?,?,?,?,?,?,?)")
          .bind(logId,medicine.family_id,medicine.person_id,medicine.id,date,time,dose,deducted,status),
        env.DB.prepare("UPDATE medicines SET available_tablets=MAX(0,available_tablets-(SELECT tablets_deducted FROM medicine_dose_logs WHERE id=?)),updated_at=CURRENT_TIMESTAMP WHERE id=? AND EXISTS(SELECT 1 FROM medicine_dose_logs WHERE id=? AND stock_applied=0)")
          .bind(logId,medicine.id,logId),
        env.DB.prepare("INSERT OR IGNORE INTO stock_movements(id,family_id,medicine_id,dose_log_id,movement_type,tablets_delta,note,created_by) SELECT ?,?,?,?,'consumption',-tablets_deducted,'Automatically recorded scheduled dose',? FROM medicine_dose_logs WHERE id=? AND tablets_deducted>0 AND stock_applied=0")
          .bind(randomId(),medicine.family_id,medicine.id,logId,medicine.admin_id,logId),
        env.DB.prepare("UPDATE medicine_dose_logs SET stock_applied=1 WHERE id=? AND stock_applied=0").bind(logId)
      ]);
      processed++;
    }
  }
  return processed;
}
export default {
  async scheduled(_event, env) { await processDueDoses(env); },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return withCors(new Response(null,{status:204}),request,env);
    let response;
    try {
      if (url.pathname === "/health" && request.method === "GET") response = json({ok:true,service:"medicine-manager-api"});
      else if (url.pathname === "/api/setup" && request.method === "POST") response = await bootstrap(request,env);
      else if (url.pathname === "/api/register" && request.method === "POST") response = await register(request,env);
      else if (url.pathname === "/api/login" && request.method === "POST") response = await login(request,env);
      else if (url.pathname === "/api/device/pair" && request.method === "POST") response = await memberPair(request,env);
      else if (url.pathname === "/api/device/snapshot" && request.method === "GET") response = await deviceSnapshot(request,env);
      else if (url.pathname === "/api/device/history" && request.method === "GET") response = await deviceHistory(request,env);
      else if (url.pathname === "/api/device/refill-requests" && request.method === "POST") response = await deviceRefillRequest(request,env);
      else if (url.pathname.startsWith("/api/")) response = await api(request,env,url);
      else response = fail("Not found.",404);
    } catch (error) {
      console.error("Request failed",error);
      response = fail("Internal server error.",500);
    }
    return withCors(response,request,env);
  }
};
