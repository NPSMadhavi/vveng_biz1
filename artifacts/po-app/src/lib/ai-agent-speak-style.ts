/**
 * Pure speech text cleanup for TTS playback.
 * Contains no conversational rewriting or canned responses.
 */

/** Strip markdown/formatting tokens that sound broken when synthesized by TTS. */
export function cleanForSpeech(text: string): string {
  return String(text || "")
    .replace(/\*\*/g, "")
    .replace(/\*/g, "")
    .replace(/#{1,6}\s/g, "")
    .replace(/`+/g, "")
    .replace(/•\s*/g, "")
    .replace(/\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
