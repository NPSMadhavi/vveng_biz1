import assert from "node:assert/strict";
import { snapshotValue } from "../ai-agent-form-snapshot.ts";

// Empty fields are null (listed as blank), never an error.
assert.equal(snapshotValue(undefined), null);
assert.equal(snapshotValue(null), null);
assert.equal(snapshotValue(""), null);
// Dates read as the local day, not "Fri May 15 1992 00:00:00 GMT+0800".
assert.equal(snapshotValue(new Date(1992, 4, 15)), "1992-05-15");
assert.equal(snapshotValue(new Date("not a date")), null);
// Numbers, booleans and select codes as text.
assert.equal(snapshotValue(6500), "6500");
assert.equal(snapshotValue("78000.00"), "78000.00");
assert.equal(snapshotValue(false), "false");
assert.equal(snapshotValue("full_time"), "full_time");
// Lists and objects never throw.
assert.equal(snapshotValue(["a", "", null, "b"]), "a, b");
assert.equal(snapshotValue([]), null);
assert.equal(snapshotValue({ id: 3, name: "Westcon" }), '{"id":3,"name":"Westcon"}');
const loop: any = {}; loop.self = loop;
assert.equal(snapshotValue(loop), null);

console.log("veda-form-snapshot-value tests passed");
