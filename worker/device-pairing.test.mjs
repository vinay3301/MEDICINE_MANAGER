import assert from "node:assert/strict";
import { generatePairingCode, pairingCodeHash } from "./src/index.js";

const pepper = "test-only-pepper";
const first = generatePairingCode();
assert.match(first, /^\\d{6}$/);
for (let i = 0; i < 100; i++) assert.match(generatePairingCode(), /^\\d{6}$/);

const hash = await pairingCodeHash(first, pepper);
assert.equal(hash, await pairingCodeHash(first, pepper), "same code and secret must have stable lookup hash");
assert.notEqual(hash, first, "database lookup must not store the clear pairing code");
assert.notEqual(hash, await pairingCodeHash(first, "different-pepper"), "lookup hash must be keyed by the server secret");

console.log("PASS six-digit pairing code format and keyed lookup hashing");
