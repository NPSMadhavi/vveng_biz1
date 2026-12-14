import assert from "node:assert/strict";
import { resolveKeyedNavPath } from "../ai-agent-nav-path.ts";

// Key only, or the same page: the key's page.
assert.deepEqual(resolveKeyedNavPath("/employees", undefined), { path: "/employees", followPath: false });
assert.deepEqual(resolveKeyedNavPath("/employees", ""), { path: "/employees", followPath: false });
assert.deepEqual(resolveKeyedNavPath("/employees", "/employees/"), { path: "/employees", followPath: false });

// A fuller path under the key's page is followed (the screenshot case, done right).
assert.deepEqual(resolveKeyedNavPath("/employees", "/employees/new"), { path: "/employees/new", followPath: true });
assert.deepEqual(resolveKeyedNavPath("/employees", "/employees/12/edit"), { path: "/employees/12/edit", followPath: true });
// A relative path is under the key's page.
assert.deepEqual(resolveKeyedNavPath("/employees", "new"), { path: "/employees/new", followPath: true });

// Anything else is not guessed: the key's page opens and the unused path is named.
assert.deepEqual(resolveKeyedNavPath("/employees", "/new"), { path: "/employees", followPath: false, ignoredPath: "/new" });
assert.deepEqual(resolveKeyedNavPath("/employees", "/customers"), { path: "/employees", followPath: false, ignoredPath: "/customers" });

// "/new" with a key is followed under the key only when the app has that page.
const known = new Set(["/employees", "/employees/new", "/invoices"]);
assert.deepEqual(resolveKeyedNavPath("/employees", "/new", known), { path: "/employees/new", followPath: true });
assert.deepEqual(resolveKeyedNavPath("/employees", "/new?x=1", known), { path: "/employees/new?x=1", followPath: true });
assert.deepEqual(resolveKeyedNavPath("/invoices", "/new", known), { path: "/invoices", followPath: false, ignoredPath: "/new" });

console.log("veda nav path: ok");
