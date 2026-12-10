import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Bot, Mic, Play, Plus, RotateCcw, Save, ShieldCheck, Trash2, Undo2, Volume2 } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { setAssistantIdentity, matchAssistantWake, type AssistantIdentity, type VoiceAccessMode } from "@/lib/assistant-identity";
import { recordVoiceSample } from "@/lib/voice-sample";
import { holdMicrophone, speakText, unlockVoiceAudio } from "@/lib/ai-agent-voice-runtime";
import { getSpeechVoicePrefs } from "@/lib/ai-agent-voice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

type Speaker = { id: number; userId: number; displayName: string; model: string; status: string };
type StoredVoice = { userId: number; displayName: string; samples: number; recordedAt: string; enrolled: boolean };
/** One row per person: stored samples and/or a learnt voice. */
type VoiceRow = { userId: number; displayName: string; samples: number; enrolled: boolean };

const EMPTY = {
  agentName: "AI Agent",
  aliases: "ai agent, agent, assistant",
  speakingVoice: "default",
  voiceAccessMode: "standard" as VoiceAccessMode,
  continuousListening: true,
  allowInterruptions: true,
};

const SAMPLE_SECONDS = 12;

function speechLang(): string {
  let override: string | null = null;
  try { override = localStorage.getItem("vedaSpeechLang"); } catch { /* ignore */ }
  return getSpeechVoicePrefs(typeof navigator !== "undefined" ? navigator.language : "en", override).stt;
}

