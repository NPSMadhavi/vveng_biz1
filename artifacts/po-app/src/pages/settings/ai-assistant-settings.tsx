import { useEffect, useRef, useState } from "react";
import { AlertTriangle, AudioLines, Bot, Check, Play, RotateCcw, Save, Square } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import {
  DEFAULT_ASSISTANT, displayWakeWord, setAssistantIdentity, type VoiceAccessMode,
} from "@/lib/assistant-identity";
import { parseVoiceId } from "@/lib/ai-agent-voice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventoryOutlineButtonClass,
} from "@/pages/inventory/inventory-page-ui";

const aiFieldLabelClass = "text-[13px] font-semibold text-[#334155]";

/** A voice the assistant can speak in, as the TTS service lists it. */
type SpeakingVoiceOption = { voiceId: string; languageCode: string; gender: string; displayName: string; engine: string };

const EMPTY = {
  agentName: DEFAULT_ASSISTANT.agentName,
  wakeWord: `Hey ${DEFAULT_ASSISTANT.agentName}`,
  aliases: "",
  speakingVoice: "default",
  voiceAccessMode: "standard" as VoiceAccessMode,
  continuousListening: true,
  allowInterruptions: true,
};

/**
 * The company's assistant: name, wake word and speaking voice. (The three-sample voice recording
 * for Voice Match was removed: voice commands and the wake word work without it.)
 */
