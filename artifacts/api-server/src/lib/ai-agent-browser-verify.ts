/**
 * Optional Playwright verification skill.
 * Never exposes cookies/secrets to the LLM — session injection stays server-side.
 * If Playwright is not installed, returns a clear unavailable result.
 */
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type BrowserVerifyResult = {
  ok: boolean;
  unavailable?: boolean;
  message: string;
  screenshotPath?: string;
  url?: string;
};

function dataDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (path.basename(dir) === "api-server") return path.join(dir, "data", "veda-browser");
    dir = path.dirname(dir);
  }
  return path.join(process.cwd(), "data", "veda-browser");
}

async function audit(entry: Record<string, unknown>) {
  const file = path.join(dataDir(), "audit.log");
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

async function loadPlaywright(): Promise<any | null> {
  try {
    // Dynamic import — package may not be installed yet.
    const spec = "playwright";
    return await import(spec);
  } catch {
    return null;
  }
}

/**
 * Capture a screenshot of an allowlisted local/app URL.
 * cookieHeader is never returned to the model.
 */
export async function capturePageScreenshot(input: {
  url: string;
  cookieHeader?: string;
  companyId?: number | string;
  userId?: number | string;
}): Promise<BrowserVerifyResult> {
  const url = String(input.url || "").trim();
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|[\w.-]+\.local)(:\d+)?\//i.test(url)
    && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?/i.test(url)) {
    return { ok: false, message: "Only local/private app URLs are allowed for verification screenshots." };
  }
  const pw = await loadPlaywright();
  if (!pw?.chromium) {
    await audit({ action: "screenshot_unavailable", url, companyId: input.companyId, userId: input.userId });
    return {
      ok: false,
      unavailable: true,
      message: "Playwright is not installed. In-app UI tools still work; add playwright for screenshot verification.",
    };
  }
  const outDir = dataDir();
  await mkdir(outDir, { recursive: true });
  const screenshotPath = path.join(outDir, `shot-${Date.now()}.png`);
  let browser: any;
  try {
    browser = await pw.chromium.launch({ headless: true });
    const context = await browser.newContext();
    if (input.cookieHeader) {
      // Parse only for localhost — never log cookie values.
      const cookies = String(input.cookieHeader).split(";").map((p) => p.trim()).filter(Boolean).map((pair) => {
        const i = pair.indexOf("=");
        const name = i >= 0 ? pair.slice(0, i).trim() : pair;
        const value = i >= 0 ? pair.slice(i + 1).trim() : "";
        const u = new URL(url);
        return { name, value, domain: u.hostname, path: "/" };
      }).filter((c) => c.name && c.value);
      if (cookies.length) await context.addCookies(cookies);
    }
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await audit({ action: "screenshot_ok", url, companyId: input.companyId, userId: input.userId, file: path.basename(screenshotPath) });
    return {
      ok: true,
      url,
      screenshotPath,
      message: `Screenshot saved (${path.basename(screenshotPath)}).`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "screenshot failed";
    await audit({ action: "screenshot_failed", url, error: message, companyId: input.companyId, userId: input.userId });
    return { ok: false, message: `Screenshot failed: ${message}` };
  } finally {
    try { await browser?.close(); } catch { /* ignore */ }
  }
}

export async function assertSelectorOnUrl(input: {
  url: string;
  selector: string;
  cookieHeader?: string;
}): Promise<BrowserVerifyResult> {
  const pw = await loadPlaywright();
  if (!pw?.chromium) {
    return {
      ok: false,
      unavailable: true,
      message: "Playwright is not installed; use in-app assert_visible instead.",
    };
  }
  const shot = await capturePageScreenshot(input);
  if (shot.unavailable) return shot;
  // Re-open briefly for selector check
  let browser: any;
  try {
    browser = await pw.chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(input.url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    const count = await page.locator(String(input.selector || "")).count();
    return {
      ok: count > 0,
      url: input.url,
      message: count > 0 ? `Found selector (${count}).` : "Selector not found.",
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "assert failed" };
  } finally {
    try { await browser?.close(); } catch { /* ignore */ }
  }
}