/** Everything about the company's assistant on one card, saved with one button. */
export function AiAssistantSettings() {
  const { isAdmin, user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(EMPTY);
  const [voices, setVoices] = useState<VoiceRow[]>([]);
  const [engineReady, setEngineReady] = useState<boolean | null>(null);
  // Recorded but not yet saved: stored with Save.
  const [pendingSamples, setPendingSamples] = useState<string[]>([]);
  // People whose voice is marked for removal: removed with Save.
  const [removeUserIds, setRemoveUserIds] = useState<number[]>([]);
  const [recording, setRecording] = useState<number | null>(null);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [testStatus, setTestStatus] = useState("");
  const [wakeTest, setWakeTest] = useState("");
  const [wakeResult, setWakeResult] = useState("");
  const [wakeHeard, setWakeHeard] = useState("");
  const [wakeListening, setWakeListening] = useState(false);
  const playing = useRef<HTMLAudioElement | null>(null);

  async function load() {
    const res = await fetch("/api/ai-assistant", { credentials: "include" });
    if (!res.ok) return;
    const data = await res.json();
    const next = {
      agentName: data.agentName || "AI Agent",
      aliases: (data.aliases || []).join(", "),
      speakingVoice: data.speakingVoice || "default",
      voiceAccessMode: (data.voiceAccessMode || "standard") as VoiceAccessMode,
      continuousListening: data.continuousListening !== false,
      allowInterruptions: data.allowInterruptions !== false,
    };
    setForm(next);
    setSaved(next);
    const rows = new Map<number, VoiceRow>();
    for (const v of (data.voices || []) as StoredVoice[]) {
      rows.set(v.userId, { userId: v.userId, displayName: v.displayName, samples: v.samples, enrolled: v.enrolled });
    }
    for (const s of (data.speakers || []) as Speaker[]) {
      const row = rows.get(s.userId);
      if (row) row.enrolled = true;
      else rows.set(s.userId, { userId: s.userId, displayName: s.displayName, samples: 0, enrolled: true });
    }
    setVoices([...rows.values()]);
    setEngineReady(data.voiceEngineReady !== false);
    setAssistantIdentity(data);
  }

  useEffect(() => { void load(); }, [user?.id]);
  // Leaving the page never keeps the assistant's microphone switched off.
  useEffect(() => () => { holdMicrophone(false); playing.current?.pause(); }, []);

  const identityFromForm = (): AssistantIdentity => ({
    agentName: form.agentName || "AI Agent",
    aliases: form.aliases.split(",").map((item) => item.trim()).filter(Boolean),
    speakingVoice: form.speakingVoice,
    voiceAccessMode: form.voiceAccessMode,
    continuousListening: form.continuousListening,
    allowInterruptions: form.allowInterruptions,
  });

  const myVoice = voices.find((row) => row.userId === user?.id && !removeUserIds.includes(row.userId));
  const dirty =
    JSON.stringify(form) !== JSON.stringify(saved) || pendingSamples.length === 3 || removeUserIds.length > 0;

  function play(wavBase64: string) {
    playing.current?.pause();
    const audio = new Audio(`data:audio/wav;base64,${wavBase64}`);
    playing.current = audio;
    void audio.play().catch(() => toast({ title: "Could not play the recording", variant: "destructive" }));
  }

  async function playStored(no: number) {
    const res = await fetch(`/api/ai-assistant/samples/${no}`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.wavBase64) play(data.wavBase64);
    else toast({ title: "No stored sample", description: data.error || "", variant: "destructive" });
  }

  async function recordSamples() {
    const samples: string[] = [];
    // The assistant must not hear (or answer) the samples.
    holdMicrophone(true);
    try {
      for (let i = 0; i < 3; i++) {
        setRecording(i + 1);
        toast({ title: `Sample ${i + 1} of 3`, description: `Speak naturally for about ${SAMPLE_SECONDS} seconds.` });
        const clip = await recordVoiceSample(SAMPLE_SECONDS, (time, rms) => {
          setElapsed(time);
          setLevel(Math.min(100, rms * 400));
        });
        samples.push(clip.wavBase64);
      }
      setPendingSamples(samples);
      // Recording a voice means "only this voice" — when the voice check can enforce it.
      if (isAdmin && engineReady && form.voiceAccessMode === "standard") setForm((f) => ({ ...f, voiceAccessMode: "personal" }));
      toast({ title: "3 samples recorded", description: "Play them back if you like, then press Save to store them." });
    } catch (err: any) {
      toast({ title: `Sample ${samples.length + 1} was not recorded`, description: err.message, variant: "destructive" });
    } finally {
      setRecording(null);
      setLevel(0);
      holdMicrophone(false);
    }
  }

  async function testVoice() {
    setTestStatus("Listening… say a sentence");
    holdMicrophone(true);
    try {
      const clip = await recordVoiceSample(2.6, (time, rms) => {
        setElapsed(time);
        setLevel(Math.min(100, rms * 400));
      }, 1.2);
      setTestStatus("Checking…");
      const res = await fetch("/api/ai-assistant/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wavBase64: clip.wavBase64 }),
      });
      const data = await res.json().catch(() => ({}));
      setTestStatus(data.error || data.status || (res.ok ? "Speaker Verified" : "Unauthorized Speaker"));
    } catch (err: any) {
      setTestStatus(err.message || "Voice test failed");
    } finally {
      setLevel(0);
      holdMicrophone(false);
    }
  }

  /** Say the wake word: shows what speech recognition heard and whether it wakes the assistant. */
  async function testWakeByVoice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setWakeResult("This browser has no speech recognition. Use Chrome or Edge.");
      return;
    }
    setWakeHeard("");
    setWakeResult("Listening… say the wake word, e.g. “" + (form.agentName || "AI Agent") + " open invoices”");
    setWakeListening(true);
    holdMicrophone(true);
    try {
      const heard = await new Promise<string>((resolve) => {
        const rec = new SR();
        rec.lang = speechLang();
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        let text = "";
        const timer = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } }, 6000);
        rec.onresult = (e: any) => { text = String(e.results?.[0]?.[0]?.transcript || ""); };
        rec.onerror = () => undefined;
        rec.onend = () => { clearTimeout(timer); resolve(text); };
        try { rec.start(); } catch { clearTimeout(timer); resolve(""); }
      });
      setWakeTest(heard);
      if (!heard.trim()) {
        setWakeResult("Nothing was heard. Check the microphone and try again.");
        return;
      }
      const matched = matchAssistantWake(heard, identityFromForm());
      if (matched.hit) {
        setWakeResult(`Heard “${heard}” — wake detected${matched.followOn ? `. Command: ${matched.followOn}` : ""}.`);
      } else {
        setWakeHeard(firstWords(heard));
        setWakeResult(`Heard “${heard}” — this would NOT wake ${form.agentName || "the assistant"}.`);
      }
    } finally {
      setWakeListening(false);
      holdMicrophone(false);
    }
  }

  /** "aaron open invoices" heard as "add on open invoices": the start ("add on") is how this voice says the name. */
  function firstWords(heard: string): string {
    const words = heard.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter(Boolean);
    const nameWords = Math.max(1, (form.agentName || "x").trim().split(/\s+/).length);
    return words.slice(0, Math.min(words.length, nameWords + 1)).join(" ");
  }

  function addHeardAsAlias(alias: string) {
    const list = form.aliases.split(",").map((item) => item.trim()).filter(Boolean);
    if (!alias || list.some((a) => a.toLowerCase() === alias.toLowerCase())) return;
    setForm({ ...form, aliases: [...list, alias].join(", ") });
    setWakeHeard("");
    setWakeResult(`“${alias}” added as an alias. Press Save, then test again.`);
  }

  async function hearName() {
    const name = form.agentName || "AI Agent";
    try {
      await unlockVoiceAudio("settings_hear_voice");
      await speakText(`Hi, ${name} here.`);
    } catch {
      toast({ title: "Could not play the voice", variant: "destructive" });
    }
  }

  async function saveAll(next = form) {
    setSaving(true);
    const done: string[] = [];
    const problems: string[] = [];
    try {
      // 1. Voices first, so a voice-locked mode is saved only with a voice on file.
      for (const userId of removeUserIds) {
        const res = await fetch(`/api/ai-assistant/voices/${userId}`, { method: "DELETE", credentials: "include" });
        if (res.ok) done.push("voice removed");
        else problems.push((await res.json().catch(() => ({}))).error || "Could not remove a voice.");
      }
      if (pendingSamples.length === 3) {
        const res = await fetch("/api/ai-assistant/samples", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: user?.username || "Authorized Voice", samples: pendingSamples }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          done.push("voice samples saved");
          setPendingSamples([]);
          if (!data.enrolled && data.message) toast({ title: "Voice samples saved", description: data.message });
        } else {
          problems.push(data.error || "Your voice samples could not be saved.");
        }
      }
      // 2. The configuration (administrators only).
      if (isAdmin) {
        const put = (cfg: typeof next) => fetch("/api/ai-assistant", {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...cfg, aliases: cfg.aliases.split(",").map((item) => item.trim()).filter(Boolean) }),
        });
        let res = await put(next);
        let data = await res.json().catch(() => ({}));
        if (res.status === 409 && next.voiceAccessMode !== saved.voiceAccessMode) {
          // The voice lock can't be turned on yet: save everything else, keep voice access as it was.
          problems.push(data.error || "Voice access was not changed.");
          res = await put({ ...next, voiceAccessMode: saved.voiceAccessMode });
          data = await res.json().catch(() => ({}));
        }
        if (res.ok) {
          setAssistantIdentity(data);
          done.push(`${data.agentName} settings saved`);
        } else {
          problems.push(data.error || "Settings could not be saved.");
        }
      }
      setRemoveUserIds([]);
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

  const busy = recording !== null || wakeListening || saving;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Bot className="h-4 w-4 text-blue-600" /> AI Assistant</CardTitle>
        <CardDescription>
          Stored for this company. Other companies keep their own name. Default is AI Agent. Changes apply after you press Save.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* ── Name and behaviour ── */}
        <section className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>AI Agent Name</Label>
              <Input value={form.agentName} disabled={!isAdmin} onChange={(e) => setForm({ ...form, agentName: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Wake Word and Pronunciation Aliases</Label>
              <Input value={form.aliases} disabled={!isAdmin} placeholder="other spellings, comma separated" onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
            </div>
          </div>

          {/* Test the wake word right after typing it (nothing is saved by testing). */}
          <div className="rounded border bg-slate-50 px-3 py-3 space-y-2">
            <Label className="text-xs text-muted-foreground">Test Wake Word</Label>
            <div className="flex flex-wrap gap-2">
              <Input className="flex-1 min-w-[220px] bg-white" value={wakeTest} placeholder={`Type: ${form.agentName} open invoices`} onChange={(e) => setWakeTest(e.target.value)} />
              <Button type="button" variant="outline" disabled={busy} onClick={() => {
                const matched = matchAssistantWake(wakeTest, identityFromForm());
                setWakeHeard("");
                setWakeResult(matched.hit ? `Wake detected${matched.followOn ? `. Command: ${matched.followOn}` : ""}` : "Wake word not found");
              }}>Test Text</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => void testWakeByVoice()}>
                <Mic className="h-4 w-4 mr-1" /> {wakeListening ? "Listening…" : "Say It"}
              </Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => void hearName()}>
                <Volume2 className="h-4 w-4 mr-1" /> Hear Voice
              </Button>
            </div>
            {wakeResult && <p className="text-sm">{wakeResult}</p>}
            {wakeHeard && isAdmin && (
              <Button type="button" size="sm" variant="secondary" onClick={() => addHeardAsAlias(wakeHeard)}>
                <Plus className="h-3.5 w-3.5 mr-1" /> Add “{wakeHeard}” as an alias
              </Button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>AI Speaking Voice</Label>
              <Select value={form.speakingVoice} onValueChange={(speakingVoice) => setForm({ ...form, speakingVoice })} disabled={!isAdmin}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default</SelectItem>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="male">Male</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Who Can Wake and Command by Voice</Label>
              <Select value={form.voiceAccessMode} onValueChange={(voiceAccessMode: VoiceAccessMode) => setForm({ ...form, voiceAccessMode })} disabled={!isAdmin}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">Anyone signed in (no voice check)</SelectItem>
                  <SelectItem value="personal" disabled={engineReady === false}>Only my recorded voice</SelectItem>
                  <SelectItem value="restricted" disabled={engineReady === false}>Only recorded company voices</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <Label>Continuous Listening</Label>
            <Switch checked={form.continuousListening} disabled={!isAdmin} onCheckedChange={(continuousListening) => setForm({ ...form, continuousListening })} />
          </div>
          <div className="flex items-center justify-between">
            <Label>Allow Interruptions</Label>
            <Switch checked={form.allowInterruptions} disabled={!isAdmin} onCheckedChange={(allowInterruptions) => setForm({ ...form, allowInterruptions })} />
          </div>
        </section>

        {/* ── Voice samples ── */}
        <section className="space-y-3 border-t pt-4">
          <div className="flex items-center gap-2 text-sm font-medium"><Mic className="h-4 w-4" /> Voice Samples</div>
          {engineReady === false && (
            <div className="flex gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Voice recognition is not running on the server yet. You can record and save your samples now — they are
                stored in the database and used as soon as it runs. Until then anyone signed in can use voice.
              </span>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Record three samples of about {SAMPLE_SECONDS} seconds each, speaking normally. They are stored encrypted for this company.
            Status:{" "}
            <b>
              {recording
                ? `Recording sample ${recording} of 3 · ${elapsed.toFixed(1)}s`
                : pendingSamples.length === 3
                  ? "Recorded — press Save"
                  : myVoice
                    ? myVoice.enrolled ? "Saved and recognised" : `${myVoice.samples} samples saved`
                    : "Not recorded"}
            </b>
          </p>
          <div className="h-3 rounded bg-slate-100 overflow-hidden">
            <div className="h-full bg-blue-600 transition-[width]" style={{ width: `${Math.max(2, level)}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void recordSamples()}>
              <Mic className="h-4 w-4 mr-1" /> {myVoice || pendingSamples.length ? "Record Again" : "Record 3 Samples"}
            </Button>
            {pendingSamples.length === 3 && (
              <>
                {pendingSamples.map((wav, i) => (
                  <Button key={i} type="button" variant="ghost" size="sm" onClick={() => play(wav)}><Play className="h-3.5 w-3.5 mr-1" /> Sample {i + 1}</Button>
                ))}
                <Button type="button" variant="ghost" size="sm" onClick={() => setPendingSamples([])}><Undo2 className="h-3.5 w-3.5 mr-1" /> Discard</Button>
              </>
            )}
            {pendingSamples.length === 0 && myVoice && myVoice.samples > 0 && [1, 2, 3].slice(0, myVoice.samples).map((no) => (
              <Button key={no} type="button" variant="ghost" size="sm" onClick={() => void playStored(no)}><Play className="h-3.5 w-3.5 mr-1" /> Saved {no}</Button>
            ))}
            <Button type="button" variant="outline" disabled={busy || engineReady === false || !voices.some((v) => v.enrolled)} onClick={() => void testVoice()}>
              <ShieldCheck className="h-4 w-4 mr-1" /> Test Voice Recognition
            </Button>
            {testStatus && <span className="text-sm">{testStatus}</span>}
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">Stored Voices</Label>
            {voices.length === 0 && <p className="text-sm text-muted-foreground">No voices recorded.</p>}
            {voices.map((row) => {
              const marked = removeUserIds.includes(row.userId);
              const canRemove = isAdmin || row.userId === user?.id;
              return (
                <div key={row.userId} className={`flex items-center justify-between rounded border px-3 py-2 text-sm ${marked ? "opacity-60 line-through" : ""}`}>
                  <span>
                    {row.displayName}{row.userId === user?.id ? " (you)" : ""} · {marked
                      ? "removed on Save"
                      : `${row.samples ? `${row.samples} samples saved` : "learnt earlier"}${row.enrolled ? " · recognised" : " · waiting for voice recognition"}`}
                  </span>
                  {canRemove && (
                    <Button type="button" variant="outline" size="sm" onClick={() => setRemoveUserIds((ids) => (marked ? ids.filter((id) => id !== row.userId) : [...ids, row.userId]))}>
                      {marked ? <><Undo2 className="h-3.5 w-3.5 mr-1" /> Keep</> : <><Trash2 className="h-3.5 w-3.5 mr-1" /> Remove</>}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">Voice check does not replace login, permissions, or approval.</p>
        </section>

        {/* ── One save for everything ── */}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button type="button" disabled={busy || !dirty} onClick={() => void saveAll()}>
            <Save className="h-4 w-4 mr-1" /> {saving ? "Saving…" : "Save"}
          </Button>
          {isAdmin && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => setForm(EMPTY)}>
              <RotateCcw className="h-4 w-4 mr-1" /> Restore Defaults
            </Button>
          )}
          {dirty && !saving && <span className="self-center text-xs text-muted-foreground">Unsaved changes</span>}
        </div>
      </CardContent>
    </Card>
  );
}
