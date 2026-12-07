import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import signature from "cookie-signature";
import pg from "pg";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

import router from "./routes";
import { logger } from "./lib/logger";
import { sanitizeErrorMessage, logServerError } from "./lib/safe-error.js";
import { companyDbContext } from "@workspace/db";
import { openCompanyPool } from "./lib/company-database";
import { getUploadsRoot } from "./lib/ensure-uploads.js";

// cookie-signature may be CJS; ensure .sign exists
const signCookie = (sid: string, secret: string) =>
  "s:" + (signature as { sign: (val: string, secret: string) => string }).sign(sid, secret);

const isProd = process.env.NODE_ENV === "production";

const app: Express = express();

/**
 * Plesk / nginx terminates TLS. Trust X-Forwarded-* so secure cookies and
 * protocol detection work behind the reverse proxy.
 */
if (isProd || process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1") {
  app.set("trust proxy", 1);
}

/**
 * ---------------------------------------------------------
 * Basic middleware
 * ---------------------------------------------------------
 */

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

/** Comma-separated origins, e.g. https://sg.biz1.in,https://www.sg.biz1.in */
const corsOrigins = (process.env.CORS_ORIGINS || process.env.APP_URL || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

let corsProdWarningLogged = false;

app.use(
  cors({
    credentials: true,
    origin(origin, callback) {
      // Non-browser / same-origin requests may omit Origin
      if (!origin) {
        callback(null, true);
        return;
      }
      if (!isProd) {
        callback(null, true);
        return;
      }
      if (corsOrigins.length === 0) {
        if (!corsProdWarningLogged) {
          corsProdWarningLogged = true;
          logger.warn(
            "CORS_ORIGINS / APP_URL not set in production — reflecting request origin. Set CORS_ORIGINS for stricter control.",
          );
        }
        callback(null, true);
        return;
      }
      if (corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`CORS blocked for origin: ${origin}`));
    },
  }),
);

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

/**
 * ---------------------------------------------------------
 * Session configuration
 * ---------------------------------------------------------
 *
 * SESSION_SECRET must be set in production (Plesk custom env or .env).
 * Validation runs from index.ts via assertProductionConfig() AFTER load-env,
 * so importing this module does not kill Passenger before env is loaded.
 */

/**
 * Fail fast with a deploy-actionable message. Call from index after load-env.
 * Does not generate a random secret (that would invalidate sessions each restart).
 */
export function assertProductionConfig(): void {
  if (!isProd) return;
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error(
      "SESSION_SECRET is required in production. " +
        "Set it in Plesk → Node.js → Custom environment variables " +
        "(or in the application .env on the server). " +
        "Generate once (openssl rand -hex 32) and keep the same value across restarts. " +
        "Passenger provides PORT automatically — do not set PORT in .env if Passenger already sets it.",
    );
  }
}

const sessionSecret =
  process.env.SESSION_SECRET?.trim() ||
  (!isProd ? "dev-only-insecure-session-secret" : "");

const cookieSecure =
  process.env.COOKIE_SECURE === "true" ||
  process.env.COOKIE_SECURE === "1" ||
  (isProd && process.env.COOKIE_SECURE !== "false");

const PgSession = connectPgSimple(session);

const pgPool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ...(process.env.DATABASE_SSL === "true" || process.env.DATABASE_SSL === "require"
    ? {
        ssl: {
          rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false",
        },
      }
    : {}),
});

// Session table DDL lives in runStartupMigrations() (awaited) — no fire-and-forget here.

const SESSION_COOKIE_NAME = "bizone.sid";

function cookieWithoutSession(cookieHeader: string): string {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith(`${SESSION_COOKIE_NAME}=`))
    .join("; ");
}

/**
 * Each browser tab sends its own session id in X-BizOne-Session (sessionStorage).
 * The shared bizone.sid cookie is ignored unless that header is present, so a new
 * tab is not signed in as whoever logged in on another tab.
 * Mobile clients use the same header because they cannot read Set-Cookie.
 */
app.use((req, _res, next) => {
  const headerSid = req.headers["x-bizone-session"];
  const sid = Array.isArray(headerSid) ? headerSid[0] : headerSid;
  const existing = typeof req.headers.cookie === "string" ? req.headers.cookie : "";
  const rest = cookieWithoutSession(existing);

  if (typeof sid === "string" && sid.length > 5) {
    if (!sessionSecret) {
      next(new Error("SESSION_SECRET is not configured"));
      return;
    }
    const signed = signCookie(sid, sessionSecret);
    req.headers.cookie = rest
      ? `${SESSION_COOKIE_NAME}=${signed}; ${rest}`
      : `${SESSION_COOKIE_NAME}=${signed}`;
  } else if (existing) {
    req.headers.cookie = existing;
  } else if (rest) {
    req.headers.cookie = rest;
  } else {
    delete req.headers.cookie;
  }
  next();
});

app.use(
  session({
    name: SESSION_COOKIE_NAME,

    store: new PgSession({
      pool: pgPool,
      tableName: "session",
    }),

    // Production: assertProductionConfig() ensures this is non-empty before listen.
    secret: sessionSecret || "dev-only-insecure-session-secret",

    resave: false,

    saveUninitialized: false,

    cookie: {
      secure: cookieSecure,
      httpOnly: true,
      sameSite: "lax",
    },
  }),
);

