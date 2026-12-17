import assert from "node:assert/strict";

const validMemberPin = (value) => typeof value === "string" && /^\\d{6}$/.test(value);
for (const pin of ["000000", "123456", "999999"]) assert.equal(validMemberPin(pin), true);
for (const pin of ["", "12345", "1234567", "12a456", " 12345", 123456, null]) assert.equal(validMemberPin(pin), false);

console.log("PASS six-digit family member PIN validation");
