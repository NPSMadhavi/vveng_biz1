/**
 * Lightweight success/latency metrics for Veda agent turns.
 */
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type AgentMetricEvent = {
  at?: string;
  companyId?: number | string;
  userId?: number | string;
  requestId?: string;
  intent?: string;
  skill?: string;
  success: boolean;
  verified?: boolean;
  clarification?: boolean;
  toolCount?: number;
  latencyMs?: number;
  tools?: string[];
};

function metricsFile(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (path.basename(dir) === "api-server") return path.join(dir, "data", "veda-metrics", "metrics.ndjson");
    dir = path.dirname(dir);
  }
  return path.join(process.cwd(), "data", "veda-metrics", "metrics.ndjson");
}

export async function logAgentMetric(event: AgentMetricEvent): Promise<void> {
  try {
    const file = metricsFile();
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(
      file,
      `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`,
    );
  } catch {
    /* non-fatal */
  }
}
