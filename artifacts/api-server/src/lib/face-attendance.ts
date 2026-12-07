import crypto from "crypto";
import fs from "fs";
import path from "path";
import { resolveStoredEmployeeDocument } from "./operations-upload.js";

const FACE_SERVICE_URL = (process.env.FACE_SERVICE_URL || "http://127.0.0.1:8097").replace(/\/$/, "");
const FACE_TOKEN_TTL_MS = Number(process.env.FACE_TOKEN_TTL_MS || 2 * 60 * 1000);
const FACE_REQUIRED = process.env.FACE_ATTENDANCE_REQUIRED !== "false";

type FaceTokenRecord = {
  token: string;
  employeeId: number;
  companyId: number;
  mode: "in" | "out";
  expiresAt: number;
  used: boolean;
  distance?: number;
  model?: string;
};

const faceTokens = new Map<string, FaceTokenRecord>();

const LIVENESS_PROMPTS = [
  { id: "turn_left", instruction: "Slowly turn your head left" },
  { id: "turn_right", instruction: "Slowly turn your head right" },
  { id: "nod", instruction: "Nod your head once" },
  { id: "move_closer", instruction: "Move slightly closer to the camera" },
  { id: "move_back", instruction: "Move slightly farther from the camera" },
  { id: "blink", instruction: "Blink twice, then look at the camera" },
] as const;

export function isFaceAttendanceRequired(): boolean {
  return FACE_REQUIRED;
}

export function createLivenessChallenge(): {
  challengeId: string;
  prompts: Array<{ id: string; instruction: string; holdMs: number }>;
  expiresAt: number;
} {
  const shuffled = [...LIVENESS_PROMPTS].sort(() => Math.random() - 0.5).slice(0, 2);
  return {
    challengeId: crypto.randomBytes(12).toString("hex"),
    prompts: shuffled.map((prompt) => ({
      id: prompt.id,
      instruction: prompt.instruction,
      holdMs: 700,
    })),
    expiresAt: Date.now() + 90_000,
  };
}

async function ensureFaceTables(db: any): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS employee_face_embeddings (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      employee_id INTEGER NOT NULL,
      photo_hash TEXT NOT NULL,
      model TEXT NOT NULL,
      embedding_meta JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(company_id, employee_id)
    )
  `).catch(() => undefined);
}

export async function invalidateEmployeeFaceEmbedding(
  db: any,
  companyId: number,
  employeeId: number,
): Promise<void> {
  await ensureFaceTables(db);
  await db.query(
    `DELETE FROM employee_face_embeddings WHERE company_id = $1 AND employee_id = $2`,
    [companyId, employeeId],
  ).catch(() => undefined);
  try {
    await fetch(`${FACE_SERVICE_URL}/invalidate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ employeeKey: `${companyId}:${employeeId}` }),
    });
  } catch {
    // Face service may be offline during dashboard photo updates.
  }
}

function readProfilePhotoBytes(stored: unknown): { base64: string; hash: string } | null {
  const value = typeof stored === "string" ? stored.trim() : "";
  if (!value) return null;

  if (value.startsWith("data:")) {
    const match = value.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
    if (!match) return null;
    const buf = match[2] ? Buffer.from(match[3], "base64") : Buffer.from(decodeURIComponent(match[3]));
    if (buf.length < 500) return null;
    return {
      base64: `data:${match[1] || "image/jpeg"};base64,${buf.toString("base64")}`,
      hash: crypto.createHash("sha256").update(buf).digest("hex"),
    };
  }

  if (/^https?:\/\//i.test(value)) {
    return null;
  }

  const absolute = resolveStoredEmployeeDocument(value);
  if (!absolute || !fs.existsSync(absolute)) return null;
  const buf = fs.readFileSync(absolute);
  if (buf.length < 500) return null;
  const ext = path.extname(absolute).toLowerCase();
  const mime = ext === ".png" ? "image/png" : "image/jpeg";
  return {
    base64: `data:${mime};base64,${buf.toString("base64")}`,
    hash: crypto.createHash("sha256").update(buf).digest("hex"),
  };
}

export async function loadEmployeeProfilePhoto(
  db: any,
  companyId: number,
  employeeId: number,
): Promise<{ base64: string; hash: string } | null> {
  const result = await db.query(
    `SELECT profile_photo
     FROM employees
     WHERE id = $1 AND company_id = $2 AND COALESCE(is_deleted, 0) = 0
     LIMIT 1`,
    [employeeId, companyId],
  );
  return readProfilePhotoBytes(result.rows[0]?.profile_photo);
}

function issueFaceToken(input: {
  employeeId: number;
  companyId: number;
  mode: "in" | "out";
  distance?: number;
  model?: string;
}): string {
  const token = crypto.randomBytes(24).toString("hex");
  faceTokens.set(token, {
    token,
    employeeId: input.employeeId,
    companyId: input.companyId,
    mode: input.mode,
    expiresAt: Date.now() + FACE_TOKEN_TTL_MS,
    used: false,
    distance: input.distance,
    model: input.model,
  });
  return token;
}

