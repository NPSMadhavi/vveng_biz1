import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Plus, Trash2, UserCheck, Edit2, Phone, Mail, KeyRound, Copy, Check, RefreshCw, ShieldCheck, Eye, EyeOff, Send, Camera, MapPin, Upload, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { GoogleMapsLocationPicker, GoogleMapsPreview } from "@/components/google-maps-location-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface CustomerSupervisorInput {
  id?: number;
  name: string;
  mobile: string;
  email: string;
  worksite?: string;
  worksiteId?: number | null;
  siteAddress?: string;
  latitude?: number | null;
  longitude?: number | null;
  radius?: number;
  profilePhoto?: string | null;
  username?: string | null;
  password?: string | null;
  hasPassword?: boolean;
}

export interface GeneratedSupervisorCredential {
  id: number;
  name: string;
  username: string;
  temporaryPassword: string;
}

interface Props {
  customerId?: number;
  value: CustomerSupervisorInput[];
  onChange: (supervisors: CustomerSupervisorInput[]) => void;
}

export function CustomerSupervisorsField({ customerId, value, onChange }: Props) {
  const { toast } = useToast();
  const visibleSupervisors = (value || []).filter((s) => s.name && s.name.trim().length > 0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<CustomerSupervisorInput>({
    name: "",
    mobile: "",
    email: "",
    worksite: "",
    siteAddress: "",
    latitude: null,
    longitude: null,
    radius: 100,
    profilePhoto: null,
  });
  const [radiusMode, setRadiusMode] = useState<"50" | "100" | "200" | "500" | "custom">("100");
  const [nameError, setNameError] = useState("");

  // Key / Reset Password modal state
  const [credModalSup, setCredModalSup] = useState<CustomerSupervisorInput | null>(null);
  const [resetting, setResetting] = useState(false);
  const [newTempPassword, setNewTempPassword] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const openAdd = () => {
    setEditIndex(null);
    setDraft({
      name: "",
      mobile: "",
      email: "",
      worksite: "",
      siteAddress: "",
      latitude: null,
      longitude: null,
      radius: 100,
      profilePhoto: null,
    });
    setRadiusMode("100");
    setNameError("");
    setModalOpen(true);
  };

  const openEdit = (index: number) => {
    const sup = visibleSupervisors[index];
    const r = Number(sup.radius) || 100;
    setEditIndex(index);
    setDraft({
      id: sup.id,
      name: sup.name || "",
      mobile: sup.mobile || "",
      email: sup.email || "",
      worksite: sup.worksite || "",
      worksiteId: sup.worksiteId ?? null,
      siteAddress: sup.siteAddress || "",
      latitude: sup.latitude ?? null,
      longitude: sup.longitude ?? null,
      radius: r,
      profilePhoto: sup.profilePhoto || null,
      username: sup.username,
      hasPassword: sup.hasPassword,
    });
    setRadiusMode(r === 50 || r === 100 || r === 200 || r === 500 ? (String(r) as any) : "custom");
    setNameError("");
    setModalOpen(true);
  };

  const handleSaveDraft = () => {
    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setNameError("Supervisor name is required");
      return;
    }
    const item: CustomerSupervisorInput = {
      id: draft.id,
      name: trimmedName,
      mobile: draft.mobile.trim(),
      email: draft.email.trim(),
      worksite: (draft.worksite || "").trim(),
      worksiteId: draft.worksiteId ?? null,
      siteAddress: (draft.siteAddress || "").trim(),
      latitude: typeof draft.latitude === "number" ? draft.latitude : null,
      longitude: typeof draft.longitude === "number" ? draft.longitude : null,
      radius: Math.max(10, Number(draft.radius) || 100),
      profilePhoto: draft.profilePhoto || null,
      username: draft.username,
      hasPassword: draft.hasPassword,
    };
    if (editIndex !== null) {
      const next = [...visibleSupervisors];
      next[editIndex] = item;
      onChange(next);
    } else {
      onChange([...visibleSupervisors, item]);
    }
    setModalOpen(false);
  };

  const handleRemove = (index: number) => {
    onChange(visibleSupervisors.filter((_, i) => i !== index));
  };

  const handleCopy = (text: string, key: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast({ title: "Copied", description: `${label} copied to clipboard` });
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleResetPassword = async () => {
    if (!customerId || !credModalSup?.id) return;
    setResetting(true);
    try {
      const res = await fetch(`/api/customers/${customerId}/supervisors/${credModalSup.id}/reset-password`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reset password");
      setNewTempPassword(data.temporaryPassword);
      // Update username in list if it was newly generated
      const next = visibleSupervisors.map((s) =>
        s.id === credModalSup.id ? { ...s, username: data.username, hasPassword: true } : s,
      );
      onChange(next);
      setCredModalSup((prev) => (prev ? { ...prev, username: data.username, hasPassword: true } : prev));
      toast({ title: "Password Reset", description: "New temporary password generated." });
    } catch (err: any) {
      toast({ title: "Error", description: err?.message || "Failed to reset password", variant: "destructive" });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-2.5 border rounded-lg p-3.5 bg-slate-50/70">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-primary" />
          <Label className="text-sm font-semibold">Supervisors</Label>
          {visibleSupervisors.length > 0 && (
            <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
              {visibleSupervisors.length}
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={openAdd}
          className="h-7 px-2.5 text-xs gap-1"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Supervisor
        </Button>
      </div>

      {visibleSupervisors.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No supervisors added yet. Click &quot;Add Supervisor&quot; to add one or more supervisors.
        </p>
      ) : (
        <div className="space-y-2">
          {visibleSupervisors.map((sup, idx) => (
            <div
              key={sup.id ?? idx}
              className="flex items-center justify-between gap-3 bg-white p-2.5 rounded-md border"
            >
              <div className="h-9 w-9 rounded-full border bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-slate-600">
                {sup.profilePhoto ? (
                  <img src={sup.profilePhoto} alt={sup.name} className="h-full w-full object-cover" />
                ) : (
                  sup.name.charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-xs text-slate-900 truncate">{sup.name}</span>
                  {sup.username && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                      @{sup.username}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-[11px] text-muted-foreground">
                  {sup.mobile && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {sup.mobile}
                    </span>
                  )}
                  {sup.email && (
                    <span className="inline-flex items-center gap-1 truncate">
                      <Mail className="h-3 w-3" />
                      {sup.email}
                    </span>
                  )}
                  {sup.worksite && (
                    <span className="inline-flex items-center gap-1 truncate">
                      <MapPin className="h-3 w-3" />
                      {sup.worksite}
                      {sup.radius ? ` (${sup.radius}m)` : ""}
                    </span>
                  )}
                  {sup.siteAddress && (
                    <span className="truncate text-[11px] text-muted-foreground" title={sup.siteAddress}>
                      {sup.siteAddress}
                    </span>
                  )}
                  {typeof sup.latitude === "number" && typeof sup.longitude === "number" && (
                    <div className="w-full mt-1.5">
                      <GoogleMapsPreview
                        latitude={sup.latitude}
                        longitude={sup.longitude}
                        radius={sup.radius || 100}
                        heightClass="h-24"
                      />
                    </div>
                  )}
                  {!sup.mobile && !sup.email && !sup.worksite && <span>No contact details</span>}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {customerId && sup.id && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setNewTempPassword(null);
                      setCredModalSup(sup);
                    }}
                    className="h-7 w-7 text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                    title="Login Credentials & Reset Password"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => openEdit(idx)}
                  className="h-7 w-7 text-slate-600 hover:text-slate-900"
                  title="Edit supervisor"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => handleRemove(idx)}
                  className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                  title="Remove supervisor"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Supervisor Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editIndex !== null ? "Edit Supervisor" : "Add Supervisor"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {/* 1. Profile Photo */}
            <div className="flex items-center gap-3.5">
              <div className="h-14 w-14 rounded-full border-2 border-dashed border-slate-300 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center text-slate-400">
                {draft.profilePhoto ? (
                  <img src={draft.profilePhoto} alt="Supervisor" className="h-full w-full object-cover" />
                ) : (
                  <Camera className="h-5 w-5" />
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Profile Photo</Label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium bg-white hover:bg-slate-50 cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === "string") {
                            setDraft((p) => ({ ...p, profilePhoto: reader.result as string }));
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                  {draft.profilePhoto && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDraft((p) => ({ ...p, profilePhoto: null }))}
                      className="h-7 px-2 text-xs text-destructive"
                    >
                      <X className="h-3.5 w-3.5 mr-1" />
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* 2. Site Location */}
            <div className="space-y-1.5">
              <Label>Site Location</Label>
              <GoogleMapsLocationPicker
                value={{
                  address: draft.siteAddress || "",
                  latitude: draft.latitude ?? null,
                  longitude: draft.longitude ?? null,
                }}
                radius={draft.radius || 100}
                onChange={(loc) =>
                  setDraft((p) => ({
                    ...p,
                    siteAddress: loc.address,
                    latitude: loc.latitude,
                    longitude: loc.longitude,
                  }))
                }
              />
            </div>

            {/* 3. Coordinates (Read-only) */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Latitude</Label>
                <Input
                  value={typeof draft.latitude === "number" ? draft.latitude.toFixed(6) : ""}
                  readOnly
                  placeholder="Auto-filled from map"
                  className="bg-muted/40 text-xs font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Longitude</Label>
                <Input
                  value={typeof draft.longitude === "number" ? draft.longitude.toFixed(6) : ""}
                  readOnly
                  placeholder="Auto-filled from map"
                  className="bg-muted/40 text-xs font-mono"
                />
              </div>
            </div>

            {/* 4. Supervisor Name * */}
            <div className="space-y-1.5">
              <Label>Supervisor Name *</Label>
              <Input
                value={draft.name}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, name: e.target.value }));
                  if (nameError) setNameError("");
                }}
                placeholder="Enter supervisor full name"
              />
              {nameError && (
                <p className="text-xs text-destructive">{nameError}</p>
              )}
            </div>

            {/* 5. Mobile Number */}
            <div className="space-y-1.5">
              <Label>Mobile Number</Label>
              <Input
                value={draft.mobile}
                onChange={(e) => setDraft((p) => ({ ...p, mobile: e.target.value }))}
                placeholder="Enter mobile number"
              />
            </div>

            {/* 6. Email */}
            <div className="space-y-1.5">
              <Label>Email</Label>
              <Input
                type="email"
                value={draft.email}
                onChange={(e) => setDraft((p) => ({ ...p, email: e.target.value }))}
                placeholder="Enter email address"
              />
            </div>

            {/* 7. Worksite */}
            <div className="space-y-1.5">
              <Label>Worksite</Label>
              <Input
                value={draft.worksite || ""}
                onChange={(e) => setDraft((p) => ({ ...p, worksite: e.target.value }))}
                placeholder="e.g. Singapore Head Office, Warehouse A"
              />
            </div>

            {/* 8. Allowed Radius */}
            <div className="space-y-1.5">
              <Label>Allowed Radius (meters)</Label>
              <div className="flex items-center gap-2">
                <Select
                  value={radiusMode}
                  onValueChange={(v: any) => {
                    setRadiusMode(v);
                    if (v !== "custom") {
                      setDraft((p) => ({ ...p, radius: Number(v) }));
                    }
                  }}
                >
                  <SelectTrigger className="flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="50">50 meters</SelectItem>
                    <SelectItem value="100">100 meters</SelectItem>
                    <SelectItem value="200">200 meters</SelectItem>
                    <SelectItem value="500">500 meters</SelectItem>
                    <SelectItem value="custom">Custom radius</SelectItem>
                  </SelectContent>
                </Select>
                {radiusMode === "custom" && (
                  <Input
                    type="number"
                    min={10}
                    max={50000}
                    className="w-28"
                    value={draft.radius || ""}
                    onChange={(e) => setDraft((p) => ({ ...p, radius: Number(e.target.value) || 100 }))}
                    placeholder="Meters"
                  />
                )}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleSaveDraft}>
              {editIndex !== null ? "Save Changes" : "Add Supervisor"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Supervisor Credentials & Reset Password Dialog */}
      <Dialog open={!!credModalSup} onOpenChange={(open) => { if (!open) setCredModalSup(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber-600" />
              Supervisor Login Credentials
            </DialogTitle>
          </DialogHeader>
          {credModalSup && (
            <div className="space-y-4 py-2">
              <div className="p-3 rounded-lg bg-slate-50 border text-xs">
                <div className="font-semibold text-slate-900">{credModalSup.name}</div>
                {credModalSup.email && <div className="text-muted-foreground mt-0.5">{credModalSup.email}</div>}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Username</Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={credModalSup.username || "Not generated yet"}
                    className="font-mono text-xs bg-slate-50"
                  />
                  {credModalSup.username && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleCopy(credModalSup.username!, "sup-user", "Username")}
                      className="h-9 px-3 gap-1 text-xs shrink-0"
                    >
                      {copiedKey === "sup-user" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      Copy
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">Password</div>
                    <div className="text-[11px] text-muted-foreground">
                      Passwords are securely hashed and cannot be viewed.
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={resetting}
                    onClick={handleResetPassword}
                    className="h-8 text-xs gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                    {resetting ? "Resetting..." : "Reset Password"}
                  </Button>
                </div>

                {newTempPassword && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                    <div className="text-[11px] font-semibold text-emerald-800">
                      New Temporary Password (copy now — shown only once):
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        readOnly
                        value={newTempPassword}
                        className="font-mono text-xs bg-white font-bold text-slate-900"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleCopy(newTempPassword, "sup-pass", "Temporary Password")}
                        className="h-9 px-3 gap-1 text-xs shrink-0"
                      >
                        {copiedKey === "sup-pass" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        Copy
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCredModalSup(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SupervisorCredentialsCreatedDialog({
  credentials,
  onClose,
}: {
  credentials: GeneratedSupervisorCredential[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (text: string, key: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(key);
    toast({ title: "Copied", description: `${label} copied to clipboard` });
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <Dialog open={credentials.length > 0} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-emerald-700">
            <ShieldCheck className="h-5 w-5" />
            Supervisor Login Credentials Generated
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <p className="text-xs text-muted-foreground">
            Please copy and share these credentials with the supervisor(s). For security, temporary passwords are shown <strong>only once</strong>.
          </p>
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {credentials.map((c) => (
              <div key={c.id} className="p-3 rounded-lg border bg-slate-50 space-y-2">
                <div className="font-semibold text-xs text-slate-900">{c.name}</div>
                <div className="grid grid-cols-[75px_1fr_auto] items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Username:</span>
                  <code className="font-mono font-semibold bg-white px-2 py-1 rounded border truncate">{c.username}</code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => handleCopy(c.username, `u-${c.id}`, "Username")}
                  >
                    {copiedId === `u-${c.id}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </Button>
                </div>
                <div className="grid grid-cols-[75px_1fr_auto] items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Password:</span>
                  <code className="font-mono font-bold bg-amber-50 text-amber-900 px-2 py-1 rounded border border-amber-200 truncate">
                    {c.temporaryPassword}
                  </code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => handleCopy(c.temporaryPassword, `p-${c.id}`, "Password")}
                  >
                    {copiedId === `p-${c.id}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CustomerSupervisorsCredentialsModal({
  customer,
  onClose,
  onSaved,
}: {
  customer: { id: number; name: string; supervisors?: CustomerSupervisorInput[] } | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { toast } = useToast();
  const supervisors = customer?.supervisors || [];
  const [edits, setEdits] = useState<Record<number, { username: string; password: string }>>({});
  const [showPass, setShowPass] = useState<Record<number, boolean>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [sendingEmailId, setSendingEmailId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const getEdit = (sup: CustomerSupervisorInput) => {
    if (!sup.id) return { username: sup.username || "", password: sup.password || "" };
    return edits[sup.id] ?? { username: sup.username || "", password: sup.password || "" };
  };

  const setEditField = (id: number, field: "username" | "password", val: string, sup: CustomerSupervisorInput) => {
    setEdits((prev) => {
      const cur = prev[id] ?? { username: sup.username || "", password: sup.password || "" };
      return { ...prev, [id]: { ...cur, [field]: val } };
    });
  };

  const handleGenerate = (sup: CustomerSupervisorInput) => {
    if (!sup.id) return;
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%";
    let res = "";
    for (let i = 0; i < 10; i++) {
      res += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setEditField(sup.id, "password", res, sup);
    setShowPass((prev) => ({ ...prev, [sup.id!]: true }));
    toast({ title: "Password Generated", description: "Click Save to apply the new password." });
  };

  const handleCopy = (text: string, key: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast({ title: "Copied", description: `${label} copied to clipboard` });
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSave = async (sup: CustomerSupervisorInput, sendEmail = true) => {
    if (!customer || !sup.id) return;
    const { username, password } = getEdit(sup);
    if (!username.trim()) {
      toast({ title: "Username Required", description: "Please enter a username", variant: "destructive" });
      return;
    }
    if (!password.trim()) {
      toast({ title: "Password Required", description: "Please enter a password", variant: "destructive" });
      return;
    }
    setSavingId(sup.id);
    try {
      const res = await fetch(`/api/customers/${customer.id}/supervisors/${sup.id}/credentials`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username: username.trim(), password: password.trim(), sendEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update credentials");
      toast({
        title: "Saved",
        description: data.emailSent
          ? `Credentials updated and emailed to ${sup.email}`
          : `Credentials updated for ${sup.name}`,
      });
      onSaved?.();
    } catch (err: any) {
      toast({ title: "Error", description: err?.message || "Failed to update credentials", variant: "destructive" });
    } finally {
      setSavingId(null);
    }
  };

  const handleResendEmail = async (sup: CustomerSupervisorInput) => {
    if (!customer || !sup.id) return;
    if (!sup.email) {
      toast({ title: "No Email", description: "No email address on this supervisor", variant: "destructive" });
      return;
    }
    setSendingEmailId(sup.id);
    try {
      const res = await fetch(`/api/customers/${customer.id}/supervisors/${sup.id}/send-email`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send email");
      toast({ title: "Email Sent", description: data.message || `Credentials emailed to ${sup.email}` });
    } catch (err: any) {
      toast({ title: "Email Failed", description: err?.message || "Failed to send email", variant: "destructive" });
    } finally {
      setSendingEmailId(null);
    }
  };

  return (
    <Dialog open={!!customer} onOpenChange={(open) => { if (!open) { setEdits({}); onClose(); } }}>
      <DialogContent className="max-w-lg p-0 overflow-hidden rounded-2xl border-0 shadow-2xl">
        <div className="bg-gradient-to-br from-blue-600 via-blue-700 to-blue-800 p-5 text-white">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
              <KeyRound className="h-5 w-5 text-white" />
            </div>
            <div>
              <h3 className="text-base font-bold">Supervisor Login Credentials</h3>
              <p className="text-xs text-blue-100">{customer?.name}</p>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4 bg-white max-h-[70vh] overflow-y-auto">
          {supervisors.length === 0 ? (
            <div className="text-center py-6 text-sm text-muted-foreground">
              No supervisors added for this customer yet. Edit the customer to add supervisors.
            </div>
          ) : (
            supervisors.map((sup) => {
              const { username, password } = getEdit(sup);
              const isVisible = sup.id ? (showPass[sup.id] ?? true) : true;
              return (
                <div key={sup.id ?? sup.name} className="p-3.5 rounded-xl border bg-slate-50/70 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{sup.name}</div>
                      {(sup.mobile || sup.email) && (
                        <div className="text-[11px] text-muted-foreground">
                          {[sup.mobile, sup.email].filter(Boolean).join(" • ")}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs">Username</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        value={username}
                        onChange={(e) => sup.id && setEditField(sup.id, "username", e.target.value, sup)}
                        placeholder="Enter username"
                        className="font-mono text-xs bg-white"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!username}
                        onClick={() => handleCopy(username, `u-${sup.id}`, "Username")}
                        className="h-9 px-2.5 text-xs shrink-0"
                      >
                        {copiedKey === `u-${sup.id}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs">Password</Label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Input
                          type={isVisible ? "text" : "password"}
                          value={password}
                          onChange={(e) => sup.id && setEditField(sup.id, "password", e.target.value, sup)}
                          placeholder="Enter password"
                          className="font-mono text-xs bg-amber-50/50 border-amber-300 pr-8"
                        />
                        <button
                          type="button"
                          onClick={() => sup.id && setShowPass((p) => ({ ...p, [sup.id!]: !isVisible }))}
                          className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                        >
                          {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!password}
                        onClick={() => handleCopy(password, `p-${sup.id}`, "Password")}
                        className="h-9 px-2.5 text-xs shrink-0"
                      >
                        {copiedKey === `p-${sup.id}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleGenerate(sup)}
                        className="h-9 px-2.5 text-xs gap-1 border-amber-300 text-amber-800 hover:bg-amber-50 shrink-0"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Generate
                      </Button>
                    </div>
                  </div>

                  {sup.id && (
                    <div className="flex justify-end gap-2 pt-1">
                      {sup.email && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={sendingEmailId === sup.id || savingId === sup.id}
                          onClick={() => handleResendEmail(sup)}
                          className="h-8 text-xs gap-1.5 border-blue-300 text-blue-700 hover:bg-blue-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {sendingEmailId === sup.id ? "Sending..." : "Resend Email"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingId === sup.id || sendingEmailId === sup.id}
                        onClick={() => handleSave(sup, true)}
                        className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {savingId === sup.id ? "Saving..." : sup.email ? "Save & Send Email" : "Save Credentials"}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <DialogFooter className="px-5 py-3 border-t bg-slate-50">
          <Button type="button" variant="outline" onClick={() => { setEdits({}); onClose(); }}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
