// Only for a separately provisioned disposable deployment. Never use a personal browser profile.
import puppeteer from "puppeteer";
import pg from "pg";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import * as XLSX from "xlsx";
const hash = (data) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
const local = (value) => {
  const u = new URL(value);
  assert(
    ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname),
    "Use a loopback QA host",
  );
  return u;
};
const safe = (s) => {
  assert(/^[a-z_][a-z0-9_]*$/.test(s));
  return '"' + s + '"';
};
async function snapshot(db, check) {
  const table = safe(check.table);
  const { rows } = await db.query("SELECT * FROM " + table + " ORDER BY id");
  const other = rows.filter((r) => String(r.id) !== String(check.id));
  return {
    other: hash(other),
    item: rows.find((r) => String(r.id) === String(check.id)),
  };
}

async function turn(page, text) {
  const input = "[data-veda-panel] textarea:not(:disabled)";
  const response = '[data-veda-message="assistant"][data-veda-complete="true"]';
  if (!(await page.$(input)))
    await page.evaluate(() => window.dispatchEvent(new Event("open-veda")));
  await page.waitForSelector(input, { visible: true, timeout: 15000 });
  const count = await page.$$eval(response, (els) => els.length);
  await page.focus(input);
  await page.keyboard.sendCharacter(text);
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (selector, n) => document.querySelectorAll(selector).length > n,
    { timeout: 90000 },
    response,
    count,
  );
  return page.$$eval(response, (els) => els.at(-1).innerText);
}

async function exercise(page, task, db, folder) {
  assert.ok(
    task.turns?.length &&
      task.turns.every((t) => typeof t === "string" && t.trim()),
    "No instructions",
  );
  const before = task.db ? await snapshot(db, task.db) : null;
  const replies = [];
  const initial = await page.evaluate(
    () => document.querySelector("main")?.innerText,
  );
  const prints = await page.evaluate(() => window.__qaPrints);
  const downloads = new Set(fs.readdirSync(folder));
  for (const command of task.turns) replies.push(await turn(page, command));
  const reply = replies.at(-1);
  if (task.reply) assert.match(reply, new RegExp(task.reply, "i"));
  const after = await page.evaluate(
    () => document.querySelector("main")?.innerText,
  );
  const gates = [];
  if (task.db) {
    const now = await snapshot(db, task.db);
    assert.equal(now.other, before.other, "Another record changed");
    if (task.denied) {
      assert.equal(
        hash(before.item),
        hash(now.item),
        "A denied operation changed data",
      );
      assert.match(
        reply,
        /not allowed|permission|denied|not authorized|no access/i,
      );
      gates.push("permissions", "false-success");
    } else {
      assert(
        now.item && Object.keys(task.db.expected || {}).length,
        "Missing expected row values",
      );
      for (const [key, value] of Object.entries(task.db.expected))
        assert.equal(now.item[key], value, "Unexpected " + key);
      if (task.action === "create") assert(!before.item, "Already existed");
      else
        assert(
          before.item && hash(before.item) !== hash(now.item),
          "No target change",
        );
      gates.push("wrong-record");
    }
  }
  if (task.action === "conversation")
    assert(
      task.turns.length >= 3 && task.db && !task.denied,
      "Require a verified multi-turn change",
    );
  else if (["create", "edit", "import"].includes(task.action))
    assert(task.db && !task.denied, "Database check required");
  else if (["view", "search", "new-page"].includes(task.action)) {
    assert(
      task.visible &&
        after?.includes(task.visible) &&
        !initial?.includes(task.visible),
      "Expected new screen content",
    );
    if (task.action === "new-page")
      assert(
        task.unseen && task.visible.includes(task.unseen),
        "Use a unique fixture token",
      );
  } else if (["print", "bulk-print"].includes(task.action)) {
    const jobs = await page.evaluate(() => window.__qaPrints);
    assert.equal(
      jobs.length,
      prints.length + 1,
      "Expected one intercepted print",
    );
    assert(task.documents?.length >= (task.action === "bulk-print" ? 2 : 1));
    for (const name of task.documents)
      assert(jobs.at(-1).includes(name), "Missing print document");
  } else if (["pdf", "excel"].includes(task.action)) {
    const ext = task.action === "pdf" ? ".pdf" : ".xlsx";
    let file;
    for (let i = 0; i < 50 && !file; i++) {
      file = fs
        .readdirSync(folder)
        .find((n) => !downloads.has(n) && n.endsWith(ext));
      if (!file) await delay(200);
    }
    assert(file, "No new download");
    const data = fs.readFileSync(path.join(folder, file));
    if (ext === ".pdf")
      assert(
        data.subarray(0, 5).toString() === "%PDF-" &&
          data.toString("latin1").trimEnd().endsWith("%%EOF"),
      );
    else {
      const wb = XLSX.read(data);
      assert(
        task.visible &&
          XLSX.utils
            .sheet_to_csv(wb.Sheets[wb.SheetNames[0]])
            .includes(task.visible),
      );
    }
  } else if (task.action === "email") {
    assert(
      task.recipient?.endsWith(".invalid") && task.subject,
      "Use a unique test subject and .invalid recipient",
    );
    const mail = await (
      await fetch(
        new URL("/api/v1/messages", local(process.env.VEDA_QA_MAILPIT)),
      )
    ).json();
    assert(
      mail.messages.some(
        (m) =>
          m.Subject === task.subject &&
          m.To.some((t) => t.Address === task.recipient) &&
          m.Attachments > 0 &&
          Date.parse(m.Created) >= task.started,
      ),
      "No matching Mailpit delivery with attachment",
    );
  } else assert(task.denied && task.db, "Missing outcome verifier");
  return gates;
}