export function consumeFaceToken(opts: {
  token: unknown;
  employeeId: number;
  companyId: number;
  mode: "in" | "out";
}): { ok: true } | { ok: false; status: number; code: string; error: string } {
  if (!FACE_REQUIRED) return { ok: true };
  const token = typeof opts.token === "string" ? opts.token.trim() : "";
  if (!token) {
    return {
      ok: false,
      status: 403,
      code: "FACE_REQUIRED",
      error: "Face verification is required before attendance.",
    };
  }
  const record = faceTokens.get(token);
  if (!record) {
    return {
      ok: false,
      status: 403,
      code: "FACE_TOKEN_INVALID",
      error: "Face verification expired. Scan your face again.",
    };
  }
  if (record.used || record.expiresAt < Date.now()) {
    faceTokens.delete(token);
    return {
      ok: false,
      status: 403,
      code: "FACE_TOKEN_EXPIRED",
      error: "Face verification expired. Scan your face again.",
    };
  }
  if (
    record.employeeId !== opts.employeeId ||
    record.companyId !== opts.companyId ||
    record.mode !== opts.mode
  ) {
    return {
      ok: false,
      status: 403,
      code: "FACE_TOKEN_MISMATCH",
      error: "Face verification does not belong to this attendance action.",
    };
  }
  record.used = true;
  faceTokens.delete(token);
  return { ok: true };
}

export async function verifyEmployeeFace(opts: {
  db: any;
  employeeId: number;
  companyId: number;
  mode: "in" | "out";
  frames: string[];
  challengeId?: string;
}): Promise<
  | {
      ok: true;
      faceToken: string;
      distance?: number;
      model?: string;
      message: string;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    }
> {
  await ensureFaceTables(opts.db);
  const photo = await loadEmployeeProfilePhoto(opts.db, opts.companyId, opts.employeeId);
  if (!photo) {
    return {
      ok: false,
      status: 400,
      code: "NO_PROFILE_PHOTO",
      error: "No registered employee photo found. Upload a clear profile photo in the BizOne Dashboard.",
    };
  }

  const frames = (opts.frames || []).filter((frame) => typeof frame === "string" && frame.trim());
  if (frames.length < 2) {
    return {
      ok: false,
      status: 400,
      code: "MORE_FRAMES_REQUIRED",
      error: "Complete the face challenges so we can verify it is you.",
    };
  }

  let matchResult: any;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Number(process.env.FACE_MATCH_TIMEOUT_MS || 90000));
    let response: Response;
    try {
      response = await fetch(`${FACE_SERVICE_URL}/match`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          employeeId: opts.employeeId,
          companyId: opts.companyId,
          referenceImageBase64: photo.base64,
          liveFramesBase64: frames.slice(-2),
          challengeId: opts.challengeId || null,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    matchResult = await response.json().catch(() => ({}));
    if (!response.ok || !matchResult?.ok) {
      return {
        ok: false,
        status: response.status === 422 ? 422 : 400,
        code: String(matchResult?.code || "FACE_MISMATCH"),
        error:
          String(matchResult?.error || "") ||
          "Face does not match your registered employee photo. Please try again.",
      };
    }
  } catch (err: any) {
    const aborted = err?.name === "AbortError";
    const cause = String(err?.cause?.code || err?.code || err?.message || "");
    console.error("[face-attendance] match failed:", err?.message || err, cause);
    return {
      ok: false,
      status: 503,
      code: "FACE_SERVICE_UNAVAILABLE",
      error: aborted
        ? "Face recognition timed out. Keep the Python face-attendance service running on port 8097 and try again."
        : "Face recognition service is unavailable. Start the Python face-attendance service on port 8097, keep the BizOne API on port 8080, then try again.",
    };
  }

  await opts.db.query(
    `INSERT INTO employee_face_embeddings (company_id, employee_id, photo_hash, model, embedding_meta, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
     ON CONFLICT (company_id, employee_id)
     DO UPDATE SET photo_hash = EXCLUDED.photo_hash, model = EXCLUDED.model, embedding_meta = EXCLUDED.embedding_meta, updated_at = NOW()`,
    [
      opts.companyId,
      opts.employeeId,
      photo.hash,
      String(matchResult.model || "ArcFace"),
      JSON.stringify({
        distance: matchResult.distance,
        threshold: matchResult.threshold,
        motionScore: matchResult.motionScore,
        challengeId: opts.challengeId || null,
      }),
    ],
  ).catch(() => undefined);

  const faceToken = issueFaceToken({
    employeeId: opts.employeeId,
    companyId: opts.companyId,
    mode: opts.mode,
    distance: matchResult.distance,
    model: matchResult.model,
  });

  return {
    ok: true,
    faceToken,
    distance: matchResult.distance,
    model: matchResult.model,
    message: "Face verified against your registered employee photo.",
  };
}
