/**
 * The "working on it" bubble at the bottom of the chat (✓ step + spinner, or "Thinking…") is shown
 * while the panel is in its processing state. That state was left on when the voice runtime went
 * from THINKING straight to IDLE (no conversation active) or a turn ended without speaking, so the
 * spinner turned forever under a finished reply. Pure, so each case is tested.
 */
export type ConvStateName = "idle" | "listening" | "processing" | "speaking" | "interrupted" | "error" | string;

/** The state to settle on now, or null when "processing" is still true (or it is not processing). */
export function settledConvState(s: {
  convState: ConvStateName;
  /** A turn's request is in flight. */
  turnBusy: boolean;
  /** Her voice is playing. */
  speaking: boolean;
  /** A voice conversation is active (she listens after each reply). */
  convActive: boolean;
}): "listening" | "idle" | null {
  if (s.convState !== "processing" || s.turnBusy || s.speaking) return null;
  return s.convActive ? "listening" : "idle";
}

/** A message whose turn has ended is complete: its live step line stops spinning. */
export function settleMessage<T extends { id: string; complete?: boolean }>(m: T, turnMessageId: string): T {
  return m.id === turnMessageId && !m.complete ? { ...m, complete: true } : m;
}
