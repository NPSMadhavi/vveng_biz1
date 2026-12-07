export type VoiceAccessMode = "standard" | "personal" | "restricted";

export type VoiceDecisionInput = {
  mode: VoiceAccessMode;
  serviceUp: boolean;
  verified: boolean;
  replay: boolean;
  speakerUserId?: number | null;
  currentUserId: number;
};

export type VoiceDecision = {
  allow: boolean;
  code: string;
  error: string;
};

/** Voice check never replaces login. It only gates spoken commands. */
export function decideVoiceAccess(input: VoiceDecisionInput): VoiceDecision {
  if (input.mode === "standard") {
    return { allow: true, code: "STANDARD", error: "" };
  }
  if (!input.serviceUp) {
    return {
      allow: false,
      code: "SPEAKER_SERVICE_UNAVAILABLE",
      error: "Speaker verification is unavailable. Voice commands are blocked.",
    };
  }
  if (input.replay) {
    return {
      allow: false,
      code: "REPLAY_REJECTED",
      error: "Recorded replay was rejected.",
    };
  }
  if (!input.verified) {
    return {
      allow: false,
      code: "UNAUTHORIZED_SPEAKER",
      error: "Unauthorized speaker. The command was not run.",
    };
  }
  if (input.mode === "personal" && input.speakerUserId !== input.currentUserId) {
    return {
      allow: false,
      code: "UNAUTHORIZED_SPEAKER",
      error: "Only your enrolled voice can run voice commands.",
    };
  }
  return { allow: true, code: "SPEAKER_VERIFIED", error: "" };
}