app.use(async (req, res, next) => {
  const companyId = req.session?.companyId;
  if (
    !companyId ||
    !req.path.startsWith("/api") ||
    req.path.startsWith("/api/auth") ||
    req.path.startsWith("/api/health") ||
    req.path.startsWith("/api/maintenance") ||
    req.path.startsWith("/api/superadmin")
  ) {
    next();
    return;
  }

  try {
    const tenantPool = await openCompanyPool(companyId);
    if (!tenantPool) {
      // Lean master has no business tables (e.g. employees). Never fall back to it.
      const { isLeanMasterDirectory } = await import("./lib/master-schema.js");
      if (await isLeanMasterDirectory()) {
        res.status(503).json({
          error:
            "Company database is not available. Log out and sign in again (or create the company again).",
        });
        return;
      }
      next();
      return;
    }
    companyDbContext.run(tenantPool, () => next());
  } catch (err) {
    const message = err instanceof Error ? err.message : "failed";
    req.log.error({ companyId, message }, "company database unavailable");
    const { isLeanMasterDirectory } = await import("./lib/master-schema.js");
    if (await isLeanMasterDirectory()) {
      res.status(503).json({
        error: "Company database is not available. Log out and sign in again.",
      });
      return;
    }
    req.log.error({ companyId, message }, "company database unavailable, using shared database");
    next();
  }
});

/**
 * ---------------------------------------------------------
 * API routes
 * ---------------------------------------------------------
 */

app.use("/api", router);

/** Serve uploaded employee/voucher files (disk paths stored as uploads/...). */
try {
  app.use("/uploads", express.static(getUploadsRoot(), { fallthrough: true, redirect: false }));
} catch {
  /* uploads root may be unavailable on some hosts */
}

/**
 * ---------------------------------------------------------
 * React/Vite frontend
 * ---------------------------------------------------------
 *
 * Bundled runtime: import.meta.url is artifacts/api-server/dist/index.mjs
 * so module-relative po-app is ../../po-app/dist/public from dist/.
 * process.cwd() is NOT trusted under Passenger.
 * ---------------------------------------------------------
 */

const here = path.dirname(fileURLToPath(import.meta.url));

const frontendCandidates = [
  process.env.FRONTEND_DIST_PATH,
  path.resolve(here, "..", "..", "po-app", "dist", "public"),
  path.resolve(process.cwd(), "artifacts/po-app/dist/public"),
  path.resolve(process.cwd(), "po-app/dist/public"),
].filter(Boolean) as string[];

export const frontendPath =
  frontendCandidates.find((directory) =>
    fs.existsSync(path.join(directory, "index.html")),
  ) ?? null;

if (!frontendPath) {
  const log = isProd ? logger.error.bind(logger) : logger.warn.bind(logger);
  log(
    {
      cwd: process.cwd(),
      moduleDir: here,
      candidates: frontendCandidates,
    },
    isProd
      ? "React frontend build directory was not found"
      : "React frontend build directory was not found — development continues; Vite serves the UI",
  );
} else {
  logger.info(
    {
      frontendPath,
      indexFile: path.join(frontendPath, "index.html"),
    },
    "React frontend build directory found",
  );

  /**
   * Serve React/Vite static files
   *
   * Examples:
   *
   * /assets/index-xxxxx.js
   * /assets/index-xxxxx.css
   * /fonts/...
   * /favicon.png
   */
  app.use(
    express.static(frontendPath, {
      redirect: false,
    }),
  );

  /**
   * React SPA fallback
   *
   * This allows routes such as:
   *
   * /
   * /dashboard
   * /companies
   * /invoices
   * /purchase-orders
   * /settings
   *
   * to be handled by React Router.
   *
   * API routes are excluded so that:
   *
   * /api/anything
   *
   * never receives index.html.
   */
  app.use((req, res, next) => {
    if (req.path.startsWith("/api")) {
      return next();
    }

    if (
      req.method !== "GET" &&
      req.method !== "HEAD"
    ) {
      return next();
    }

    // A missing build file (old /assets/*.js hash after a redeploy) must be a 404, not index.html:
    // HTML served as a JS module breaks the page ("Failed to fetch dynamically imported module").
    if (req.path.startsWith("/assets/") || /\.(?:js|mjs|css|map|woff2?|ttf|png|jpe?g|svg|webp|ico)$/i.test(req.path)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).type("text/plain").send("Not found");
    }

    // index.html must never be cached, so a browser always gets the current build's file names.
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    return res.sendFile(
      path.join(
        frontendPath,
        "index.html",
      ),
    );
  });
}

/**
 * ---------------------------------------------------------
 * Global error handler
 * ---------------------------------------------------------
 */

app.use(
  (
    err: any,
    req: any,
    res: any,
    _next: any,
  ) => {
    logServerError(logger, err, {
      reqId: req?.id,
      route: `${req?.method || ""} ${String(req?.originalUrl || req?.url || "").split("?")[0]}`.trim(),
      operation: req?.method && req?.url ? `${req.method} ${String(req.originalUrl || req.url).split("?")[0]}` : undefined,
    });

    const status =
      err.status ??
      err.statusCode ??
      500;

    res.status(status).json({
      error: sanitizeErrorMessage(err, "Internal server error"),
    });
  },
);

export default app;