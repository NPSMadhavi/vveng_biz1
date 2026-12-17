import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

// The deployed build runs its own recognizer and audio playback. Supply a test
// recording with periodic spoken prompts and a final standalone stop.
export async function soak(page, run) {
  await page.evaluate(() => {
    window.__vedaVoiceTimelineOn?.();
    window.__vedaVoiceClearTimeline?.();
    window.dispatchEvent(new Event("open-veda"));
  });
  const toggle = '[data-veda-panel] button[aria-label^="Voice "]';
  await page.waitForSelector(toggle, { visible: true });
  if (await page.$(toggle + '[aria-label^="Voice off."]'))
    await page.click(toggle);
  const start = Date.now();
  let last = start,
    first,
    count = 0,
    shutdown;
  while (Date.now() - start < 3_750_000) {
    const events = await page.evaluate(
      () => window.__vedaVoiceDumpTimeline?.() || [],
    );
    for (const { event, t, data } of events) {
      if (t < start) continue;
      if (event === "sr_result" && data?.isFinal && t > last) {
        first ??= t;
        last = t;
        count++;
      }
      if (event === "shutdown_recognized") shutdown = t;
      if (
        event === "idle_standby" ||
        (event === "mic_phase" && data?.detail === "stop" && !shutdown)
      )
        throw Error("Conversation ended before stop");
      if (
        shutdown &&
        event === "mic_phase" &&
        data?.detail === "stop" &&
        t >= shutdown
      ) {
        const elapsed = t - shutdown;
        assert(elapsed < 1000, "Stop took " + elapsed + " ms");
        run.checks.push({
          gate: "stop",
          status: "PASS",
          name: "Stop after recognition",
          detail: elapsed + " ms",
        });
        assert(
          first && shutdown - first >= 3600000 && count >= 60,
          "Insufficient continuous speech evidence",
        );
        run.checks.push({
          gate: "voice-hour",
          status: "PASS",
          name: "Recorded voice session",
          detail: count + " final speech events",
        });
        return;
      }
    }
    assert(Date.now() - last < 90000, "No final speech result in 90 seconds");
    await sleep(2000);
  }
  throw Error("No final stop within the test window");
}