export function AiAssistantSettings() {
  const { isAdmin, user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(EMPTY);
  const [settingsUnavailable, setSettingsUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [speakingVoices, setSpeakingVoices] = useState<SpeakingVoiceOption[]>([]);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const playing = useRef<HTMLAudioElement | null>(null);

  async function load() {
    const res = await fetch("/api/ai-assistant", { credentials: "include" });
    if (!res.ok) return;
    const data = await res.json();
    setSettingsUnavailable(data.settingsUnavailable === true);
    const agentName = data.agentName || DEFAULT_ASSISTANT.agentName;
    const next = {
      agentName,
      wakeWord: displayWakeWord({ ...data, agentName }),
      aliases: (data.aliases || []).join(", "),
      speakingVoice: data.speakingVoice || "default",
      voiceAccessMode: (data.voiceAccessMode || "standard") as VoiceAccessMode,
      continuousListening: data.continuousListening !== false,
      allowInterruptions: data.allowInterruptions !== false,
    };
    setForm(next);
    setSaved(next);
    setSpeakingVoices(Array.isArray(data.speakingVoices) ? data.speakingVoices : []);
    setAssistantIdentity(data);
  }

  useEffect(() => { void load(); }, [user?.id]);
  useEffect(() => () => { playing.current?.pause(); }, []);

  const name = form.agentName.trim() || DEFAULT_ASSISTANT.agentName;
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const busy = saving;

  // English voices from the TTS service, female first. "default"/"female"/"male" (older saves)
  // show as the first voice of that gender.
  // Only ids the server accepts (language-REGION-gender[-name]); other ids could not be saved.
  const voiceOptions = speakingVoices
    .filter((v) => v.voiceId !== "en-US-female-nicole") // removed voice, even if an old engine lists it
    .filter((v) => v.languageCode === "en" && parseVoiceId(v.voiceId)?.gender === v.gender)
    .sort((a, b) => (a.gender === b.gender ? 0 : a.gender === "female" ? -1 : 1));
  const chosenGender = form.speakingVoice === "male" || /-male(?:-|$)/.test(form.speakingVoice) ? "male" : "female";
  const selectedVoice = voiceOptions.some((v) => v.voiceId === form.speakingVoice)
    ? form.speakingVoice
    : voiceOptions.find((v) => v.gender === chosenGender)?.voiceId ?? "";

  function voiceLabel(v: SpeakingVoiceOption) {
    const engine = v.engine ? new RegExp(`^${v.engine.replace(/[^\w]/g, "")}\\s+`, "i") : null;
    const plain = v.displayName.replace(/\s*\([^)]*\)\s*$/, "");
    return (engine ? plain.replace(engine, "") : plain) || v.voiceId;
  }

  /** Play a short sentence in one voice (the same server route the assistant speaks through). */
  async function previewVoice(voiceId: string) {
    playing.current?.pause();
    if (previewing === voiceId) {
      setPreviewing(null);
      return;
    }
    setPreviewing(voiceId);
    try {
      const res = await fetch("/api/agent/speak", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: `Hi, I'm ${name}. How can I help you today?`, language: "en", voice: voiceId }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok || !data?.audio) throw new Error(data?.message || "No audio");
      const audio = new Audio(`data:${data.mimeType || "audio/wav"};base64,${data.audio}`);
      playing.current = audio;
      audio.onended = () => setPreviewing((p) => (p === voiceId ? null : p));
      await audio.play();
    } catch {
      setPreviewing(null);
      toast({ title: "Can't play this voice", description: "The voice service didn't answer. Try again in a moment.", variant: "destructive" });
    }
  }

  /** Renaming the assistant moves a default wake word along with it ("Hey Veda" → "Hey Nova"). */
  function setAgentName(agentName: string) {
    setForm((f) => {
      const wasDefault = !f.wakeWord.trim() || f.wakeWord.trim().toLowerCase() === `hey ${f.agentName.trim()}`.toLowerCase();
      return { ...f, agentName, wakeWord: wasDefault ? `Hey ${agentName.trim() || DEFAULT_ASSISTANT.agentName}` : f.wakeWord };
    });
  }

  function putConfig(cfg: typeof form) {
    return fetch("/api/ai-assistant", {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...cfg,
        // "Hey <name>" is the default: store it as such so a later rename carries it along.
        wakeWord: cfg.wakeWord.trim().toLowerCase() === `hey ${cfg.agentName.trim()}`.toLowerCase() ? "" : cfg.wakeWord.trim(),
        aliases: cfg.aliases.split(",").map((item) => item.trim()).filter(Boolean),
      }),
    });
  }

  async function saveAll() {
    setSaving(true);
    const done: string[] = [];
    const problems: string[] = [];
    try {
      if (isAdmin) {
        const put = putConfig;
        const res = await put(form);
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setAssistantIdentity(data);
          done.push(`${data.agentName} settings saved`);
        } else {
          problems.push(data.error || "Settings could not be saved.");
        }
      }
      await load();
      if (problems.length) {
        toast({
          title: done.length ? "Partly saved" : "Not saved",
          description: [done.length ? `Saved: ${done.join(", ")}.` : "", ...problems].filter(Boolean).join(" "),
          variant: "destructive",
        });
      } else if (done.length) {
        toast({ title: "Saved", description: `${done.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) });
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      {/* soft corner wash, as in the design */}
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-96 rounded-full bg-gradient-to-bl from-teal-200/50 via-cyan-100/40 to-transparent blur-2xl" />

      <div className="relative space-y-7 p-6 sm:p-8">
        {/* ── Header ── */}
        <div className="flex items-center gap-5">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-blue-50 ring-1 ring-blue-100">
            <Bot className="h-8 w-8 text-blue-600" />
          </div>
          <div className="h-12 w-px bg-blue-200" />
          <div>
            <h2 className="text-[32px] font-bold leading-tight tracking-tight text-[#1E3A8A]">AI Assistant</h2>
            <p className="mt-1 text-sm text-[#6B7280]">Configure your AI assistant's name, wake word and voice</p>
          </div>
        </div>

        {settingsUnavailable && (
          <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Assistant settings are temporarily unavailable. Reload this page to try again.</span>
          </div>
        )}

        {/* ── Name and wake word ── */}
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-12">
          <div className="space-y-2">
            <Label htmlFor="ai-agent-name" className={aiFieldLabelClass}>AI Agent Name</Label>
            <Input
              id="ai-agent-name"
              className={inventoryFieldClass}
              value={form.agentName}
              disabled={!isAdmin}
              onChange={(e) => setAgentName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ai-wake-word" className={aiFieldLabelClass}>Wake Word</Label>
            <Input
              id="ai-wake-word"
              className={inventoryFieldClass}
              value={form.wakeWord}
              placeholder={`Hey ${name}`}
              disabled={!isAdmin}
              onChange={(e) => setForm({ ...form, wakeWord: e.target.value })}
            />
          </div>
        </div>
        {!isAdmin && <p className="-mt-4 text-xs text-slate-500">Only a company administrator can change the name, wake word and voice.</p>}

        {/* ── Speaking voice ── */}
        <section className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/70 via-white to-violet-50/60 p-5 sm:p-7">
          <div className="flex items-start gap-4">
            <AudioLines className="mt-0.5 h-8 w-8 shrink-0 text-sky-600" />
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Speaking Voice</h3>
              <p className="text-sm text-slate-600">Choose how {name} sounds. Press play to hear a voice before you save.</p>
            </div>
          </div>
          {voiceOptions.length === 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <p className="text-sm text-slate-600">The voice service isn't answering, so only the voice type can be chosen now.</p>
              {(["female", "male"] as const).map((g) => (
                <Button
                  key={g}
                  type="button"
                  size="sm"
                  variant={chosenGender === g ? "default" : "outline"}
                  disabled={!isAdmin || busy}
                  onClick={() => setForm({ ...form, speakingVoice: g })}
                >
                  {g === "female" ? "Female" : "Male"}
                </Button>
              ))}
            </div>
          ) : (
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              {(["female", "male"] as const).map((g) => {
                const list = voiceOptions.filter((v) => v.gender === g);
                if (!list.length) return null;
                return (
                  <div key={g} className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{g === "female" ? "Female" : "Male"}</p>
                    <div role="radiogroup" aria-label={`${g} voices`} className="space-y-2">
                      {list.map((v) => {
                        const selected = v.voiceId === selectedVoice;
                        return (
                          <div
                            key={v.voiceId}
                            className={cn(
                              "flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors",
                              selected ? "border-sky-400 bg-sky-50 ring-1 ring-sky-300" : "border-slate-200 bg-white/80",
                            )}
                          >
                            <button
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={!isAdmin || busy}
                              className="flex flex-1 items-center gap-3 text-left disabled:cursor-default"
                              onClick={() => setForm({ ...form, speakingVoice: v.voiceId })}
                            >
                              <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", selected ? "border-sky-600" : "border-slate-300")}>
                                {selected && <span className="h-2 w-2 rounded-full bg-sky-600" />}
                              </span>
                              <span className="text-sm font-medium text-slate-800">{voiceLabel(v)}</span>
                              {selected && <Check className="h-3.5 w-3.5 text-sky-600" />}
                            </button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 rounded-full px-2.5"
                              aria-label={`${previewing === v.voiceId ? "Stop" : "Play"} ${voiceLabel(v)}`}
                              onClick={() => void previewVoice(v.voiceId)}
                            >
                              {previewing === v.voiceId ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>


        {/* ── Save ── */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={busy || settingsUnavailable}
            onClick={() => void saveAll()}
            className={cn("gap-2", inventoryCreateButtonClass)}
            style={inventoryCreateButtonStyle}
          >
            <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save"}
          </Button>
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              className={inventoryOutlineButtonClass}
              onClick={() => setForm((f) => ({ ...f, agentName: EMPTY.agentName, wakeWord: EMPTY.wakeWord }))}
            >
              <RotateCcw className="h-4 w-4" /> Restore Defaults
            </Button>
          )}
          {dirty && !saving && <span className="text-xs text-slate-500">Unsaved changes</span>}
        </div>
      </div>
    </div>
  );
}
