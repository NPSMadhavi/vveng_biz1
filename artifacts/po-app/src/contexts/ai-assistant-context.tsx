import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/contexts/auth-context";
import {
  DEFAULT_ASSISTANT,
  getAssistantName,
  setAssistantIdentity,
  type AssistantIdentity,
} from "@/lib/assistant-identity";

const Ctx = createContext<AssistantIdentity>(DEFAULT_ASSISTANT);

export function AiAssistantProvider({ children }: { children: ReactNode }) {
  const { selectedCompany, user } = useAuth();
  const companyId = selectedCompany?.id ?? null;
  const [identity, setIdentity] = useState<AssistantIdentity>(DEFAULT_ASSISTANT);

  useEffect(() => {
    setAssistantIdentity(DEFAULT_ASSISTANT);
    setIdentity(DEFAULT_ASSISTANT);
    if (!companyId || !user) return;
    let cancelled = false;
    void fetch("/api/ai-assistant", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const next = setAssistantIdentity(data);
        setIdentity(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [companyId, user]);

  useEffect(() => {
    const onConfig = (event: Event) => {
      const detail = (event as CustomEvent<AssistantIdentity>).detail;
      if (detail?.agentName) setIdentity(detail);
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
  return useAiAssistant().agentName || getAssistantName();
}
