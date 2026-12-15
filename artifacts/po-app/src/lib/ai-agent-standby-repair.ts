/**
 * Keeps the wake word working across many turns. Stuck states seen in use, after which calling
 * her name did nothing until a reload:
 * - THINKING left on when no turn was running (an utterance the panel never picked up): the
 *   recogniser does not restart in THINKING, so the microphone stayed off for good.
 * - SPEAKING left on after the audio had ended, or the "talk over her" listener still marked active.
 * - The recogniser wanted but not running, with no restart scheduled.
 * - The conversation loop marked active but not listening (a hung turn), so a wake was ignored.
 * Pure: no browser or app imports, so each case is unit-tested.
 */

export type StandbyState = {
  phase: "IDLE" | "LISTENING" | "THINKING" | "SPEAKING";
  /** ms since the phase last changed. */
  phaseForMs: number;
  /** The recogniser should be running (standby or session listening). */
  recDesired: boolean;
  /** A recogniser is running now. */
  recRunning: boolean;
  restartPending: boolean;
  /** Settings is recording a voice sample: the mic belongs to it. */
  micHeld: boolean;
  bargeListenerActive: boolean;
  /** ms the "talk over her" listener has been marked active. */
  bargeForMs: number;
  /** Audio is still being fetched or played. */
  speechBusy: boolean;
  /** Inside the echo tail after she spoke (the mic waits a moment on purpose). */
  micBlocked: boolean;
  /** The panel is running a turn (request in flight). */
  turnBusy: boolean;
};

export type StandbyRepair =
  | "none"
  | "release_thinking"
  | "release_speaking"
  | "release_barge"
  | "restart_recognition";

/** THINKING with nothing running for this long is stuck (a turn hands over within a second). */
export const IDLE_THINKING_MS = 6000;
/** A turn may run long (agent engine timeout 90 s); past this it is hung. */
export const HUNG_TURN_MS = 120_000;
/**
 * Her name called again while a request has been running this long: the user wants her now. The
 * request is dropped and she listens. (It used to be ignored until HUNG_TURN_MS, two minutes, so
 * calling her two or three times while a slow request waited got no response at all.) The short
 * grace keeps one "Maya" that the recogniser reports twice from cancelling a request just sent.
 */
export const WAKE_TAKES_OVER_MS = 2000;
/** SPEAKING with no audio playing for this long is stuck. */
export const STALE_SPEAKING_MS = 3000;
/**
 * The "talk over her" listener with nothing playing and no turn running for this long is stuck.
 * While a turn runs it is the listener for "Thinking…" (a slower model such as gpt-oss:20b thinks
 * well past 8 s): releasing it then let the background recogniser take the mic, and talking over
 * her stopped working.
 */
export const STALE_BARGE_MS = 8000;

export function standbyRepair(s: StandbyState): StandbyRepair {
  if (s.micHeld) return "none";
  if (s.phase === "SPEAKING" && !s.speechBusy && s.phaseForMs >= STALE_SPEAKING_MS) return "release_speaking";
  if (s.bargeListenerActive && !s.speechBusy && !s.turnBusy && s.bargeForMs >= STALE_BARGE_MS) return "release_barge";
  if (s.phase === "THINKING") {
    if (!s.turnBusy && s.phaseForMs >= IDLE_THINKING_MS) return "release_thinking";
    if (s.phaseForMs >= HUNG_TURN_MS) return "release_thinking";
    return "none";
  }
  if ((s.phase === "IDLE" || s.phase === "LISTENING") && s.recDesired && !s.recRunning && !s.restartPending
    && !s.bargeListenerActive && !s.micBlocked) {
    return "restart_recognition";
  }
  return "none";
}

/**
 * Her name was heard while a conversation is marked active. "ack": it is listening already (the
 * chime is enough). "restart": the loop is not listening and has made no progress (a hung or lost
 * turn), or a request is running and the user calls her again: start a fresh conversation so the
 * wake is answered. "ignore": she is speaking, or the request was sent a moment ago.
 */
export function wakeWhileActive(s: { waitingForSpeech: boolean; turnBusyForMs: number; speaking: boolean; quietForMs: number }): "ack" | "restart" | "ignore" {
  if (s.waitingForSpeech) return "ack";
  if (s.turnBusyForMs >= WAKE_TAKES_OVER_MS) return "restart";
  if (s.turnBusyForMs > 0) return "ignore";
  if (s.speaking) return "ignore";
  // Not waiting, not working, not speaking: the loop is lost. Give it a moment between steps.
  return s.quietForMs >= 1500 ? "restart" : "ack";
}

/** Two spoken requests that say the same thing (case, punctuation and spacing aside). */
export function sameRequest(a: string, b: string): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const x = norm(a);
  return x.length > 0 && x === norm(b);
}
