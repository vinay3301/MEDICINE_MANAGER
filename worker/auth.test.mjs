import assert from "node:assert/strict";
import { extractBearerToken, passwordHash, verifyPin, PBKDF2_ITERATIONS } from "./src/index.js";

const token = "a".repeat(64);
assert.equal(extractBearerToken(new Request("https://example.test", {
  headers: { Authorization: `Bearer ${token}` }
})), token);
assert.equal(extractBearerToken(new Request("https://example.test", {
  headers: { Authorization: `bearer ${token}` }
})), token);
assert.equal(extractBearerToken(new Request("https://example.test", {
  headers: { Authorization: token }
})), token);
assert.equal(extractBearerToken(new Request("https://example.test")), null);
console.log("PASS bearer token parsing for read-only device and admin requests");

assert.equal(PBKDF2_ITERATIONS, 100000);
const pepper = "test-only-pepper";
const storedPin = await passwordHash("1234", pepper);
assert.equal(Number(storedPin.split(":")[1]), 100000);
assert.equal(await verifyPin("1234", storedPin, pepper), true);
assert.equal(await verifyPin("9999", storedPin, pepper), false);
assert.equal(await verifyPin("1234", "pbkdf2-sha256:310000:salt:invalid", pepper), false);
console.log("PASS PIN hashing and verification stay within Cloudflare Workers PBKDF2 limit");
