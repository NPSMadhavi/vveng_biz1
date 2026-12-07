import { useEffect, useState } from "react";
import { Bot, Mic, Save, ShieldCheck, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { setAssistantIdentity, matchAssistantWake, type VoiceAccessMode } from "@/lib/assistant-identity";
import { recordVoiceSample } from "@/lib/voice-sample";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

type Speaker = { id: number; userId: number; displayName: string; model: string; status: string };

const EMPTY = {
  agentName: "Veda",
  aliases: "",
  speakingVoice: "default",
  voiceAccessMode: "standard" as VoiceAccessMode,
  continuousListening: true,
  allowInterruptions: true,
};

export function AiAssistantSettings() {
  const { isAdmin, user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [status, setStatus] = useState("Not Enrolled");
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [wakeTest, setWakeTest] = useState("");
  const [wakeResult, setWakeResult] = useState("");

  async function load() {
    const res = await fetch("/api/ai-assistant", { credentials: "include" });
    if (!res.ok) return;
    const data = await res.json();
    setForm({
      agentName: data.agentName || "Veda",
      aliases: (data.aliases || []).join(", "),
      speakingVoice: data.speakingVoice || "default",
      voiceAccessMode: data.voiceAccessMode || "standard",
      continuousListening: data.continuousListening !== false,
      allowInterruptions: data.allowInterruptions !== false,
    });
    setSpeakers(data.speakers || []);
    setAssistantIdentity(data);
    if ((data.speakers || []).some((row: Speaker) => row.userId === user?.id)) setStatus("Enrolled");
  }

  useEffect(() => { void load(); }, [user?.id]);

  async function save(next = form) {
    const res = await fetch("/api/ai-assistant", {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...next, aliases: next.aliases.split(",").map((item) => item.trim()).filter(Boolean) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast({ title: "Could not save", description: data.error || "Save failed", variant: "destructive" });
      return;
    }
    setAssistantIdentity(data);
    toast({ title: "Assistant saved", description: `${data.agentName} is active for this company.` });
  }

  async function enroll() {
    setBusy(true);
    const samples: string[] = [];
    try {
      for (let i = 0; i < 3; i++) {
        setStatus("Recording");
        toast({ title: `Sample ${i + 1} of 3`, description: "Speak naturally for about 12 seconds." });
        const clip = await recordVoiceSample(12, (time, rms) => {
          setElapsed(time);
          setLevel(Math.min(100, rms * 400));
        });
        samples.push(clip.wavBase64);
      }
      setStatus("Processing");
      const res = await fetch("/api/ai-assistant/enroll", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: user?.username || "Authorized Voice", samples, consentRetainAudio: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Enrollment failed");
      setStatus("Enrolled");
      await load();
      toast({ title: "Voice enrolled", description: "Raw recordings were not kept." });
    } catch (err: any) {
      setStatus("Not Enrolled");
      toast({ title: "Enrollment rejected", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
      setLevel(0);
    }
  }

  async function testVoice() {
    setStatus("Recording");
    try {
      const clip = await recordVoiceSample(2.2, (time, rms) => {
        setElapsed(time);
        setLevel(Math.min(100, rms * 400));
      }, 1.2);
      setStatus("Processing");
      const res = await fetch("/api/ai-assistant/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wavBase64: clip.wavBase64 }),
      });
      const data = await res.json().catch(() => ({}));
      setStatus(data.status || (res.ok ? "Speaker Verified" : "Unauthorized Speaker"));
    } catch (err: any) {
      setStatus("Unauthorized Speaker");
      toast({ title: "Voice test failed", description: err.message, variant: "destructive" });
    }
  }

  async function removeSpeaker(id: number) {
    await fetch(`/api/ai-assistant/speakers/${id}`, { method: "DELETE", credentials: "include" });
    setStatus("Not Enrolled");
    await load();
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Bot className="h-4 w-4 text-blue-600" /> AI Agent Name</CardTitle>
          <CardDescription>Stored for this company. Other companies keep their own name. Default is Veda.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label>AI Agent Name</Label>
            <Input value={form.agentName} disabled={!isAdmin} onChange={(e) => setForm({ ...form, agentName: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Wake Word and Pronunciation Aliases</Label>
            <Input value={form.aliases} disabled={!isAdmin} placeholder="no-va, nowva" onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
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
              <Label>Voice Access Mode</Label>
              <Select value={form.voiceAccessMode} onValueChange={(voiceAccessMode: VoiceAccessMode) => setForm({ ...form, voiceAccessMode })} disabled={!isAdmin}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">Standard — any signed-in user</SelectItem>
                  <SelectItem value="personal">Personal — only my enrolled voice</SelectItem>
                  <SelectItem value="restricted">Restricted — enrolled company speakers</SelectItem>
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
          <div className="flex gap-2">
            <Button type="button" disabled={!isAdmin} onClick={() => void save()}><Save className="h-4 w-4 mr-1" /> Save Configuration</Button>
            <Button type="button" variant="outline" disabled={!isAdmin} onClick={() => { setForm(EMPTY); void save(EMPTY); }}>Restore Defaults</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Mic className="h-4 w-4" /> Record Voice Sample</CardTitle>
          <CardDescription>Three samples, about 12 seconds each. Status: {status}. {elapsed.toFixed(1)}s</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="h-10 rounded bg-slate-100 overflow-hidden flex items-end">
            <div className="bg-blue-600 w-full" style={{ height: `${Math.max(4, level)}%` }} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => void enroll()}>{busy ? status : "Record 3 Samples"}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void testVoice()}><ShieldCheck className="h-4 w-4 mr-1" /> Test Voice Recognition</Button>
          </div>
          <p className="text-xs text-muted-foreground">Voice check does not replace login, permissions, or approval.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Manage Authorized Speakers</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {speakers.length === 0 && <p className="text-sm text-muted-foreground">Not Enrolled</p>}
          {speakers.map((speaker) => (
            <div key={speaker.id} className="flex items-center justify-between rounded border px-3 py-2 text-sm">
              <span>{speaker.displayName} · {speaker.status}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void removeSpeaker(speaker.id)}><Trash2 className="h-3.5 w-3.5 mr-1" /> Remove</Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Test Wake Word</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Input value={wakeTest} placeholder={`Try: ${form.agentName} open invoices`} onChange={(e) => setWakeTest(e.target.value)} />
          <Button type="button" variant="outline" onClick={() => {
            const matched = matchAssistantWake(wakeTest, {
              agentName: form.agentName || "Veda",
              aliases: form.aliases.split(",").map((item) => item.trim()).filter(Boolean),
              speakingVoice: form.speakingVoice,
              voiceAccessMode: form.voiceAccessMode,
              continuousListening: form.continuousListening,
              allowInterruptions: form.allowInterruptions,
            });
            setWakeResult(matched.hit ? `Wake detected${matched.followOn ? `. Command: ${matched.followOn}` : ""}` : "Wake word not found");
          }}>Test Wake Word</Button>
          {wakeResult && <p className="text-sm">{wakeResult}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
