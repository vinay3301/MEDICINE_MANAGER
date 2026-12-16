const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const fail = (message, status = 400) => json({ error: message }, status);
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomId = () => crypto.randomUUID();

async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function passwordHash(password, salt = crypto.randomUUID()) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 310000, hash: "SHA-256" }, key, 256);
  return `pbkdf2-sha256:310000:${salt}:${hex(bits)}`;
}
async function verifyPassword(password, stored) {
  const [scheme, rounds, salt, expected] = String(stored).split(":");
  if (scheme !== "pbkdf2-sha256" || Number(rounds) !== 310000 || !salt || !expected) return false;
  const actual = await passwordHash(password, salt);
  return actual.split(":")[3] === expected;
}
function cors(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = env.APP_ORIGIN;
  if (!origin || origin !== allowed) return {};
  return {
    "access-control-allow-origin": allowed,
    "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "vary": "Origin"
  };
}
function withCors(response, request, env) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(cors(request, env))) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}
async function authenticate(request, env) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || token.length < 32) return null;
  const row = await env.DB.prepare(
    "SELECT u.id, u.email, s.id AS session_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > datetime('now') AND u.is_active=1"
  ).bind(await sha256(token)).first();
  return row || null;
}
async function roleFor(env, userId, familyId) {
  const row = await env.DB.prepare("SELECT role FROM family_user_access WHERE user_id=? AND family_id=?")
    .bind(userId, familyId).first();
  return row?.role || null;
}
async function bootstrap(request, env) {
  if (!env.BOOTSTRAP_KEY) return fail("Initial setup is not enabled.", 404);
  const supplied = request.headers.get("X-Bootstrap-Key");
  if (!supplied || !(await sha256(supplied)).localeCompare(await sha256(env.BOOTSTRAP_KEY)) === 0) {
    // Constant-time comparison is not exposed by Web Crypto; compare digests below.
  }
  if (!supplied || await sha256(supplied) !== await sha256(env.BOOTSTRAP_KEY)) return fail("Invalid setup key.", 401);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  if (Number(count?.n || 0) !== 0) return fail("Initial setup has already been completed.", 409);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.familyName !== "string" || typeof body.adminEmail !== "string" || typeof body.password !== "string") return fail("familyName, adminEmail and password are required.");
  const familyName = body.familyName.trim().slice(0, 100);
  const email = body.adminEmail.trim().toLowerCase();
  if (!familyName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || body.password.length < 12 || body.password.length > 200) return fail("Enter a valid email and a password of at least 12 characters.");
  const familyId = randomId(), userId = randomId(), personId = randomId();
  const hash = await passwordHash(body.password);
  const batch = await env.DB.batch([
    env.DB.prepare("INSERT INTO families (id,name) VALUES (?,?)").bind(familyId, familyName),
    env.DB.prepare("INSERT INTO users (id,email,password_hash) VALUES (?,?,?)").bind(userId, email, hash),
    env.DB.prepare("INSERT INTO family_user_access (family_id,user_id,role) VALUES (?,?,'admin')").bind(familyId, userId),
    env.DB.prepare("INSERT INTO family_people (id,family_id,display_name,relationship) VALUES (?,?,?,?)").bind(personId, familyId, "Father", "Father")
  ]);
  return json({ success: true, familyId, adminUserId: userId, message: "Initial family created. Sign in to continue." }, 201);
}
async function login(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.email !== "string" || typeof body.password !== "string") return fail("Email and password are required.");
  const user = await env.DB.prepare("SELECT id,email,password_hash FROM users WHERE email=? COLLATE NOCASE AND is_active=1").bind(body.email.trim()).first();
  if (!user || !(await verifyPassword(body.password, user.password_hash))) return fail("Invalid email or password.", 401);
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2,"0")).join("");
  const hours = Math.max(1, Math.min(720, Number(env.SESSION_TTL_HOURS || 168)));
  const expires = new Date(Date.now() + hours * 3600000).toISOString();
  await env.DB.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)")
    .bind(randomId(), user.id, await sha256(token), expires).run();
  return json({ token, expiresAt: expires, user: { id: user.id, email: user.email } });
}
async function api(request, env, url) {
  const user = await authenticate(request, env);
  if (!user) return fail("Authentication required.", 401);
  if (url.pathname === "/api/me" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT f.id,f.name,a.role FROM family_user_access a JOIN families f ON f.id=a.family_id WHERE a.user_id=?")
      .bind(user.id).all();
    return json({ user: { id: user.id, email: user.email }, families: rows.results || [] });
  }
  const match = url.pathname.match(/^\/api\/families\/([0-9a-f-]+)\/(people|medicines)$/i);
  if (!match) return fail("Not found.", 404);
  const [, familyId, resource] = match;
  const role = await roleFor(env, user.id, familyId);
  if (!role) return fail("Family not found.", 404);
  if (request.method === "GET" && resource === "people") {
    const rows = await env.DB.prepare("SELECT id,display_name,relationship,is_active FROM family_people WHERE family_id=? ORDER BY display_name")
      .bind(familyId).all();
    return json({ people: rows.results || [] });
  }
  if (request.method === "GET" && resource === "medicines") {
    const rows = await env.DB.prepare("SELECT m.id,m.person_id,p.display_name AS person_name,m.name,m.strength,m.tablets_per_sheet,m.tablets_per_dose,m.doses_per_day,m.dose_schedule_json,m.available_tablets,m.refill_alert_days,m.expiry_date,m.instructions FROM medicines m JOIN family_people p ON p.id=m.person_id WHERE m.family_id=? AND m.is_active=1 ORDER BY p.display_name,m.name")
      .bind(familyId).all();
    return json({ medicines: rows.results || [] });
  }
  if (request.method !== "GET" && role !== "admin") return fail("Viewer access is read-only.", 403);
  return fail("This endpoint is not implemented yet.", 501);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }), request, env);
    let response;
    try {
      if (url.pathname === "/health" && request.method === "GET") response = json({ ok: true, service: "medicine-manager-api" });
      else if (url.pathname === "/api/setup" && request.method === "POST") response = await bootstrap(request, env);
      else if (url.pathname === "/api/login" && request.method === "POST") response = await login(request, env);
      else if (url.pathname.startsWith("/api/")) response = await api(request, env, url);
      else response = fail("Not found.", 404);
    } catch (error) {
      console.error("Request failed", error);
      response = fail("Internal server error.", 500);
    }
    return withCors(response, request, env);
  }
};
