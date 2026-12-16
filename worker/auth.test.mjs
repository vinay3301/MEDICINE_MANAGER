import assert from "node:assert/strict";
import { extractBearerToken } from "./src/index.js";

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
