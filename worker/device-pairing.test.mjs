import assert from "node:assert/strict";
import { isValidMemberPin } from "./src/index.js";

for (const pin of ["000000", "123456", "999999"]) assert.equal(isValidMemberPin(pin), true);
for (const pin of ["", "12345", "1234567", "12a456", " 12345", 123456, null]) assert.equal(isValidMemberPin(pin), false);

console.log("PASS six-digit family member PIN validation");
