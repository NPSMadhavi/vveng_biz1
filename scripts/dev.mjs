import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { waitForApi } from "./dev-api-proxy.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "artifacts", "api-server");
const webDir = path.join(root, "artifacts", "po-app");
const nodeBin = process.execPath;

const API_PORT = process.env.API_PORT || "8080";
const WEB_PORT = process.env.WEB_PORT || "5001";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const env = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function freePort(port) {
  if (process.platform !== "win32") {
    try {
      execSync(`lsof -ti:${port} | xargs -r kill -9`, { stdio: "ignore" });
    } catch {
      // ignore
    }
    return;
  }

  try {
    const out = execSync(`netstat -ano | findstr :${port}`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes("LISTENING")) continue;
      const parts = line.trim().split(/\s+/);
      const pid = parts[parts.length - 1];
      if (pid && /^\d+$/.test(pid) && pid !== "0") pids.add(pid);
    }
    let killedAny = false;
    for (const pid of pids) {
      try {
        execSync(`taskkill /PID ${pid} /F /T`, { stdio: "ignore" });
        console.log(`Freed port ${port} (killed PID ${pid})`);
        killedAny = true;
      } catch {
        // ignore
      }
    }
    if (killedAny) {
      try {
        execSync("powershell -Command Start-Sleep -Milliseconds 600", { stdio: "ignore" });
      } catch {
        // ignore
      }
    }
  } catch {
    // nothing listening
  }
}

function run(name, args, env, cwd) {
  const child = spawn(nodeBin, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
    shell: false,
    windowsHide: true,
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      console.error(`[${name}] stopped (${signal})`);
      shutdown(1);
      return;
    }
    if (code && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
      shutdown(code);
    }
  });

  return child;
}

function runSync(args, env, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(nodeBin, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: "inherit",
      shell: false,
      windowsHide: true,
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed with exit code ${code}`));
    });
  });
}

const children = [];

function shutdown(code = 0) {
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill();
      } catch {
        // ignore
      }
    }
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

freePort(API_PORT);
freePort(WEB_PORT);

function buildFileEnv() {
  return {
    ...loadEnvFile(path.join(root, ".env")),
    ...loadEnvFile(path.join(apiDir, ".env")),
    ...loadEnvFile(path.join(apiDir, "src", ".env")),
  };
}

function getApiEnv() {
  return {
    ...buildFileEnv(),
    PORT: API_PORT,
    NODE_ENV: "development",
  };
}

const fileEnv = buildFileEnv();
let apiEnv = getApiEnv();

const webEnv = {
  ...fileEnv,
  PORT: WEB_PORT,
  API_PORT,
  BASE_PATH: "/",
  NODE_ENV: "development",
};

console.log("Building API...");
await runSync([path.join(apiDir, "build.mjs")], apiEnv, apiDir);

console.log(`Starting API on http://localhost:${API_PORT} ...`);
let apiProcess = null;
let isRestartingApi = false;

function startApi() {
  apiEnv = getApiEnv();
  apiProcess = spawn(
    nodeBin,
    ["--enable-source-maps", path.join(apiDir, "dist", "index.mjs")],
    {
      cwd: apiDir,
      env: apiEnv,
      stdio: "inherit",
      shell: false,
      windowsHide: true,
    }
  );

  apiProcess.on("exit", (code, signal) => {
    if (isRestartingApi) return;
    if (signal) {
      console.error(`[api] stopped (${signal})`);
      shutdown(1);
      return;
    }
    if (code && code !== 0) {
      console.error(`[api] exited with code ${code}`);
      shutdown(code);
    }
  });

  children.push(apiProcess);
}

startApi();

// Auto-rebuild API server when files change
let buildTimeout = null;
let isBuilding = false;
try {
  fs.watch(path.join(apiDir, "src"), { recursive: true }, (eventType, filename) => {
    if (!filename || filename.endsWith("~") || filename.includes(".git") || filename.includes("node_modules")) return;
    clearTimeout(buildTimeout);
    buildTimeout = setTimeout(async () => {
      if (isBuilding) return;
      isBuilding = true;
      console.log(`\n[api-server] File changed: ${filename}. ${path.basename(filename) === ".env" ? "Reloading env & restarting..." : "Rebuilding..."}`);
      try {
        apiEnv = getApiEnv();
        if (path.basename(filename) !== ".env") {
          await runSync([path.join(apiDir, "build.mjs")], apiEnv, apiDir);
        }
        const indexPath = path.join(apiDir, "dist", "index.mjs");
        if (fs.existsSync(indexPath)) {
          console.log("[api-server] Rebuild complete. Reloading server...");
          isRestartingApi = true;
          if (apiProcess && !apiProcess.killed) {
            try {
              apiProcess.kill();
            } catch {
              // ignore
            }
          }
          setTimeout(() => {
            freePort(API_PORT);
            isRestartingApi = false;
            startApi();
          }, 800);
        }
      } catch (e) {
        console.error("[api-server] Rebuild error:", e.message);
      } finally {
        isBuilding = false;
      }
    }, 800);
  });
} catch (e) {
  // Watcher optional
}

const viteCandidates = [
  path.join(webDir, "node_modules", "vite", "bin", "vite.js"),
  path.join(root, "node_modules", "vite", "bin", "vite.js"),
];
const viteJs = viteCandidates.find((p) => fs.existsSync(p));
if (!viteJs) {
  console.error("Cannot find vite. Run `npm install` from the repo root first.");
  process.exit(1);
}
console.log(`Waiting for API on http://localhost:${API_PORT} ...`);
const apiReady = await waitForApi(Number(API_PORT));
if (apiReady) console.log(`API is ready on http://localhost:${API_PORT}`);
else console.warn(`API was not ready yet. The frontend will retry safe /api requests while it starts.`);

console.log(`Starting frontend on http://localhost:${WEB_PORT} ...`);
children.push(
  run(
    "web",
    [viteJs, "--config", "vite.config.ts", "--host", "0.0.0.0"],
    webEnv,
    webDir,
  ),
);
