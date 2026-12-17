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
import { hasValidCoordinates, parseCoordinate } from "@/lib/google-maps";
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
  const [showCredPassword, setShowCredPassword] = useState(true);
  const [credUsername, setCredUsername] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [savingCreds, setSavingCreds] = useState(false);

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
      latitude: parseCoordinate(sup.latitude),
      longitude: parseCoordinate(sup.longitude),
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
      latitude: parseCoordinate(draft.latitude),
      longitude: parseCoordinate(draft.longitude),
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
      setCredUsername(data.username || "");
      setCredPassword(data.temporaryPassword || "");
      // Update username in list if it was newly generated
      const next = visibleSupervisors.map((s) =>
        s.id === credModalSup.id
          ? { ...s, username: data.username, password: data.temporaryPassword, hasPassword: true }
          : s,
      );
      onChange(next);
      setCredModalSup((prev) =>
        prev ? { ...prev, username: data.username, password: data.temporaryPassword, hasPassword: true } : prev,
      );
      toast({ title: "Password Reset", description: "New temporary password generated." });
    } catch (err: any) {
      toast({ title: "Error", description: err?.message || "Failed to reset password", variant: "destructive" });
    } finally {
      setResetting(false);
    }
  };

  const handleSaveCredentials = async () => {
    if (!customerId || !credModalSup?.id) return;
    const trimmedUser = credUsername.trim();
    const trimmedPass = credPassword.trim();
    if (!trimmedUser || !trimmedPass) {
      toast({ title: "Required", description: "Username and password cannot be empty.", variant: "destructive" });
      return;
    }
    setSavingCreds(true);
    try {
      const res = await fetch(`/api/customers/${customerId}/supervisors/${credModalSup.id}/credentials`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username: trimmedUser, password: trimmedPass }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update credentials");
      const next = visibleSupervisors.map((s) =>
        s.id === credModalSup.id
          ? { ...s, username: data.username, password: data.password, hasPassword: true }
          : s,
      );
      onChange(next);
      setCredModalSup((prev) =>
        prev ? { ...prev, username: data.username, password: data.password, hasPassword: true } : prev,
      );
      setNewTempPassword(null);
      toast({ title: "Saved", description: "Supervisor credentials updated." });
    } catch (err: any) {
      toast({ title: "Error", description: err?.message || "Failed to update credentials", variant: "destructive" });
    } finally {
      setSavingCreds(false);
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
                  {hasValidCoordinates(sup.latitude, sup.longitude) && (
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
                      setCredUsername(sup.username || "");
                      setCredPassword(sup.password || "");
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
        <DialogContent className="sm:max-w-[600px] gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.22)] [&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]">
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <UserCheck className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    {editIndex !== null ? "Edit Supervisor" : "Add Supervisor"}
                  </DialogTitle>
                  <p className="mt-1 text-[13px] text-[#64748B]">
                    Configure supervisor details and worksite location
                  </p>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* 1. Profile Photo */}
            <div className="flex items-center gap-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-[#CBD5E1] bg-white text-[#94A3B8]">
                {draft.profilePhoto ? (
                  <img src={draft.profilePhoto} alt="Supervisor" className="h-full w-full object-cover" />
                ) : (
                  <Camera className="h-5 w-5" />
                )}
              </div>
              <div className="space-y-1.5">
                <Label className="font-sans text-[14px] font-semibold text-[#334155]">Profile Photo</Label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]">
                    <Upload className="h-3.5 w-3.5 text-[#2563EB]" />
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
                      className="h-8 px-2.5 text-xs text-destructive"
                    >
                      <X className="mr-1 h-3.5 w-3.5" />
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* 2. Site Location — search or pin on map */}
            <div className="space-y-1.5">
              <Label className="font-sans text-[16px] font-semibold text-[#334155]">Site Location</Label>
              {modalOpen && (
                <GoogleMapsLocationPicker
                  key={`sup-map-${editIndex ?? "new"}-${modalOpen ? "open" : "closed"}`}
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
              )}
            </div>

            {/* 4. Supervisor Name * */}
            <div className="space-y-1.5">
              <Label className="font-sans text-[16px] font-semibold text-[#334155]">
                Supervisor Name <span className="text-[#EF4444]">*</span>
              </Label>
              <Input
                value={draft.name}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, name: e.target.value }));
                  if (nameError) setNameError("");
                }}
                placeholder="Enter supervisor full name"
                className="h-11 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]"
              />
              {nameError && (
                <p className="text-xs text-destructive">{nameError}</p>
              )}
            </div>

            {/* 5. Mobile Number & 6. Email */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="font-sans text-[16px] font-semibold text-[#334155]">Mobile Number</Label>
                <Input
                  value={draft.mobile}
                  onChange={(e) => setDraft((p) => ({ ...p, mobile: e.target.value }))}
                  placeholder="Enter mobile number"
                  className="h-11 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="font-sans text-[16px] font-semibold text-[#334155]">Email</Label>
                <Input
                  type="email"
                  value={draft.email}
                  onChange={(e) => setDraft((p) => ({ ...p, email: e.target.value }))}
                  placeholder="Enter email address"
                  className="h-11 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]"
                />
              </div>
            </div>

            {/* 7. Worksite & 8. Allowed Radius */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="font-sans text-[16px] font-semibold text-[#334155]">Worksite</Label>
                <Input
                  value={draft.worksite || ""}
                  onChange={(e) => setDraft((p) => ({ ...p, worksite: e.target.value }))}
                  placeholder="e.g. Singapore Head Office, Warehouse A"
                  className="h-11 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="font-sans text-[16px] font-semibold text-[#334155]">Allowed Radius (meters)</Label>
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
                    <SelectTrigger className="h-11 flex-1 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]">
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
                      className="h-11 w-24 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]"
                      value={draft.radius || ""}
                      onChange={(e) => setDraft((p) => ({ ...p, radius: Number(e.target.value) || 100 }))}
                      placeholder="Meters"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFD] px-6 py-4">
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSaveDraft}
              className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
            >
              {editIndex !== null ? "Save" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Supervisor Credentials & Reset Password Dialog */}
      <Dialog open={!!credModalSup} onOpenChange={(open) => { if (!open) setCredModalSup(null); }}>
        <DialogContent className="sm:max-w-[480px] gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.22)] [&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]">
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <KeyRound className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Supervisor Login Credentials
                  </DialogTitle>
                  <p className="mt-1 text-[13px] text-[#64748B]">
                    View, copy, or reset supervisor portal access
                  </p>
                </div>
              </div>
            </DialogHeader>
          </div>

          {credModalSup && (
            <div className="space-y-4 px-6 py-5">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
                <div className="text-[15px] font-semibold text-[#0F172A]">{credModalSup.name}</div>
                {credModalSup.email && (
                  <div className="mt-0.5 text-[13px] text-[#64748B]">{credModalSup.email}</div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="font-sans text-[16px] font-semibold text-[#334155]">Username</Label>
                <div className="flex items-center gap-2">
                  <Input
                    value={credUsername}
                    onChange={(e) => setCredUsername(e.target.value)}
                    placeholder="Enter username"
                    className="h-11 rounded-xl border-[#E2E8F0] bg-white font-mono text-[14px] text-[#0F172A]"
                  />
                  {credUsername && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title="Copy Username"
                      aria-label="Copy Username"
                      onClick={() => handleCopy(credUsername, "sup-user", "Username")}
                      className="h-11 w-11 shrink-0 rounded-xl border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                    >
                      {copiedKey === "sup-user" ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-[#64748B]" />}
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="font-sans text-[16px] font-semibold text-[#334155]">Password</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={resetting}
                    onClick={handleResetPassword}
                    className="h-8 gap-1.5 rounded-lg border-[#BFDBFE] bg-[#EFF6FF] px-2.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE] hover:text-[#1D4ED8]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                    {resetting ? "Resetting..." : "Reset Password"}
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Input
                      type={showCredPassword ? "text" : "password"}
                      value={credPassword}
                      onChange={(e) => {
                        setCredPassword(e.target.value);
                        if (newTempPassword) setNewTempPassword(null);
                      }}
                      placeholder="Enter password or click Reset Password"
                      className={`h-11 rounded-xl pr-10 font-mono text-[14px] ${
                        newTempPassword
                          ? "border-emerald-300 bg-emerald-50/50 font-semibold text-[#0F172A]"
                          : "border-[#E2E8F0] bg-white font-medium text-[#0F172A]"
                      }`}
                    />
                    {credPassword && (
                      <button
                        type="button"
                        onClick={() => setShowCredPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
                        title={showCredPassword ? "Hide password" : "Show password"}
                      >
                        {showCredPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                  {credPassword && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title="Copy Password"
                      aria-label="Copy Password"
                      onClick={() => handleCopy(credPassword, "sup-pass", "Password")}
                      className="h-11 w-11 shrink-0 rounded-xl border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                    >
                      {copiedKey === "sup-pass" ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-[#64748B]" />}
                    </Button>
                  )}
                </div>
                {newTempPassword && (
                  <p className="text-xs font-medium text-emerald-700">
                    New password generated and saved.
                  </p>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFD] px-6 py-4">
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              onClick={() => setCredModalSup(null)}
            >
              Close
            </Button>
            <Button
              type="button"
              disabled={savingCreds}
              onClick={handleSaveCredentials}
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
              className="h-10 rounded-xl border-0 px-5 font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              {savingCreds ? "Saving..." : "Save"}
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
  const [showCredPassword, setShowCredPassword] = useState(true);
  const [credUsername, setCredUsername] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [savingCreds, setSavingCreds] = useState(false);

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
      <DialogContent className="sm:max-w-[540px] gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.22)] [&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]">
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <KeyRound className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  Supervisor Login Credentials
                </DialogTitle>
                <p className="mt-1 text-[13px] text-[#64748B]">{customer?.name}</p>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="max-h-[65vh] space-y-4 overflow-y-auto bg-white px-6 py-5">
          {supervisors.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#64748B]">
              No supervisors added for this customer yet. Edit the customer to add supervisors.
            </div>
          ) : (
            supervisors.map((sup) => {
              const { username, password } = getEdit(sup);
              const isVisible = sup.id ? (showPass[sup.id] ?? true) : true;
              return (
                <div key={sup.id ?? sup.name} className="space-y-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[15px] font-semibold text-[#0F172A]">{sup.name}</div>
                      {(sup.mobile || sup.email) && (
                        <div className="mt-0.5 text-[13px] text-[#64748B]">
                          {[sup.mobile, sup.email].filter(Boolean).join(" • ")}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="font-sans text-[16px] font-semibold text-[#334155]">Username</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        value={username}
                        onChange={(e) => sup.id && setEditField(sup.id, "username", e.target.value, sup)}
                        placeholder="Enter username"
                        className="h-11 rounded-xl border-[#E2E8F0] bg-white font-mono text-[14px] text-[#0F172A]"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Copy Username"
                        aria-label="Copy Username"
                        disabled={!username}
                        onClick={() => handleCopy(username, `u-${sup.id}`, "Username")}
                        className="h-11 w-11 shrink-0 rounded-xl border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                      >
                        {copiedKey === `u-${sup.id}` ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-[#64748B]" />}
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="font-sans text-[16px] font-semibold text-[#334155]">Password</Label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Input
                          type={isVisible ? "text" : "password"}
                          value={password}
                          onChange={(e) => sup.id && setEditField(sup.id, "password", e.target.value, sup)}
                          placeholder="Enter password"
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white pr-10 font-mono text-[14px] text-[#0F172A]"
                        />
                        <button
                          type="button"
                          onClick={() => sup.id && setShowPass((p) => ({ ...p, [sup.id!]: !isVisible }))}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
                          title={isVisible ? "Hide password" : "Show password"}
                        >
                          {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Copy Password"
                        aria-label="Copy Password"
                        disabled={!password}
                        onClick={() => handleCopy(password, `p-${sup.id}`, "Password")}
                        className="h-11 w-11 shrink-0 rounded-xl border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                      >
                        {copiedKey === `p-${sup.id}` ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-[#64748B]" />}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleGenerate(sup)}
                        className="h-11 shrink-0 gap-1.5 rounded-xl border-[#BFDBFE] bg-[#EFF6FF] px-3.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE] hover:text-[#1D4ED8]"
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
                          variant="outline"
                          disabled={sendingEmailId === sup.id || savingId === sup.id}
                          onClick={() => handleResendEmail(sup)}
                          className="h-9 gap-1.5 rounded-xl border-[#E2E8F0] bg-white px-3.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                        >
                          <Send className="h-3.5 w-3.5 text-[#2563EB]" />
                          {sendingEmailId === sup.id ? "Sending..." : "Resend Email"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        disabled={savingId === sup.id || sendingEmailId === sup.id}
                        onClick={() => handleSave(sup, true)}
                        style={{
                          backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                          backgroundColor: "#2B7BE8",
                          borderColor: "transparent",
                        }}
                        className="h-9 gap-1.5 rounded-xl border-0 px-4 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50"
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

        <DialogFooter className="border-t border-[#EEF2F7] bg-[#FAFBFD] px-6 py-4">
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            onClick={() => { setEdits({}); onClose(); }}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
