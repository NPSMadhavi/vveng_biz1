import fs from "node:fs";
import { inventory, fingerprint } from "./gate.mjs";
const routes = Object.fromEntries(
  inventory().map((route) => [
    route,
    { path: route, ready: "main", tasks: [] },
  ]),
);
const plan = {
  origin: "http://127.0.0.1:3100",
  build: fingerprint(),
  disposable: false,
  mailSandbox: false,
  routes,
};
fs.writeFileSync("plan.veda-qa.local.json", JSON.stringify(plan, null, 2), {
  flag: "wx",
});
console.log(
  "Created plan.veda-qa.local.json with",
  Object.keys(routes).length,
  "routes",
);
