import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { setVoiceControls } from "@/lib/voice-controls";
import { useAuth } from "@/contexts/auth-context";
import {
  DEFAULT_ASSISTANT,
  assistantIdentityLoaded,
  displayAssistantName,
  setAssistantIdentity,
  setAssistantScope,
  startupIdentity,
  type AssistantIdentity,
} from "@/lib/assistant-identity";

const Ctx = createContext<AssistantIdentity>(DEFAULT_ASSISTANT);

export function AiAssistantProvider({ children }: { children: ReactNode }) {
  const { selectedCompany, user } = useAuth();
  const companyId = selectedCompany?.id ?? null;
  const userId = (user as any)?.id ?? null;
  // Start from the name remembered for this user and company (read synchronously), so a reload
  // never flashes the built-in "Veda" before the settings arrive.
  const [identity, setIdentity] = useState<AssistantIdentity>(() => {
    setAssistantScope(userId, companyId);
    return startupIdentity();
  });

  useEffect(() => {
    setAssistantScope(userId, companyId);
    setAssistantIdentity(DEFAULT_ASSISTANT);
    setIdentity(startupIdentity());
    if (!companyId || userId == null) return;
    let cancelled = false;
    void fetch("/api/ai-assistant", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setVoiceControls(data.voiceControls);
        const next = setAssistantIdentity(data);
        setIdentity(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // userId, not the user object: a refreshed session object must not reset the name to the defaults.
  }, [companyId, userId]);

  useEffect(() => {
    const onConfig = (event: Event) => {
      const detail = (event as CustomEvent<AssistantIdentity>).detail;
      // The built-in defaults (before the settings load) are not shown: only the real setting.
      if (detail?.agentName && assistantIdentityLoaded()) setIdentity(detail);
    };
    window.addEventListener("ai-assistant-config", onConfig);
    return () => window.removeEventListener("ai-assistant-config", onConfig);
  }, []);

  return <Ctx.Provider value={identity}>{children}</Ctx.Provider>;
}

export function useAiAssistant(): AssistantIdentity {
  return useContext(Ctx);
}

export function useAssistantName(): string {
  return displayAssistantName(useAiAssistant().agentName);
}