export async function live(run, folder, plan) {
  const origin = local(plan.origin).origin;
  assert(
    plan.disposable === true &&
      plan.mailSandbox === true &&
      plan.build === run.version,
    "Require a disposable mail-isolated deployment matching this build",
  );
  assert(
    process.env.VEDA_QA_USER && process.env.VEDA_QA_PASSWORD,
    "Missing QA account",
  );
  const url = local(process.env.VEDA_QA_DATABASE_URL);
  assert(/_qa$/.test(url.pathname), "Require a dedicated _qa database");
  run.target = hash([plan, url.pathname, process.env.VEDA_QA_USER]);
  const db = new pg.Client({
    connectionString: url.href,
    options: "-c default_transaction_read_only=on",
  });
  let browser;
  try {
    await db.connect();
    const audio = process.env.VEDA_QA_AUDIO;
    const media = ["--use-fake-device-for-media-stream"];
    if (audio) {
      assert(
        fs.existsSync(audio) && audio.endsWith(".wav"),
        "Need a recorded test WAV",
      );
      media.push(
        "--use-fake-ui-for-media-stream",
        "--use-file-for-fake-audio-capture=" + path.resolve(audio) + "%noloop",
      );
    }
    browser = await puppeteer.launch({ headless: true, args: media });
    const context = await browser.createBrowserContext({
      downloadBehavior: { policy: "allow", downloadPath: folder },
    });
    const page = await context.newPage();
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.origin === origin || ["data:", "blob:"].includes(u.protocol))
        void r.continue();
      else void r.abort();
    });
    const clicks = new Set();
    await page.exposeFunction("recordQAControl", (label) => clicks.add(label));
    await page.evaluateOnNewDocument(() => {
      window.__qaPrints = [];
      window.print = () => window.__qaPrints.push(document.body.innerText);
      document.addEventListener(
        "click",
        (event) => {
          const el = event.target.closest?.(
            "button,a[href],[role=button],[role=menuitem],input[type=submit],[data-veda-action]",
          );
          if (el?.closest("main") && !el.closest("[data-veda-panel]"))
            window.recordQAControl(
              el.getAttribute("aria-label") ||
                el.innerText ||
                el.title ||
                el.value ||
                "",
            );
        },
        true,
      );
    });
    await page.goto(origin + "/login");
    await page.waitForSelector('input[name="email"]');
    await page.type('input[name="email"]', process.env.VEDA_QA_USER);
    await page.type('input[name="password"]', process.env.VEDA_QA_PASSWORD);
    await page.click('form button[type="submit"]');
    await page.waitForFunction(
      () => location.pathname !== "/login" && !!document.querySelector("main"),
    );
    if (audio) {
      const { soak } = await import("./soak.mjs");
      try {
        await soak(page, run);
      } catch (e) {
        run.checks.push({
          name: "Voice continuity",
          status: "FAIL",
          detail: e.message,
        });
      }
    }
    for (const [i, p] of run.pages.entries()) {
      const entry = plan.routes[p.route];
      if (!entry && p.route.includes(":")) {
        p.reason = "Needs a seeded route parameter";
        continue;
      }
      const dest = new URL(entry?.path || p.route, origin);
      assert.equal(dest.origin, origin);
      if (
        !p.route
          .split("/")
          .every(
            (s, k) => s.startsWith(":") || dest.pathname.split("/")[k] === s,
          )
      )
        throw Error("Fixture path does not match " + p.route);
      try {
        const load = async () => {
          const res = await page.goto(dest.href, {
            waitUntil: "networkidle2",
            timeout: 20000,
          });
          assert(
            res?.ok() &&
              new URL(page.url()).pathname ===
                (entry?.redirect || dest.pathname),
            "Redirect or HTTP error",
          );
          await page.waitForSelector(entry?.ready || "main", {
            visible: true,
            timeout: 5000,
          });
        };
        await load();
        if (entry?.boundary) {
          assert(
            entry.ready && (entry.redirect || entry.blockedSelector),
            "Need boundary evidence",
          );
          assert(
            entry.redirect ||
              /^\/(login|register|select-company|superadmin)(\/|$)/.test(
                p.route,
              ),
            "Only access screens can be boundaries",
          );
          assert(
            entry.redirect !== dest.pathname,
            "Expected a different destination",
          );
          if (entry.blockedSelector)
            await page.waitForSelector(entry.blockedSelector, {
              visible: true,
              timeout: 5000,
            });
          assert(
            !(await page.$("[data-veda-panel] textarea")),
            "Unexpected assistant on boundary",
          );
          p.status = "PASS";
          p.reason = "Verified access boundary or redirect";
          continue;
        }
        const labels = await page.evaluate(() =>
          Array.from(
            document.querySelectorAll(
              "main button,main a[href],main [role=button],main [role=menuitem],main input[type=submit],main [data-veda-action]",
            ),
          )
            .filter(
              (e) =>
                e.getClientRects().length &&
                !e.matches(":disabled,[aria-disabled=true]"),
            )
            .map(
              (e) =>
                e.getAttribute("aria-label") ||
                e.innerText ||
                e.title ||
                e.value ||
                "",
            ),
        );
        p.controls = labels.length;
        const tasks = entry?.tasks || [];
        if (!tasks.length) {
          p.reason = "Rendered, no scenario";
          continue;
        }
        const completed = new Set();
        for (const [j, task] of tasks.entries()) {
          const c = {
            kind: "workflow",
            name: p.route + " / " + task.action,
            critical:
              task.critical !== false || !!task.db || task.action === "email",
            status: "FAIL",
          };
          run.checks.push(c);
          try {
            if (j) await load();
            clicks.clear();
            const gates = await exercise(
              page,
              { ...task, started: Date.now() },
              db,
              folder,
            );
            for (const label of task.controls || [])
              assert(clicks.has(label), "No observed click on " + label);
            c.status = "PASS";
            c.gate = task.denied ? "permissions" : task.action;
            c.detail = "Outcome verified";
            for (const gate of gates)
              run.checks.push({
                name: c.name + " / " + gate,
                status: "PASS",
                gate,
              });
            for (const label of task.controls || []) completed.add(label);
          } catch (e) {
            c.detail = e.message.slice(0, 300);
            c.file = "failure-" + i + "-" + j + ".png";
            await page.screenshot({ path: path.join(folder, c.file) });
            if (c.critical) throw Error(c.detail);
          }
        }
        const missing = labels.filter((l) => !l || !completed.has(l));
        p.status = missing.length ? "BLOCKED" : "PASS";
        p.reason = missing.length
          ? missing.length + " untested controls"
          : "Scenario outcomes verified";
      } catch (e) {
        p.status = "FAIL";
        p.reason = e.message.slice(0, 240);
        p.file = "route-" + i + ".png";
        await page.screenshot({ path: path.join(folder, p.file) }).catch(() => {
          delete p.file;
        });
      }
    }
  } finally {
    await browser?.close();
    await db.end();
  }
}
