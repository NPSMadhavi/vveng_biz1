import { useMemo, useState, useEffect, useRef } from "react";
import { useLocation, useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Check,
  Download,
  Eye,
  Loader2,
  RotateCcw,
  Trash2,
  CalendarClock,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Server,
  FileCheck,
  Database,
  Search,
  RefreshCw,
  HardDrive,
  Copy,
  CheckCircle2,
  XCircle,
  FileArchive,
  Settings2,
  Laptop,
  FolderOpen,
  Globe,
  Folder,
  FolderPlus,
  CornerLeftUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { getTabSessionId } from "@/lib/browser-session";
import { cn } from "@/lib/utils";
import { ManagementPageHeader } from "@/operations-8june/components/layout/ManagementPageUI";
import {
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryThClass,
  inventoryTrClass,
} from "@/pages/inventory/inventory-page-ui";

const backupModalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "max-h-[90vh] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
);
const backupCancelBtnClass =
  "h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]";

type BackupRecord = {
  id: number;
  company_id: number;
  backup_code: string;
  backup_type: string;
  from_date?: string | null;
  to_date?: string | null;
  status: string;
  storage_path?: string | null;
  storage_ref?: string | null;
  destination_folder?: string | null;
  file_size_bytes?: number | null;
  checksum_sha256?: string | null;
  backup_source: string; // manual | scheduled | safety
  error_message?: string | null;
  created_by_username?: string | null;
  created_at: string;
  completed_at?: string | null;
  restored_at?: string | null;
};

type LocalDownloadRecord = {
  id: number;
  company_id: number;
  backup_id?: number | null;
  backup_code?: string | null;
  file_name: string;
  destination_folder: string;
  file_size_bytes?: number | null;
  status: string; // Completed | Downloading | Pending | Failed | Verification Failed
  checksum_status: string; // Passed | Failed | Pending
  checksum_sha256?: string | null;
  error_message?: string | null;
  agent_hostname?: string | null;
  downloaded_at: string;
};

type AgentStatus = {
  connected: boolean;
  lastContactAt?: string | null;
  lastSuccessfulDownloadAt?: string | null;
  lastDownloadStatus?: string | null;
  agentToken?: string | null;
  timezone?: string;
};

type BackupSchedule = {
  id: number;
  company_id: number;
  enabled: boolean;
  frequency: "daily" | "weekly" | "monthly";
  time_of_day: string;
  day_of_week?: number | null;
  destination_dir?: string | null;
  local_download_enabled?: boolean;
  local_destination_dir?: string | null;
  local_timezone?: string | null;
  local_download_time?: string | null;
  local_download_frequency?: "daily" | "weekly" | "monthly" | null;
  agent_token?: string | null;
  last_agent_contact_at?: string | null;
  last_successful_download_at?: string | null;
  last_download_status?: string | null;
  last_run_at?: string | null;
  next_run_at?: string | null;
};

type DashboardResponse = {
  company?: { id: number; name: string; databaseName: string };
  backups: BackupRecord[];
  schedule: BackupSchedule | null;
  localHistory?: LocalDownloadRecord[];
  agentStatus?: AgentStatus;
  summary: {
    totalBackups: number;
    lastSuccessfulBackup: BackupRecord | null;
    failedBackups: number;
    nextScheduledBackup: string | null;
  };
};

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function formatSize(n: number | null | undefined) {
  if (n == null || n === 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(dtStr?: string | null) {
  if (!dtStr) return { date: "—", time: "", full: "—", dateOnly: "—" };
  try {
    const d = new Date(dtStr);
    const date = d.toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" });
    return {
      date,
      time: d.toLocaleTimeString("en-SG", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }),
      full: d.toLocaleString("en-SG"),
      dateOnly: date,
    };
  } catch {
    return { date: dtStr, time: "", full: dtStr, dateOnly: dtStr };
  }
}

function getStatusBadge(status: string) {
  const s = (status || "").toUpperCase();
  if (s === "COMPLETED") {
    return <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white font-medium">Success</Badge>;
  }
  if (s === "RESTORED") {
    return <Badge className="bg-purple-600 hover:bg-purple-600 text-white font-medium">Restored</Badge>;
  }
  if (s === "IN_PROGRESS" || s === "PENDING") {
    return (
      <Badge className="bg-blue-600 hover:bg-blue-600 text-white flex items-center gap-1 font-medium">
        <Loader2 className="h-3 w-3 animate-spin" /> In Progress
      </Badge>
    );
  }
  if (s === "FAILED") {
    return <Badge className="bg-red-600 hover:bg-red-600 text-white font-medium">Failed</Badge>;
  }
  return <Badge variant="outline">{status}</Badge>;
}

function getTypeBadge(source: string) {
  const src = (source || "").toLowerCase();
  if (src === "scheduled") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-sky-700 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
        <Clock className="h-3 w-3" /> Automatic
      </span>
    );
  }
  if (src === "safety") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-medium">
        <ShieldCheck className="h-3 w-3 text-amber-600" /> Pre-Restore Safety
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
      Manual
    </span>
  );
}

function getDownloadStatusBadge(status: string) {
  const s = (status || "").toUpperCase();
  if (s === "COMPLETED") {
    return <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white font-medium">Completed</Badge>;
  }
  if (s === "DOWNLOADING") {
    return (
      <Badge className="bg-blue-600 hover:bg-blue-600 text-white flex items-center gap-1 font-medium">
        <Loader2 className="h-3 w-3 animate-spin" /> Downloading
      </Badge>
    );
  }
  if (s === "PENDING") {
    return <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50">Pending</Badge>;
  }
  if (s === "VERIFICATION FAILED" || s === "VERIFICATION_FAILED") {
    return <Badge className="bg-orange-600 hover:bg-orange-600 text-white font-medium">Verification Failed</Badge>;
  }
  if (s === "FAILED") {
    return <Badge className="bg-red-600 hover:bg-red-600 text-white font-medium">Failed</Badge>;
  }
  return <Badge variant="outline">{status}</Badge>;
}

function getChecksumBadge(status: string) {
  const s = (status || "").toUpperCase();
  if (s === "PASSED") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
        <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Passed (SHA-256)
      </span>
    );
  }
  if (s === "FAILED") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-200">
        <XCircle className="h-3 w-3 text-red-600" /> Mismatch
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
      Pending
    </span>
  );
}

function parse24To12(time24: string): { time12: string; ampm: "AM" | "PM" } {
  if (!time24) return { time12: "02:00", ampm: "AM" };
  const parts = time24.trim().split(":");
  let hour = parseInt(parts[0], 10);
  const min = (parts[1] || "00").slice(0, 2);
  if (isNaN(hour)) return { time12: "02:00", ampm: "AM" };
  const ampm: "AM" | "PM" = hour >= 12 ? "PM" : "AM";
  if (hour === 0) hour = 12;
  else if (hour > 12) hour -= 12;
  const hourStr = hour < 10 ? `0${hour}` : `${hour}`;
  return { time12: `${hourStr}:${min}`, ampm };
}

function convert12To24(time12: string, ampm: "AM" | "PM"): string {
  if (!time12) return ampm === "AM" ? "02:00" : "14:00";
  const parts = time12.trim().split(":");
  let hour = parseInt(parts[0], 10);
  const min = (parts[1] || "00").slice(0, 2);
  if (isNaN(hour)) hour = 2;
  if (ampm === "PM" && hour < 12) hour += 12;
  if (ampm === "AM" && hour === 12) hour = 0;
  const hourStr = hour < 10 ? `0${hour}` : `${hour}`;
  return `${hourStr}:${min}`;
}

export default function SettingsBackupsPage() {
  const { toast } = useToast();
  const { isAdmin, selectedCompany } = useAuth();
  const [location, navigate] = useLocation();
  const searchString = useSearch();
  const qc = useQueryClient();

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  // Modals
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [selectedBackup, setSelectedBackup] = useState<BackupRecord | null>(null);

  // Auto Backup form state
  const [schedEnabled, setSchedEnabled] = useState(true);
  const [schedFreq, setSchedFreq] = useState<"daily" | "weekly" | "monthly">("daily");
  const [schedTime, setSchedTime] = useState("02:00");
  const [schedAmPm, setSchedAmPm] = useState<"AM" | "PM">("AM");
  const [schedDayOfWeek, setSchedDayOfWeek] = useState("0");
  const [schedDestDir, setSchedDestDir] = useState("C:\\BizOne_Backups");

  // Local Windows Auto Download form state
  const [localDownloadEnabled, setLocalDownloadEnabled] = useState(true);
  const [localDestDir, setLocalDestDir] = useState("C:\\BizOneBackups");
  const [localTimezone, setLocalTimezone] = useState("Asia/Kolkata");
  const [localDownloadFreq, setLocalDownloadFreq] = useState<"daily" | "weekly" | "monthly">("daily");
  const [localDownloadTime, setLocalDownloadTime] = useState("02:30");
  const [localAmPm, setLocalAmPm] = useState<"AM" | "PM">("AM");

  // Manual Create Company Backup Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [localBackupPath, setLocalBackupPath] = useState("C:\\BizOneBackups");
  const [folderHandle, setFolderHandle] = useState<any | null>(null);
  const [isBrowsingFolder, setIsBrowsingFolder] = useState(false);

  // Server Folder Browser Modal State
  const [serverFolderModalOpen, setServerFolderModalOpen] = useState(false);
  const [serverFolderTarget, setServerFolderTarget] = useState<"createModal" | "scheduleModal">("createModal");
  const [serverFolderCurrentPath, setServerFolderCurrentPath] = useState("");
  const [serverFolderParentPath, setServerFolderParentPath] = useState<string | null>(null);
  const [serverFolderDirs, setServerFolderDirs] = useState<Array<{ name: string; path: string }>>([]);
  const [serverFolderRoots, setServerFolderRoots] = useState<Array<{ name: string; path: string }>>([]);
  const [serverFolderLoading, setServerFolderLoading] = useState(false);
  const [serverFolderNewName, setServerFolderNewName] = useState("");
  const [serverFolderCreating, setServerFolderCreating] = useState(false);
  const [serverFolderPlatform, setServerFolderPlatform] = useState("win32");

  const [modalBackupState, setModalBackupState] = useState<"idle" | "in_progress" | "completed" | "error">("idle");
  const [modalBackupError, setModalBackupError] = useState<string | null>(null);
  const [lastCreatedBackup, setLastCreatedBackup] = useState<{
    id?: number;
    fileName: string;
    fileSizeBytes?: number;
    destinationPath: string;
    checksumSha256?: string;
  } | null>(null);

  // Real-time Backup Progress State
  const [backupActive, setBackupActive] = useState(false);
  const [backupProgressCode, setBackupProgressCode] = useState<string | null>(null);
  const [backupProgressData, setBackupProgressData] = useState<{
    status: string;
    step: string;
    percent: number;
    logs: string[];
    fileSizeBytes?: number;
    checksumSha256?: string;
    fileName?: string;
    destinationPath?: string;
    localSaved?: boolean;
    error?: string;
  } | null>(null);

  // Restore Modal State
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restoreSource, setRestoreSource] = useState<"server" | "local">("server");
  const [isUploadingLocal, setIsUploadingLocal] = useState(false);
  const [localUploadPercent, setLocalUploadPercent] = useState(0);
  const [localUploadError, setLocalUploadError] = useState<string | null>(null);
  const localFileInputRef = useRef<HTMLInputElement>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [restoreValidation, setRestoreValidation] = useState<any>(null);
  const [restoreValidating, setRestoreValidating] = useState(false);
  const [restoreAck, setRestoreAck] = useState(false);
  const [restoreConfirmText, setRestoreConfirmText] = useState("");
  const [restoreActive, setRestoreActive] = useState(false);
  const [restoreProgressCode, setRestoreProgressCode] = useState<string | null>(null);
  const [restoreProgressData, setRestoreProgressData] = useState<{
    status: string;
    step: string;
    percent: number;
    logs: string[];
    safetyBackupCode?: string;
    error?: string;
  } | null>(null);

  // Fetch Dashboard data
  const { data, isLoading, refetch, isFetching } = useQuery<DashboardResponse>({
    queryKey: ["system-backups-dashboard", selectedCompany?.id],
    queryFn: () => api("/api/system-backups"),
    refetchInterval: backupActive || restoreActive ? 2500 : 30000,
  });

  const backups = data?.backups || [];
  const schedule = data?.schedule;
  const localHistory = data?.localHistory || [];
  const summary = data?.summary || {
    totalBackups: 0,
    lastSuccessfulBackup: null,
    failedBackups: 0,
    nextScheduledBackup: null,
  };

  // Sync schedule form with fetched schedule
  useEffect(() => {
    if (schedule) {
      setSchedEnabled(schedule.enabled);
      setSchedFreq(schedule.frequency);
      const parsedServer = parse24To12(schedule.time_of_day || "02:00");
      setSchedTime(parsedServer.time12);
      setSchedAmPm(parsedServer.ampm);
      setSchedDayOfWeek(schedule.day_of_week != null ? String(schedule.day_of_week) : "0");
      setSchedDestDir((schedule.destination_dir || `C:\\BizOne_Backups\\${selectedCompany?.name || "Company"}`).replace(/\\+/g, "\\"));
      setLocalDownloadEnabled(schedule.local_download_enabled !== false);
      setLocalDestDir((schedule.local_destination_dir || "C:\\BizOneBackups").replace(/\\+/g, "\\"));
      setLocalTimezone(schedule.local_timezone || "Asia/Kolkata");
      setLocalDownloadFreq((schedule.local_download_frequency as any) || "daily");
      const parsedLocal = parse24To12(schedule.local_download_time || "02:30");
      setLocalDownloadTime(parsedLocal.time12);
      setLocalAmPm(parsedLocal.ampm);
    } else if (selectedCompany?.name) {
      setSchedDestDir(`C:\\BizOne_Backups\\${selectedCompany.name}`);
      setLocalDestDir("C:\\BizOneBackups");
      setLocalBackupPath(`C:\\BizOneBackups\\${selectedCompany.name}`);
    }
    if (schedule?.local_destination_dir) {
      setLocalBackupPath(schedule.local_destination_dir.replace(/\\+/g, "\\"));
    }
  }, [schedule, selectedCompany]);

  const openCreateBackupModal = () => {
    const defaultPath =
      schedule?.local_destination_dir ||
      (selectedCompany?.name ? `C:\\BizOneBackups\\${selectedCompany.name}` : "C:\\BizOneBackups");
    setLocalBackupPath(defaultPath.replace(/\\+/g, "\\"));
    setModalBackupState("idle");
    setModalBackupError(null);
    setCreateModalOpen(true);
  };

  // Veda / agent: open Create Backup modal when navigated with ?vedaCreate=1
  useEffect(() => {
    const params = new URLSearchParams(searchString.startsWith("?") ? searchString.slice(1) : searchString);
    if (params.get("vedaCreate") !== "1") return;
    openCreateBackupModal();
    params.delete("vedaCreate");
    const qs = params.toString();
    navigate(qs ? `${location.split("?")[0]}?${qs}` : location.split("?")[0] || "/settings/backups", { replace: true });
  }, [searchString, location, schedule, selectedCompany]);


  const fetchServerDirectories = async (targetPath: string) => {
    setServerFolderLoading(true);
    try {
      const res = await api("/api/system-backups/server-directories", {
        method: "POST",
        body: JSON.stringify({ path: targetPath }),
      });
      setServerFolderCurrentPath(res.currentPath || "");
      setServerFolderParentPath(res.parentPath || null);
      setServerFolderDirs(res.directories || []);
      if (res.roots) setServerFolderRoots(res.roots);
      if (res.platform) setServerFolderPlatform(res.platform);
    } catch (err: any) {
      toast({
        title: "Server Directory Error",
        description: err.message || "Could not read server directories",
        variant: "destructive",
      });
    } finally {
      setServerFolderLoading(false);
    }
  };

  const openServerFolderBrowser = (target: "createModal" | "scheduleModal", initialPath?: string) => {
    setServerFolderTarget(target);
    setServerFolderNewName("");
    setServerFolderModalOpen(true);
    void fetchServerDirectories(initialPath || "");
  };

  const handleSelectServerFolder = (selectedPath: string) => {
    if (!selectedPath) return;
    if (serverFolderTarget === "createModal") {
      setLocalBackupPath(selectedPath);
    } else {
      setLocalDestDir(selectedPath);
    }
    setServerFolderModalOpen(false);
    toast({
      title: "Server Folder Selected",
      description: selectedPath,
    });
  };

  const handleCreateServerFolder = async () => {
    const trimmed = serverFolderNewName.trim();
    if (!trimmed) {
      toast({ title: "Name Required", description: "Please enter a folder name", variant: "destructive" });
      return;
    }
    if (!serverFolderCurrentPath) {
      toast({ title: "Select Location First", description: "Please select a root directory or drive above", variant: "destructive" });
      return;
    }
    setServerFolderCreating(true);
    try {
      const res = await api("/api/system-backups/server-directories/create", {
        method: "POST",
        body: JSON.stringify({ parentPath: serverFolderCurrentPath, folderName: trimmed }),
      });
      if (res.success && res.path) {
        toast({ title: "Folder Created", description: res.path });
        setServerFolderNewName("");
        await fetchServerDirectories(res.path);
      }
    } catch (err: any) {
      toast({ title: "Create Folder Failed", description: err.message || "Could not create directory on server", variant: "destructive" });
    } finally {
      setServerFolderCreating(false);
    }
  };

  const pickWindowsFolder = async (initialPath: string): Promise<string | null | "cancelled"> => {
    try {
      const res = await api("/api/system-backups/browse-folder", {
        method: "POST",
        body: JSON.stringify({ initialPath }),
      });
      if (res.supported && res.success && res.path) {
        return String(res.path).replace(/\\+/g, "\\");
      }
      if (res.supported && res.cancelled) return "cancelled";
      return null;
    } catch {
      return null;
    }
  };

  const handleBrowseFolder = async () => {
    setIsBrowsingFolder(true);
    try {
      const picked = await pickWindowsFolder(localBackupPath);
      if (picked === "cancelled") return;
      if (picked) {
        setFolderHandle(null);
        setLocalBackupPath(picked);
        toast({ title: "Folder Selected", description: picked });
        return;
      }
      openServerFolderBrowser("createModal", localBackupPath);
    } finally {
      setIsBrowsingFolder(false);
    }
  };


  // Veda can trigger Browse Folder / close on the create-backup modal
  const browseFolderRef = useRef(handleBrowseFolder);
  browseFolderRef.current = handleBrowseFolder;
  const createModalOpenRef = useRef(createModalOpen);
  createModalOpenRef.current = createModalOpen;
  const openCreateBackupModalRef = useRef(openCreateBackupModal);
  openCreateBackupModalRef.current = openCreateBackupModal;

  useEffect(() => {
    const onAction = (e: Event) => {
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (action === "browseFolder") {
        if (!createModalOpenRef.current) {
          openCreateBackupModalRef.current();
          window.setTimeout(() => { void browseFolderRef.current(); }, 350);
        } else {
          void browseFolderRef.current();
        }
        return;
      }
      if (action === "close" && createModalOpenRef.current) {
        setCreateModalOpen(false);
      }
    };
    window.addEventListener("veda:form-action", onAction as EventListener);
    return () => window.removeEventListener("veda:form-action", onAction as EventListener);
  }, []);


  const pickLocalDownloadFolder = async () => {
    const picked = await pickWindowsFolder(localDestDir || "C:\\BizOneBackups");
    if (picked === "cancelled") return;
    if (picked) {
      setLocalDestDir(picked);
      toast({ title: "Folder Selected", description: picked });
      return;
    }
    openServerFolderBrowser("scheduleModal", localDestDir);
  };

  const handleStartBackup = async () => {
    if (!localBackupPath.trim()) {
      toast({
        title: "Path Required",
        description: "Please specify the local download folder path.",
        variant: "destructive",
      });
      return;
    }

    setModalBackupState("in_progress");
    setModalBackupError(null);
    setBackupProgressData({
      status: "IN_PROGRESS",
      step: "Preparing backup",
      percent: 10,
      logs: [`[${new Date().toLocaleTimeString()}] Backup initiated for ${selectedCompany?.name || "Company"}`],
    });

    try {
      const res = await api("/api/system-backups/create", {
        method: "POST",
        body: JSON.stringify({ destinationDir: localBackupPath.trim() }),
      });

      setBackupProgressCode(res.backupCode);
      setBackupActive(true);
      toast({
        title: "Backup Initiated",
        description: `Exporting PostgreSQL database for ${selectedCompany?.name || "Company"}...`,
      });
    } catch (err: any) {
      setModalBackupState("error");
      setModalBackupError(err.message || "Failed to initiate backup on server");
      toast({
        title: "Backup Error",
        description: err.message || "Could not start backup",
        variant: "destructive",
      });
    }
  };

  // Poll active backup progress (fast 600ms interval for instant real-time feedback)
  useEffect(() => {
    if (!backupActive || !backupProgressCode) return;
    const interval = setInterval(async () => {
      try {
        const prog = await api(`/api/system-backups/progress/${backupProgressCode}`);
        setBackupProgressData(prog);
        if (prog.backupCode && prog.backupCode !== backupProgressCode && prog.backupCode !== "BK-INIT") {
          setBackupProgressCode(prog.backupCode);
        }
        if (prog.status === "COMPLETED" || prog.status === "FAILED") {
          setBackupActive(false);
          qc.invalidateQueries({ queryKey: ["system-backups-dashboard"] });
          if (prog.status === "COMPLETED") {
            const destPath = prog.destinationPath || localBackupPath;
            const finalFileName =
              prog.fileName ||
              `${selectedCompany?.name || "Company"}_PostgreSQL_Backup_${backupProgressCode}.dump`;
            setLastCreatedBackup({
              id: prog.backupId,
              fileName: finalFileName,
              fileSizeBytes: prog.fileSizeBytes,
              destinationPath: destPath,
              checksumSha256: prog.checksumSha256,
            });
            setModalBackupState("completed");

            // Automated client-side streaming download / folder handle write
            try {
              const res = await fetch(
                prog.backupId
                  ? `/api/system-backups/${prog.backupId}/download`
                  : `/api/system-backups/latest/download`,
                { credentials: "include" }
              );
              if (res.ok) {
                const blob = await res.blob();
                // 1. Direct write to directory handle if acquired via showDirectoryPicker
                if (folderHandle && typeof folderHandle.getFileHandle === "function") {
                  try {
                    const fileHandle = await folderHandle.getFileHandle(finalFileName, { create: true });
                    const writable = await fileHandle.createWritable();
                    await writable.write(blob);
                    await writable.close();
                  } catch (fhErr) {
                    console.warn("Direct directory handle write error:", fhErr);
                  }
                }
                // 2. Standard browser stream download fallback
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = finalFileName;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
              }
            } catch (dlErr) {
              console.warn("Client-side download trigger failed:", dlErr);
            }

            toast({
              title: "Backup Complete!",
              description: `Archive generated successfully (${formatSize(prog.fileSizeBytes)})`,
            });
          } else {
            setModalBackupState("error");
            setModalBackupError(prog.error || "An error occurred during system backup");
            toast({
              title: "Backup Failed",
              description: prog.error || "An error occurred during system backup",
              variant: "destructive",
            });
          }
        }
      } catch (err: any) {
        // Continue polling or silent fail
      }
    }, 600);
    return () => clearInterval(interval);
  }, [backupActive, backupProgressCode, localBackupPath, folderHandle, selectedCompany, qc, toast]);

  // Poll active restore progress
  useEffect(() => {
    if (!restoreActive || !restoreProgressCode) return;
    const interval = setInterval(async () => {
      try {
        const prog = await api(`/api/system-backups/restore/progress/${restoreProgressCode}`);
        setRestoreProgressData(prog);
        if (prog.status === "COMPLETED" || prog.status === "FAILED") {
          setRestoreActive(false);
          qc.invalidateQueries({ queryKey: ["system-backups-dashboard"] });
          if (prog.status === "COMPLETED") {
            toast({
              title: "Restore Completed!",
              description: `Application and databases restored successfully. Safety backup: ${prog.safetyBackupCode || "created"}.`,
            });
          } else {
            toast({
              title: "Restore Failed",
              description: prog.error || "An error occurred during system restoration",
              variant: "destructive",
            });
          }
        }
      } catch (err: any) {
        // Continue polling
      }
    }, 1500);
    return () => clearInterval(interval);
  }, [restoreActive, restoreProgressCode, qc, toast]);

  // Trigger Create Backup Mutation
  const createBackupMut = useMutation({
    mutationFn: () => api("/api/system-backups/create", { method: "POST" }),
    onSuccess: (res) => {
      setBackupProgressCode(res.backupCode);
      setBackupProgressData({
        status: "IN_PROGRESS",
        step: "Initializing PostgreSQL databases and attachments dump...",
        percent: 10,
        logs: [`[${new Date().toLocaleTimeString()}] Backup requested by administrator`],
      });
      setBackupActive(true);
      toast({
        title: "Backup Initiated",
        description: "Full application backup running on server...",
      });
    },
    onError: (err: any) => {
      toast({ title: "Failed to Start Backup", description: err.message, variant: "destructive" });
    },
  });

  // Save Schedule Mutation
  const saveScheduleMut = useMutation({
    mutationFn: () =>
      api("/api/system-backups/schedule", {
        method: "POST",
        body: JSON.stringify({
          enabled: schedEnabled,
          frequency: schedFreq,
          timeOfDay: convert12To24(schedTime, schedAmPm),
          dayOfWeek: schedFreq === "weekly" ? Number(schedDayOfWeek) : null,
          destinationDir: schedDestDir.replace(/\\+/g, "\\"),
          localDownloadEnabled,
          localDestinationDir: localDestDir.replace(/\\+/g, "\\"),
          localTimezone,
          localDownloadTime: convert12To24(localDownloadTime, localAmPm),
          localDownloadFrequency: localDownloadFreq,
        }),
      }),
    onSuccess: async () => {
      let taskNote = "This browser will save the backup into the linked folder at that time.";
      try {
        const installed = await api("/api/system-backups/agent/install-task", {
          method: "POST",
          body: JSON.stringify({ serverUrl: window.location.origin }),
        });
        if (installed?.installed) {
          taskNote = installed.message || `Daily download task will save into ${localDestDir}.`;
        }
      } catch {
        // The hosted server cannot start a Windows task. The open browser downloads at the scheduled time.
      }
      toast({
        title: "Settings Saved Successfully",
        description: `Daily download at ${localDownloadTime || "02:30"} ${localAmPm} into ${localDestDir}. ${taskNote}`,
      });
      setScheduleModalOpen(false);
      qc.invalidateQueries({ queryKey: ["system-backups-dashboard"] });
    },
    onError: (err: any) => {
      toast({ title: "Error Saving Settings", description: err.message, variant: "destructive" });
    },
  });

  // Delete Backup Mutation
  const deleteBackupMut = useMutation({
    mutationFn: (id: number) => api(`/api/system-backups/${id}?force=true`, { method: "DELETE" }),
    onSuccess: () => {
      toast({ title: "Backup Deleted", description: "Backup archive removed safely." });
      qc.invalidateQueries({ queryKey: ["system-backups-dashboard"] });
    },
    onError: (err: any) => {
      toast({ title: "Delete Failed", description: err.message, variant: "destructive" });
    },
  });

  // Validate before restore
  async function openRestoreDialog(backup?: BackupRecord | null) {
    setRestoreAck(false);
    setRestoreConfirmText("");
    setRestoreValidation(null);
    setRestoreProgressData(null);
    setLocalUploadError(null);
    setIsUploadingLocal(false);
    setLocalUploadPercent(0);
    setRestoreModalOpen(true);

    if (backup) {
      setRestoreSource("server");
      setRestoreTarget(backup);
      setRestoreValidating(true);
      try {
        const val = await api(`/api/system-backups/${backup.id}/validate`, { method: "POST" });
        setRestoreValidation(val);
      } catch (err: any) {
        toast({
          title: "Archive Validation Warning",
          description: err.message || "Failed to inspect archive integrity",
          variant: "destructive",
        });
      } finally {
        setRestoreValidating(false);
      }
    } else {
      const latestSuccess = backups.find((b) => b.status === "completed" || b.status === "restored");
      if (latestSuccess) {
        setRestoreSource("server");
        setRestoreTarget(latestSuccess);
        setRestoreValidating(true);
        try {
          const val = await api(`/api/system-backups/${latestSuccess.id}/validate`, { method: "POST" });
          setRestoreValidation(val);
        } catch {
          // ignore error
        } finally {
          setRestoreValidating(false);
        }
      } else {
        setRestoreSource("local");
        setRestoreTarget(null);
      }
    }
  }

  const handleSelectServerBackup = async (backupIdStr: string) => {
    const b = backups.find((x) => String(x.id) === backupIdStr);
    if (!b) return;
    setRestoreTarget(b);
    setRestoreValidation(null);
    setRestoreValidating(true);
    try {
      const val = await api(`/api/system-backups/${b.id}/validate`, { method: "POST" });
      setRestoreValidation(val);
    } catch (err: any) {
      toast({
        title: "Archive Validation Warning",
        description: err.message || "Failed to inspect archive integrity",
        variant: "destructive",
      });
    } finally {
      setRestoreValidating(false);
    }
  };

  const handleLocalFileUpload = async (file: File) => {
    if (!file) return;
    setIsUploadingLocal(true);
    setLocalUploadPercent(20);
    setLocalUploadError(null);
    setRestoreTarget(null);
    setRestoreValidation(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      setLocalUploadPercent(50);

      const headers: Record<string, string> = {};
      const sid = getTabSessionId();
      if (sid) {
        headers["X-BizOne-Session"] = sid;
      }

      const response = await fetch("/api/system-backups/upload", {
        method: "POST",
        credentials: "include",
        headers,
        body: formData,
      });

      setLocalUploadPercent(90);

      const res = await response.json().catch(() => ({}));

      if (response.ok && res.ok && res.backup) {
        setLocalUploadPercent(100);
        setRestoreTarget(res.backup);
        setRestoreValidation(res.validation || { valid: true });
        setLocalUploadError(null);
        qc.invalidateQueries({ queryKey: ["system-backups-dashboard"] });
        toast({
          title: "Backup Uploaded & Verified",
          description: `${res.backup.storage_ref || file.name} is ready for restore.`,
        });
      } else {
        setLocalUploadError(res.error || `Upload failed with HTTP status ${response.status}`);
      }
    } catch (err: any) {
      setLocalUploadError(err.message || "Network connection error during file upload");
    } finally {
      setIsUploadingLocal(false);
    }
  };

  // Trigger Restore
  const triggerRestoreMut = useMutation({
    mutationFn: async () => {
      if (!restoreTarget) throw new Error("No backup selected for restore");
      return api(`/api/system-backups/${restoreTarget.id}/restore`, {
        method: "POST",
        body: JSON.stringify({ confirmPhrase: "RESTORE" }),
      });
    },
    onSuccess: (res) => {
      setRestoreProgressCode(res.restoreCode);
      setRestoreProgressData({
        status: "SAFETY_BACKUP",
        step: "Creating automatic pre-restore safety backup of current data...",
        percent: 15,
        logs: [`[${new Date().toLocaleTimeString()}] Safety backup started`],
      });
      setRestoreActive(true);
      toast({
        title: "Restore In Progress",
        description: "Safety backup and restoration running on server...",
      });
    },
    onError: (err: any) => {
      toast({ title: "Restore Failed", description: err.message, variant: "destructive" });
    },
  });

  // Authenticated Download handler
  async function downloadBackupFile(backup: BackupRecord) {
    try {
      const res = await fetch(`/api/system-backups/${backup.id}/download`, { credentials: "include" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Download failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = backup.storage_ref || `${backup.backup_code}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast({ title: "Download Failed", description: err.message, variant: "destructive" });
    }
  }

  // Filtered backups list
  const filteredBackups = useMemo(() => {
    return backups.filter((b) => {
      const matchesSearch =
        !searchTerm.trim() ||
        b.backup_code.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (b.storage_ref && b.storage_ref.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (b.created_by_username && b.created_by_username.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesType =
        typeFilter === "all" ||
        (typeFilter === "manual" && b.backup_source === "manual") ||
        (typeFilter === "scheduled" && b.backup_source === "scheduled") ||
        (typeFilter === "safety" && b.backup_source === "safety");

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "completed" && (b.status === "completed" || b.status === "restored")) ||
        (statusFilter === "failed" && b.status === "failed") ||
        (statusFilter === "in_progress" && (b.status === "in_progress" || b.status === "pending"));

      return matchesSearch && matchesType && matchesStatus;
    });
  }, [backups, searchTerm, typeFilter, statusFilter]);

  const canExecuteRestore =
    Boolean(restoreTarget) &&
    restoreAck &&
    !triggerRestoreMut.isPending &&
    !restoreActive &&
    !isUploadingLocal &&
    (restoreValidation ? restoreValidation.valid !== false : true);

  return (
    <div className="space-y-6 pb-20 animate-in fade-in duration-300">
      {/* 1. Header */}
      <ManagementPageHeader
        title="Backup & Restore"
        description={selectedCompany ? `Company: ${selectedCompany.name}` : undefined}
      />

      {/* 2. Four Main Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card A: Create Backup */}
        <Card className="border-t-4 border-t-blue-600 shadow-sm flex flex-col justify-between hover:shadow transition-shadow">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <span className="p-2 bg-blue-50 text-blue-600 rounded-lg">
                <Database className="h-5 w-5" />
              </span>
              <Badge variant="outline" className="text-xs font-normal">Company Isolated</Badge>
            </div>
            <CardTitle className="text-base font-semibold mt-2">1. Create Backup</CardTitle>
            <CardDescription className="text-xs">
              Instantly dumps {selectedCompany?.name || "this company"}&apos;s database and uploaded documents into an encrypted archive.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <Button
              className={cn("w-full gap-2 font-medium", inventoryCreateButtonClass)}
              style={inventoryCreateButtonStyle}
              disabled={createBackupMut.isPending || backupActive}
              onClick={openCreateBackupModal}
              data-veda-action="create-backup-now"
            >
              {createBackupMut.isPending || backupActive ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating Backup...
                </>
              ) : (
                <>
                  <Archive className="h-4 w-4" />
                  Create Backup Now
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {/* Card B: Auto Backup */}
        <Card className="border-t-4 border-t-emerald-600 shadow-sm flex flex-col justify-between hover:shadow transition-shadow">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <span className="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
                <Clock className="h-5 w-5" />
              </span>
              <Badge className={schedule?.enabled ? "bg-emerald-600 hover:bg-emerald-600" : "bg-slate-400"}>
                {schedule?.enabled ? "Active" : "Disabled"}
              </Badge>
            </div>
            <CardTitle className="text-base font-semibold mt-2">2. Auto Backup</CardTitle>
            <CardDescription className="text-xs">
              Automatic backups for {selectedCompany?.name || "this company"} via Plesk and local Windows agent sync.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0 space-y-2">
            <div className="text-xs bg-slate-50 border rounded p-2 text-slate-600 space-y-1">
              <div>
                <span className="font-semibold text-slate-900">Schedule: </span>
                {schedule?.frequency ? `${schedule.frequency.toUpperCase()} at ${schedule.time_of_day || "02:00"}` : "Daily at 02:00 AM"}
              </div>
              <div className="truncate text-[11px] text-muted-foreground" title={schedDestDir}>
                <span className="font-semibold text-slate-900">Destination: </span>
                {schedDestDir}
              </div>
            </div>
            <Button
              variant="outline"
              className="w-full gap-2 border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-medium"
              onClick={() => setScheduleModalOpen(true)}
              data-veda-action="configure-schedule"
            >
              <CalendarClock className="h-4 w-4 text-emerald-600" />
              Configure Schedule
            </Button>
          </CardContent>
        </Card>

        {/* Card C: Backup History */}
        <Card className="border-t-4 border-t-indigo-600 shadow-sm flex flex-col justify-between hover:shadow transition-shadow">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <span className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                <FileArchive className="h-5 w-5" />
              </span>
              <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                {backups.length} Company Archives
              </span>
            </div>
            <CardTitle className="text-base font-semibold mt-2">3. Backup History</CardTitle>
            <CardDescription className="text-xs">
              Saved archives for {selectedCompany?.name || "this company"} with SHA-256 verification and retention safeguards.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <Button
              variant="outline"
              className="w-full gap-2 text-slate-700 hover:bg-slate-100"
              onClick={() => {
                const el = document.getElementById("backup-history-section");
                el?.scrollIntoView({ behavior: "smooth" });
              }}
              data-veda-action="view-archives"
            >
              <FileCheck className="h-4 w-4 text-indigo-600" />
              View Archives Below
            </Button>
          </CardContent>
        </Card>

        {/* Card D: Restore */}
        <Card className="border-t-4 border-t-amber-500 shadow-sm flex flex-col justify-between hover:shadow transition-shadow">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <span className="p-2 bg-amber-50 text-amber-600 rounded-lg">
                <RotateCcw className="h-5 w-5" />
              </span>
              <span className="text-xs font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                Company Isolated
              </span>
            </div>
            <CardTitle className="text-base font-semibold mt-2">4. Restore</CardTitle>
            <CardDescription className="text-xs">
              Restores ONLY {selectedCompany?.name || "this company"}&apos;s database and files with a safety snapshot. Other companies are untouched.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <Button
              variant="outline"
              className="w-full gap-2 border-amber-500 text-amber-700 hover:bg-amber-50 font-medium"
              onClick={() => openRestoreDialog()}
              data-veda-action="restore-from-backup"
            >
              <RotateCcw className="h-4 w-4 text-amber-600" />
              Restore From Backup
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* 3. Summary KPI Cards Below the 4 Main Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Next Scheduled Backup */}
        <div className="rounded-xl border bg-card p-4 shadow-sm flex items-center gap-3">
          <div className="p-3 bg-sky-50 text-sky-600 rounded-lg">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Next Scheduled Backup</p>
            <p className="text-sm font-semibold text-foreground mt-0.5">
              {summary.nextScheduledBackup
                ? formatDateTime(summary.nextScheduledBackup).full
                : schedule?.enabled
                  ? `Daily at ${schedule.time_of_day || "02:00"}`
                  : "Automatic Disabled"}
            </p>
          </div>
        </div>

        {/* Last Successful Backup */}
        <div className="rounded-xl border bg-card p-4 shadow-sm flex items-center gap-3">
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Last Successful Backup</p>
            <p className="text-sm font-semibold text-foreground mt-0.5">
              {summary.lastSuccessfulBackup
                ? `${summary.lastSuccessfulBackup.backup_code} (${formatDateTime(summary.lastSuccessfulBackup.completed_at || summary.lastSuccessfulBackup.created_at).date})`
                : "No backups yet"}
            </p>
          </div>
        </div>

        {/* Total Backups */}
        <div className="rounded-xl border bg-card p-4 shadow-sm flex items-center gap-3">
          <div className="p-3 bg-purple-50 text-purple-600 rounded-lg">
            <HardDrive className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Total Backups</p>
            <p className="text-sm font-semibold text-foreground mt-0.5">
              {summary.totalBackups} Archives Saved
            </p>
          </div>
        </div>

        {/* Failed Backups */}
        <div className="rounded-xl border bg-card p-4 shadow-sm flex items-center gap-3">
          <div className={`p-3 rounded-lg ${summary.failedBackups > 0 ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"}`}>
            {summary.failedBackups > 0 ? <XCircle className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </div>
          <div>
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Failed Backups</p>
            <p className={`text-sm font-semibold mt-0.5 ${summary.failedBackups > 0 ? "text-red-600" : "text-emerald-700"}`}>
              {summary.failedBackups} Failed
            </p>
          </div>
        </div>
      </div>

      {/* 4. Real-time Backup Progress Widget (visible while in progress) */}
      {(backupActive || (backupProgressData && backupProgressData.status === "COMPLETED")) && (
        <Card className="border-2 border-blue-400 bg-blue-50/40 shadow-md">
          <CardHeader className="py-3.5 border-b bg-white/70">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {backupProgressData?.status === "COMPLETED" ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : (
                  <Loader2 className="h-5 w-5 text-blue-600 animate-spin" />
                )}
                <div>
                  <CardTitle className="text-base text-blue-900">
                    {backupProgressData?.status === "COMPLETED"
                      ? "System Backup Finished Successfully!"
                      : `Live Backup in Progress: ${backupProgressCode || ""}`}
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-600">
                    {backupProgressData?.step || "Processing..."}
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {backupProgressData?.status === "COMPLETED" && (
                  <Button
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                    onClick={() => {
                      const match = backups.find((b) => b.backup_code === backupProgressCode);
                      if (match) downloadBackupFile(match);
                      else refetch();
                    }}
                  >
                    <Download className="h-4 w-4" />
                    Download Archive
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setBackupActive(false);
                    setBackupProgressData(null);
                  }}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {/* Progress Bar */}
            <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
              <div
                className={`h-2.5 rounded-full transition-all duration-500 ${
                  backupProgressData?.status === "COMPLETED" ? "bg-emerald-600" : "bg-blue-600"
                }`}
                style={{ width: `${backupProgressData?.percent || 15}%` }}
              />
            </div>
            {/* Checklist */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
              <div className="flex items-center gap-1.5 text-slate-700">
                <Check className={`h-3.5 w-3.5 ${(backupProgressData?.percent || 0) >= 20 ? "text-emerald-600 font-bold" : "text-slate-300"}`} />
                <span>Master DB (BizoneDB)</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-700">
                <Check className={`h-3.5 w-3.5 ${(backupProgressData?.percent || 0) >= 60 ? "text-emerald-600 font-bold" : "text-slate-300"}`} />
                <span>Tenant Databases Dumped</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-700">
                <Check className={`h-3.5 w-3.5 ${(backupProgressData?.percent || 0) >= 80 ? "text-emerald-600 font-bold" : "text-slate-300"}`} />
                <span>Uploads & Documents Packaged</span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 5. Backup History Table Section */}
      <Card id="backup-history-section" className="shadow-sm">
        <CardHeader className="py-4 border-b">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg font-bold">Backup History</CardTitle>
              <CardDescription className="text-xs">
                Inspect, download, or restore previously generated system archives.
              </CardDescription>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-9 w-32 text-xs">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="manual">Manual</SelectItem>
                  <SelectItem value="scheduled">Automatic</SelectItem>
                  <SelectItem value="safety">Safety Snapshot</SelectItem>
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 w-32 text-xs">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="completed">Success</SelectItem>
                  <SelectItem value="in_progress">In Progress</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading backup history...
            </div>
          ) : filteredBackups.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground text-sm">
              <FileArchive className="h-10 w-10 mx-auto text-slate-300 mb-2" />
              {backups.length === 0
                ? "No backups generated yet. Click 'Create Backup Now' above to generate your first complete backup."
                : "No backups match your search filters."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-0">
                    <th className={cn(inventoryThClass, "rounded-l-xl")}>Backup ID</th>
                    <th className={inventoryThClass}>Date & Time</th>
                    <th className={inventoryThClass}>Type</th>
                    <th className={inventoryThClass}>Destination Folder</th>
                    <th className={inventoryThClass}>Size</th>
                    <th className={inventoryThClass}>Status</th>
                    <th className={cn(inventoryThClass, "rounded-r-xl text-right")}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBackups.map((b) => {
                    const dt = formatDateTime(b.created_at);
                    const localRec = localHistory.find(
                      (h) => (b.backup_code && h.backup_code === b.backup_code) || (h.backup_id && h.backup_id === b.id)
                    );
                    const destinationFolder = b.destination_folder || localRec?.destination_folder || schedule?.local_destination_dir || "C:\\BizOneBackups";
                    return (
                      <tr key={b.id} className={inventoryTrClass}>
                        {/* Backup ID */}
                        <td className="px-4 py-3 font-mono font-medium text-xs text-[#2563EB]">
                          {b.backup_code}
                        </td>

                        {/* Date & Time */}
                        <td className="px-4 py-3 text-xs">
                          <div className="font-medium text-slate-800">{dt.date}</div>
                          <div className="text-muted-foreground text-[11px]">{dt.time}</div>
                        </td>

                        {/* Type */}
                        <td className="px-4 py-3">{getTypeBadge(b.backup_source)}</td>

                        {/* Destination Folder */}
                        <td className="px-4 py-3 text-xs max-w-xs font-mono text-slate-700" title={destinationFolder}>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FolderOpen className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                            <span className="truncate max-w-[260px]">{destinationFolder}</span>
                          </div>
                        </td>

                        {/* Size */}
                        <td className="px-4 py-3 text-xs font-medium">
                          {formatSize(b.file_size_bytes)}
                        </td>

                        {/* Status */}
                        <td className="px-4 py-3">{getStatusBadge(b.status)}</td>

                        {/* Actions - Icon Only */}
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {/* View Details */}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-slate-600 hover:text-slate-900"
                              title="Inspect Details"
                              onClick={() => {
                                setSelectedBackup(b);
                                setDetailModalOpen(true);
                              }}
                            >
                              <Eye className="h-4 w-4" />
                              <span className="sr-only">Details</span>
                            </Button>

                            {/* Download Action */}
                            {(b.status === "completed" || b.status === "restored") && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 w-8 p-0 text-blue-700 hover:bg-blue-50 border-blue-200"
                                title="Download Backup"
                                onClick={() => downloadBackupFile(b)}
                              >
                                <Download className="h-4 w-4" />
                                <span className="sr-only">Download</span>
                              </Button>
                            )}

                            {/* Copy Destination Path */}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-slate-500 hover:text-slate-800"
                              title="Copy Destination Path"
                              onClick={() => {
                                const fullPath = b.storage_ref
                                  ? `${destinationFolder}\\${b.storage_ref}`
                                  : destinationFolder;
                                navigator.clipboard.writeText(fullPath);
                                toast({ title: "Copied destination path to clipboard" });
                              }}
                            >
                              <Copy className="h-4 w-4" />
                              <span className="sr-only">Copy Path</span>
                            </Button>

                            {/* Restore Action */}
                            {isAdmin && (b.status === "completed" || b.status === "restored") && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 w-8 p-0 text-amber-700 hover:bg-amber-50 border-amber-300"
                                title="Restore Application State"
                                onClick={() => openRestoreDialog(b)}
                              >
                                <RotateCcw className="h-4 w-4" />
                                <span className="sr-only">Restore</span>
                              </Button>
                            )}

                            {/* Delete Action */}
                            {isAdmin && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 text-slate-400 hover:text-destructive"
                                title="Delete Backup"
                                onClick={() => {
                                  if (confirm(`Are you sure you want to delete backup ${b.backup_code}? This cannot be undone.`)) {
                                    deleteBackupMut.mutate(b.id);
                                  }
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                                <span className="sr-only">Delete</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 6. Auto Backup Schedule Modal - Enhanced Two-Section Layout */}
      <Dialog open={scheduleModalOpen} onOpenChange={setScheduleModalOpen}>
        <DialogContent className={cn(backupModalShellClass, "max-w-3xl")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start justify-between gap-3 pr-10">
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                    <CalendarClock className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                      Automatic Backup
                    </DialogTitle>
                    <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                      Configure server and local schedule settings
                    </DialogDescription>
                  </div>
                </div>
                {selectedCompany?.name && (
                  <Badge variant="outline" className="text-xs bg-slate-50 border-slate-300 font-medium">
                    {selectedCompany.name}
                  </Badge>
                )}
              </div>
            </DialogHeader>
          </div>

          <div className="space-y-5 px-6 py-5">
            {/* SECTION A: Server Backup Schedule (Plesk Server) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div className="flex items-center justify-between border-b pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-emerald-100 text-emerald-700 rounded-md">
                    <Server className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm text-slate-900">SECTION A: Server Backup Schedule (Plesk Server)</h3>
                    <p className="text-xs text-muted-foreground">
                      Creates the complete company database dump and uploaded attachments archive.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="sched-enabled" className="text-xs font-medium cursor-pointer">
                    {schedEnabled ? "Enabled" : "Disabled"}
                  </Label>
                  <input
                    id="sched-enabled"
                    type="checkbox"
                    checked={schedEnabled}
                    onChange={(e) => setSchedEnabled(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600 cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Server Frequency */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Backup Frequency</Label>
                  <Select value={schedFreq} onValueChange={(v: any) => setSchedFreq(v)}>
                    <SelectTrigger className="bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Daily (Every Day)</SelectItem>
                      <SelectItem value="weekly">Weekly (Specific Day of Week)</SelectItem>
                      <SelectItem value="monthly">Monthly (Last Day of Month)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Server Time of Day with AM / PM */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Backup Time (12-Hour)</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      value={schedTime}
                      onChange={(e) => setSchedTime(e.target.value)}
                      placeholder="02:00"
                      className="bg-white font-mono text-xs flex-1"
                    />
                    <Select value={schedAmPm} onValueChange={(v: "AM" | "PM") => setSchedAmPm(v)}>
                      <SelectTrigger className="w-20 bg-white font-semibold text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="AM">AM</SelectItem>
                        <SelectItem value="PM">PM</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-[11px] text-muted-foreground font-medium">
                    {schedAmPm === "PM"
                      ? `🕒 Runs at ${schedTime || "02:00"} PM (${convert12To24(schedTime, "PM")} in 24-hr) — Afternoon / Evening`
                      : `🕒 Runs at ${schedTime || "02:00"} AM (${convert12To24(schedTime, "AM")} in 24-hr) — Early Morning`}
                  </p>
                </div>
              </div>

              {/* Weekly Day Picker */}
              {schedFreq === "weekly" && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Day of Week</Label>
                  <Select value={schedDayOfWeek} onValueChange={setSchedDayOfWeek}>
                    <SelectTrigger className="bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">Sunday</SelectItem>
                      <SelectItem value="1">Monday</SelectItem>
                      <SelectItem value="2">Tuesday</SelectItem>
                      <SelectItem value="3">Wednesday</SelectItem>
                      <SelectItem value="4">Thursday</SelectItem>
                      <SelectItem value="5">Friday</SelectItem>
                      <SelectItem value="6">Saturday</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {/* SECTION B: Local Windows Automatic Download (My Computer) */}
            <div className="rounded-xl border-2 border-blue-200 bg-blue-50/20 p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-blue-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-blue-100 text-blue-700 rounded-md">
                    <Laptop className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm text-slate-900">SECTION B: Local Windows Automatic Download (My Computer)</h3>
                    <p className="text-xs text-muted-foreground">
                      Downloads verified archives to your Windows folder independently of the browser.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="local-download-enabled" className="text-xs font-medium cursor-pointer">
                    {localDownloadEnabled ? "Enabled" : "Disabled"}
                  </Label>
                  <input
                    id="local-download-enabled"
                    type="checkbox"
                    checked={localDownloadEnabled}
                    onChange={(e) => setLocalDownloadEnabled(e.target.checked)}
                    className="h-4 w-4 accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>

              {/* Local Folder Path with Browse/Setup helper */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Local Backup Folder Path</Label>
                  <span className="text-[11px] text-blue-600 font-medium">Configured once & saved persistently</span>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    value={localDestDir}
                    onChange={(e) => setLocalDestDir(e.target.value)}
                    placeholder="D:\BizOneBackups"
                    className="bg-white font-mono text-xs flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs bg-white whitespace-nowrap"
                    title="Select a local folder on this computer"
                    onClick={() => { void pickLocalDownloadFolder(); }}
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
                    Browse Local
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs bg-white whitespace-nowrap text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50"
                    title="Browse folders on the server"
                    onClick={() => openServerFolderBrowser("scheduleModal", localDestDir)}
                  >
                    <Server className="h-3.5 w-3.5 text-emerald-600" />
                    Browse Server
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  The download agent saves this company&apos;s verified backup archives directly into this folder.
                </p>
              </div>

              {/* Schedule Timing & Timezone */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Timezone */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold flex items-center gap-1">
                    <Globe className="h-3 w-3 text-slate-500" />
                    Timezone
                  </Label>
                  <Select value={localTimezone} onValueChange={setLocalTimezone}>
                    <SelectTrigger className="bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Asia/Kolkata">Asia/Kolkata (IST)</SelectItem>
                      <SelectItem value="Asia/Singapore">Asia/Singapore (SGT)</SelectItem>
                      <SelectItem value="UTC">UTC</SelectItem>
                      <SelectItem value="Asia/Dubai">Asia/Dubai (GST)</SelectItem>
                      <SelectItem value="Europe/London">Europe/London (GMT)</SelectItem>
                      <SelectItem value="America/New_York">America/New York (EST)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Local Download Frequency */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Download Frequency</Label>
                  <Select value={localDownloadFreq} onValueChange={(v: any) => setLocalDownloadFreq(v)}>
                    <SelectTrigger className="bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Daily</SelectItem>
                      <SelectItem value="weekly">Weekly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Local Download Time with AM / PM */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Download Time (12-Hour)</Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={localDownloadTime}
                      onChange={(e) => setLocalDownloadTime(e.target.value)}
                      placeholder="02:30"
                      className="bg-white font-mono text-xs flex-1"
                    />
                    <Select value={localAmPm} onValueChange={(v: "AM" | "PM") => setLocalAmPm(v)}>
                      <SelectTrigger className="w-16 bg-white font-semibold text-xs px-2">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="AM">AM</SelectItem>
                        <SelectItem value="PM">PM</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-[10px] text-muted-foreground font-medium">
                    {localAmPm === "PM"
                      ? `🕒 Downloads at ${localDownloadTime || "02:30"} PM (${convert12To24(localDownloadTime, "PM")})`
                      : `🕒 Downloads at ${localDownloadTime || "02:30"} AM (${convert12To24(localDownloadTime, "AM")})`}
                  </p>
                </div>
              </div>

            </div>
          </div>

          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <Button variant="outline" onClick={() => setScheduleModalOpen(false)} className={backupCancelBtnClass}>
              Cancel
            </Button>
            <Button
              className={cn(inventoryCreateButtonClass, "px-5")}
              style={inventoryCreateButtonStyle}
              disabled={saveScheduleMut.isPending}
              onClick={() => saveScheduleMut.mutate()}
            >
              {saveScheduleMut.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Company Backup Modal */}
      <Dialog
        open={createModalOpen}
        onOpenChange={(open) => {
          if (!open && (serverFolderModalOpen || modalBackupState === "in_progress")) return;
          if (!open) setCreateModalOpen(false);
        }}
      >
        <DialogContent className={cn(backupModalShellClass, "max-w-lg")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <Database className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Create Company Backup
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Export an encrypted archive for the active company
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          {/* STATE A: IDLE (Form Input) */}
          {modalBackupState === "idle" && (
            <div className="space-y-4 px-6 py-5 text-xs">
              {/* 1. Company Name (Read-Only) */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Company Name</Label>
                <div className="flex items-center gap-2 bg-slate-100 border border-slate-300 rounded-md px-3 py-2 text-slate-800 font-medium">
                  <span className="font-semibold text-sm">{selectedCompany?.name || "Company"}</span>
                  <Badge variant="outline" className="ml-auto text-[10px] bg-slate-200 border-slate-300 text-slate-600">
                    Read-only (Active Session)
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Automatically detected from your authenticated session. Backups are strictly isolated to this company.
                </p>
              </div>

              {/* 2. Local Download Folder Path with Browse button */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="local-backup-path-input" className="text-xs font-semibold text-slate-700">
                    Local Download Folder Path
                  </Label>
                  <span className="text-[11px] text-blue-600 font-medium">Editable for this backup</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <HardDrive className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      id="local-backup-path-input"
                      value={localBackupPath}
                      onChange={(e) => setLocalBackupPath(e.target.value)}
                      placeholder="C:\BizOneBackups\Spsynet"
                      className="pl-8 font-mono text-xs bg-white border-slate-300"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs whitespace-nowrap bg-white hover:bg-slate-50 border-slate-300"
                    data-veda-action="browse-folder"
                    disabled={isBrowsingFolder}
                    onClick={handleBrowseFolder}
                    title="Select a local folder on your computer"
                  >
                    {isBrowsingFolder ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
                    )}
                    Browse Local
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs whitespace-nowrap bg-white hover:bg-slate-50 border-slate-300 text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50"
                    onClick={() => openServerFolderBrowser("createModal", localBackupPath)}
                    title="Browse or select a storage folder on the server"
                  >
                    <Server className="h-3.5 w-3.5 text-emerald-600" />
                    Browse Server
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Example: <code className="font-mono bg-slate-100 px-1 py-0.5 rounded text-slate-700">C:\BizOneBackups\Spsynet</code>. The downloaded PostgreSQL backup will appear in this directory.
                </p>
              </div>

              {/* Info Note on Folder Write & Non-overwrite guarantee */}
              <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-lg text-slate-700 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-blue-900 text-xs">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  Local Safety & Preservation Guarantee
                </div>
                <p className="text-[11px] text-blue-800 leading-relaxed">
                  The backup will be verified with SHA-256 and saved directly into your selected local folder. Existing local backups are never overwritten.
                </p>
              </div>
            </div>
          )}

          {/* STATE B: IN_PROGRESS (Real progress states) */}
          {modalBackupState === "in_progress" && (
            <div className="space-y-4 px-6 py-5 text-xs">
              <div className="flex items-center justify-between pb-1 border-b">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span className="font-semibold text-slate-900 text-sm">
                    {backupProgressData?.step || "Processing..."}
                  </span>
                </div>
                <span className="font-mono font-bold text-blue-600 text-sm">
                  {backupProgressData?.percent || 10}%
                </span>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                <div
                  className="h-2.5 rounded-full bg-blue-600 transition-all duration-500"
                  style={{ width: `${backupProgressData?.percent || 10}%` }}
                />
              </div>

              {/* Stepper with the 6 real progress states */}
              <div className="space-y-2 bg-slate-50 border rounded-lg p-3">
                {[
                  { label: "Preparing backup", threshold: 10 },
                  { label: "Exporting PostgreSQL database", threshold: 35 },
                  { label: "Packaging uploaded files", threshold: 65 },
                  { label: "Verifying backup", threshold: 85 },
                  { label: "Downloading backup", threshold: 95 },
                  { label: "Completed", threshold: 100 },
                ].map((item, idx) => {
                  const currentPercent = backupProgressData?.percent || 10;
                  const isDone = currentPercent > item.threshold;
                  const isCurrent =
                    currentPercent === item.threshold ||
                    (idx === 0 && currentPercent <= 10) ||
                    (currentPercent >= item.threshold - 20 && currentPercent <= item.threshold);

                  return (
                    <div key={item.label} className="flex items-center gap-2.5 text-xs">
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : isCurrent ? (
                        <Loader2 className="h-4 w-4 text-blue-600 animate-spin shrink-0" />
                      ) : (
                        <div className="h-4 w-4 rounded-full border border-slate-300 shrink-0" />
                      )}
                      <span
                        className={
                          isDone
                            ? "text-emerald-800 font-medium"
                            : isCurrent
                            ? "text-blue-700 font-semibold"
                            : "text-slate-400"
                        }
                      >
                        {item.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Live Log Window */}
              {backupProgressData?.logs && backupProgressData.logs.length > 0 && (
                <div className="bg-slate-900 text-slate-200 p-2.5 rounded-lg font-mono text-[11px] max-h-24 overflow-y-auto space-y-1">
                  {backupProgressData.logs.slice(-3).map((log, i) => (
                    <div key={i} className="text-emerald-400 leading-tight">
                      {log}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STATE C: COMPLETED */}
          {modalBackupState === "completed" && lastCreatedBackup && (
            <div className="space-y-3 px-6 py-5 text-xs">
              <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg flex items-center gap-2 text-emerald-900 font-semibold">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <span>Backup Created & Downloaded Successfully!</span>
              </div>

              {/* Backup Details Card */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <div className="flex items-start justify-between gap-2 border-b pb-2">
                  <span className="text-muted-foreground font-medium">Backup Filename:</span>
                  <div className="flex items-center gap-1.5 font-mono font-bold text-slate-900 text-right break-all">
                    <span>{lastCreatedBackup.fileName}</span>
                    <button
                      type="button"
                      className="text-slate-400 hover:text-slate-700"
                      onClick={() => {
                        navigator.clipboard.writeText(lastCreatedBackup.fileName);
                        toast({ title: "Filename Copied" });
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between border-b pb-2">
                  <span className="text-muted-foreground font-medium">File Size:</span>
                  <span className="font-semibold text-slate-800">
                    {formatSize(lastCreatedBackup.fileSizeBytes)}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-2 border-b pb-2">
                  <span className="text-muted-foreground font-medium">Destination Path:</span>
                  <div className="flex items-center gap-1.5 font-mono text-blue-700 font-medium text-right break-all">
                    <span>{lastCreatedBackup.destinationPath}</span>
                    <button
                      type="button"
                      className="text-slate-400 hover:text-slate-700"
                      onClick={() => {
                        navigator.clipboard.writeText(lastCreatedBackup.destinationPath);
                        toast({ title: "Destination Path Copied" });
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-2">
                  <span className="text-muted-foreground font-medium">SHA-256 Checksum:</span>
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-700 text-right break-all">
                    <span>{lastCreatedBackup.checksumSha256 || "Verified"}</span>
                    {lastCreatedBackup.checksumSha256 && (
                      <button
                        type="button"
                        className="text-slate-400 hover:text-slate-700"
                        onClick={() => {
                          navigator.clipboard.writeText(lastCreatedBackup.checksumSha256 || "");
                          toast({ title: "SHA-256 Checksum Copied" });
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-blue-900 text-[11px] flex items-center gap-1.5">
                <Check className="h-4 w-4 text-blue-600 shrink-0" />
                <span>
                  The downloaded company backup is saved in your local directory. Existing backups remain untouched.
                </span>
              </div>
            </div>
          )}

          {/* STATE D: ERROR */}
          {modalBackupState === "error" && (
            <div className="space-y-3 px-6 py-5 text-xs">
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg space-y-1.5 text-red-900">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-red-600" />
                  <span>Backup Operation Failed</span>
                </div>
                <p className="text-[11px] text-red-800 font-mono break-all">
                  {modalBackupError || "An error occurred while creating or downloading the backup."}
                </p>
              </div>

              <div className="p-3 bg-slate-50 border rounded-lg text-slate-600 space-y-1">
                <p className="font-semibold text-slate-800">Actionable Steps:</p>
                <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                  <li>Verify that the destination folder exists and has write permission.</li>
                  <li>Ensure the PostgreSQL database server and tools are running.</li>
                  <li>Check available disk space in the destination drive.</li>
                </ul>
              </div>
            </div>
          )}

          {/* Modal Footer */}
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            {modalBackupState === "idle" && (
              <>
                <Button variant="outline" onClick={() => setCreateModalOpen(false)} className={backupCancelBtnClass}>
                  Cancel
                </Button>
                <Button
                  className={cn(inventoryCreateButtonClass, "gap-1.5 px-5")}
                  style={inventoryCreateButtonStyle}
                  onClick={handleStartBackup}
                  data-veda-action="create-download-backup"
                >
                  <Archive className="h-4 w-4" />
                  Create & Download Backup
                </Button>
              </>
            )}

            {modalBackupState === "in_progress" && (
              <div className="flex items-center justify-between w-full">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin text-blue-600" />
                  Do not close this window while backup is exporting...
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCreateModalOpen(false)}
                >
                  Run in Background
                </Button>
              </div>
            )}

            {modalBackupState === "completed" && (
              <div className="flex items-center justify-between w-full">
                {lastCreatedBackup?.id && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-slate-700"
                    onClick={() => {
                      const match = backups.find((b) => b.id === lastCreatedBackup.id);
                      if (match) downloadBackupFile(match);
                      else refetch();
                    }}
                  >
                    <Download className="h-4 w-4" />
                    Download Again
                  </Button>
                )}
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium ml-auto"
                  onClick={() => {
                    setCreateModalOpen(false);
                    setModalBackupState("idle");
                  }}
                >
                  Done
                </Button>
              </div>
            )}

            {modalBackupState === "error" && (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    setCreateModalOpen(false);
                    setModalBackupState("idle");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  className="bg-blue-600 hover:bg-blue-700 text-white font-medium gap-1.5"
                  onClick={() => setModalBackupState("idle")}
                >
                  <RotateCcw className="h-4 w-4" />
                  Retry Backup
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 7. Backup Details Modal */}
      <Dialog open={detailModalOpen} onOpenChange={setDetailModalOpen}>
        <DialogContent className={cn(backupModalShellClass, "max-w-md")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <FileArchive className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Backup Archive Details
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Inspect checksum, path, and archive metadata
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>
          {selectedBackup && (
            <div className="space-y-2 px-6 py-5 text-xs">
              <div className="p-2.5 bg-slate-50 border rounded-lg space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Backup ID:</span>
                  <span className="font-mono font-bold text-slate-900">{selectedBackup.backup_code}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Type:</span>
                  <span>{getTypeBadge(selectedBackup.backup_source)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Created Date:</span>
                  <span>{formatDateTime(selectedBackup.created_at).full}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">File Size:</span>
                  <span className="font-medium">{formatSize(selectedBackup.file_size_bytes)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Status:</span>
                  <span>{getStatusBadge(selectedBackup.status)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Created By:</span>
                  <span>{selectedBackup.created_by_username || "System"}</span>
                </div>
              </div>

              <div className="p-2.5 bg-slate-50 border rounded-lg space-y-1">
                <span className="text-muted-foreground font-semibold">SHA-256 Checksum:</span>
                <p className="font-mono text-[11px] break-all bg-white p-1.5 border rounded text-slate-700">
                  {selectedBackup.checksum_sha256 || "Verification pending"}
                </p>
              </div>

              <div className="p-2.5 bg-slate-50 border rounded-lg space-y-1">
                <span className="text-muted-foreground font-semibold">Storage Path:</span>
                <p className="font-mono text-[11px] break-all bg-white p-1.5 border rounded text-slate-700">
                  {selectedBackup.storage_path || selectedBackup.storage_ref || "—"}
                </p>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <Button variant="outline" onClick={() => setDetailModalOpen(false)} className={backupCancelBtnClass}>
              Close
            </Button>
            {selectedBackup && (
              <Button
                className={cn(inventoryCreateButtonClass, "gap-1.5 px-5")}
                style={inventoryCreateButtonStyle}
                onClick={() => downloadBackupFile(selectedBackup)}
              >
                <Download className="h-4 w-4" />
                Download Archive
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 8. Safe Restore Dialog */}
      <Dialog
        open={restoreModalOpen}
        onOpenChange={(open) => {
          if (!open && !restoreActive && !isUploadingLocal) {
            setRestoreModalOpen(false);
            setRestoreProgressData(null);
          }
        }}
      >
        <DialogContent className={cn(backupModalShellClass, "max-w-2xl")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <RotateCcw className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Restore Application State
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Safely restore PostgreSQL database schema, records, and uploaded documents from a verified backup.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="space-y-4 px-6 py-5 text-xs">
            {/* 1. Company Name (Read-only) */}
            <div className="space-y-1.5 p-3 rounded-lg border bg-slate-50">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-slate-700">Company Name</Label>
                <Badge variant="outline" className="text-[11px] font-normal text-slate-600 bg-white border-slate-200">
                  Read-only (Active Session)
                </Badge>
              </div>
              <Input
                value={selectedCompany?.name || "Company"}
                readOnly
                disabled
                className="bg-white text-slate-900 font-semibold cursor-not-allowed text-xs h-9"
              />
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                Company isolation strictly enforces that data is restored only to this company. Restoring another company&apos;s backup is rejected.
              </p>
            </div>

            {/* 2. Backup Source Selection */}
            {!restoreActive && (
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-slate-700">Backup Source Selection</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={restoreActive}
                    onClick={() => {
                      setRestoreSource("server");
                      if (!restoreTarget && backups.length > 0) {
                        const latest = backups.find((b) => b.status === "completed" || b.status === "restored") || backups[0];
                        if (latest) handleSelectServerBackup(String(latest.id));
                      }
                    }}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border text-left transition-all ${
                      restoreSource === "server"
                        ? "border-amber-500 bg-amber-50/50 text-amber-900 shadow-sm"
                        : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <Server className={`h-4 w-4 mt-0.5 shrink-0 ${restoreSource === "server" ? "text-amber-600" : "text-slate-400"}`} />
                    <div>
                      <div className="font-semibold text-xs">Select Server Backup</div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">Choose from previously saved archives on server</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={restoreActive}
                    onClick={() => {
                      setRestoreSource("local");
                      if (restoreTarget && restoreTarget.backup_source !== "manual") {
                        setRestoreTarget(null);
                        setRestoreValidation(null);
                      }
                    }}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border text-left transition-all ${
                      restoreSource === "local"
                        ? "border-amber-500 bg-amber-50/50 text-amber-900 shadow-sm"
                        : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <FolderOpen className={`h-4 w-4 mt-0.5 shrink-0 ${restoreSource === "local" ? "text-amber-600" : "text-slate-400"}`} />
                    <div>
                      <div className="font-semibold text-xs">Upload Local Backup File</div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">Select a .dump, .zip, or .sql file from your PC</div>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* 3. Source Controls */}
            {!restoreActive && restoreSource === "server" && (
              <div className="space-y-2 p-3 rounded-lg border bg-slate-50/70">
                <Label className="text-xs font-semibold text-slate-700">Available Server Backups</Label>
                {backups.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No server backups available yet. You can upload a local backup file from your computer.</p>
                ) : (
                  <Select
                    value={restoreTarget ? String(restoreTarget.id) : ""}
                    disabled={restoreActive}
                    onValueChange={(val) => handleSelectServerBackup(val)}
                  >
                    <SelectTrigger className="w-full bg-white text-xs h-9">
                      <SelectValue placeholder="Select an archive from history..." />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                      {backups.map((b) => (
                        <SelectItem key={b.id} value={String(b.id)} className="text-xs">
                          <div className="flex items-center justify-between gap-4 py-0.5 w-full">
                            <span className="font-mono font-semibold">{b.backup_code}</span>
                            <span className="text-muted-foreground truncate max-w-[200px]">{b.storage_ref || "archive.dump"}</span>
                            <span className="text-slate-500 font-mono text-[11px]">{formatSize(b.file_size_bytes)}</span>
                            <span className="text-[11px] text-slate-400">{formatDateTime(b.created_at).dateOnly}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}

            {!restoreActive && restoreSource === "local" && (
              <div className="space-y-2 p-3 rounded-lg border bg-slate-50/70">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-slate-700">Local Backup File Picker</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isUploadingLocal || restoreActive}
                    onClick={() => localFileInputRef.current?.click()}
                    className="h-7 text-xs bg-white hover:bg-slate-100 gap-1.5 border-slate-300 font-medium"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
                    Browse Files
                  </Button>
                </div>

                <input
                  ref={localFileInputRef}
                  type="file"
                  accept=".dump,.zip,.sql,.tar,.bak"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleLocalFileUpload(file);
                    e.target.value = "";
                  }}
                />

                <div
                  onClick={() => !isUploadingLocal && !restoreActive && localFileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (isUploadingLocal || restoreActive) return;
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleLocalFileUpload(file);
                  }}
                  className={`p-4 border-2 border-dashed rounded-lg text-center cursor-pointer transition-colors ${
                    isUploadingLocal ? "border-amber-400 bg-amber-50/30 cursor-wait" : "border-slate-300 bg-white hover:border-blue-400 hover:bg-blue-50/20"
                  }`}
                >
                  {isUploadingLocal ? (
                    <div className="space-y-2 py-1">
                      <div className="flex items-center justify-center gap-2 text-amber-900 font-semibold text-xs">
                        <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                        Uploading backup... {localUploadPercent}%
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden max-w-sm mx-auto">
                        <div
                          className="bg-amber-600 h-2.5 rounded-full transition-all duration-200"
                          style={{ width: `${localUploadPercent}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground">Streaming archive securely to isolated staging storage</p>
                    </div>
                  ) : restoreTarget?.backup_source === "manual" && restoreValidation?.fileName ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-center gap-1.5 text-emerald-700 font-semibold text-xs">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Local Backup File Loaded & Ready
                      </div>
                      <p className="font-mono text-xs text-slate-800 font-bold">{restoreValidation.fileName}</p>
                      <p className="text-[11px] text-muted-foreground">Click to browse or drop another file</p>
                    </div>
                  ) : (
                    <div className="space-y-1 py-1">
                      <HardDrive className="h-6 w-6 text-slate-400 mx-auto" />
                      <p className="text-xs text-slate-700 font-medium">
                        Click <span className="text-blue-600 underline font-semibold">Browse Files</span> or drag and drop a backup file here
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Supports PostgreSQL custom dumps (.dump), combined archives (.zip), and SQL dumps (.sql)
                      </p>
                    </div>
                  )}
                </div>

                {localUploadError && (
                  <div className="p-2.5 rounded border border-red-200 bg-red-50 text-red-800 text-xs flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-semibold">Archive Upload / Validation Failed</div>
                      <div>{localUploadError}</div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 4. Selected Backup Information Card */}
            {restoreTarget && (
              <div className="p-3.5 border rounded-lg bg-slate-50 space-y-2 text-xs">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                  <span className="font-semibold text-slate-800">Selected Backup File:</span>
                  <span className="font-mono font-bold text-blue-700 text-xs">
                    {restoreValidation?.fileName || restoreTarget.storage_ref || restoreTarget.backup_code}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-muted-foreground">Backup Code: </span>
                    <span className="font-mono font-semibold text-slate-700">{restoreTarget.backup_code}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">File Size: </span>
                    <span className="font-semibold text-slate-700">{formatSize(restoreTarget.file_size_bytes)}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Backup Timestamp: </span>
                    <span className="font-medium text-slate-700">
                      {restoreValidation?.timestamp
                        ? formatDateTime(restoreValidation.timestamp).full
                        : formatDateTime(restoreTarget.created_at).full}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Detected Format: </span>
                    <span className="font-medium text-slate-700">{restoreValidation?.format || "PostgreSQL Backup"}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 text-[11px]">
                  <span className="text-muted-foreground font-medium">Backup Integrity Status:</span>
                  {restoreValidating ? (
                    <span className="flex items-center gap-1 text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" /> Verifying SHA-256 Checksum...
                    </span>
                  ) : restoreValidation?.valid ? (
                    <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Passed (SHA-256 Checksum & Company Isolation Verified)
                    </span>
                  ) : (
                    <span className="text-amber-700 font-medium">Inspection Pending</span>
                  )}
                </div>

                {restoreTarget.checksum_sha256 && (
                  <div className="text-[10px] text-muted-foreground font-mono truncate pt-0.5">
                    SHA-256: {restoreTarget.checksum_sha256}
                  </div>
                )}
              </div>
            )}

            {/* 5. Safety Backup Guarantee & Warning */}
            {!restoreActive && (
              <>
                <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-xs">
                    <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                    Pre-Restore Safety Snapshot Guaranteed
                  </div>
                  <p className="text-[11px] text-emerald-800 leading-relaxed">
                    Before making any modifications to production, the system automatically creates a Safety Backup of your current live database and uploaded documents. If any stage encounters an issue, production data remains protected.
                  </p>
                </div>

                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-xs">
                    <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                    Warning: Company Data Replacement
                  </div>
                  <p className="text-[11px] text-red-800 leading-relaxed">
                    Restoring this backup will replace current records and schema with data from this archive. Company documents and attachments will also be synchronized.
                  </p>
                </div>

                {/* Confirmation Checkbox */}
                <label className="flex items-start gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-amber-600 rounded"
                    checked={restoreAck}
                    disabled={restoreActive}
                    onChange={(e) => setRestoreAck(e.target.checked)}
                  />
                  <span className="text-slate-700 leading-tight text-xs">
                    I understand this is a high-risk administrative action and I authorize restoring this company&apos;s application data.
                  </span>
                </label>
              </>
            )}

            {/* 6. Real-Time 8 Progress Stages */}
            {(restoreActive || restoreProgressData) && (
              <div className="p-4 border rounded-lg bg-amber-50/40 space-y-3">
                <div className="flex items-center justify-between pb-1 border-b border-amber-200">
                  <span className="font-semibold text-amber-950 flex items-center gap-2 text-xs">
                    {restoreProgressData?.status === "COMPLETED" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Application Restored Successfully
                      </>
                    ) : restoreProgressData?.status === "FAILED" ? (
                      <>
                        <XCircle className="h-4 w-4 text-red-600" />
                        Restore Operation Failed
                      </>
                    ) : (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-amber-700" />
                        Restoration in Progress
                      </>
                    )}
                  </span>
                  <span className="font-mono font-bold text-amber-900 text-sm">
                    {restoreProgressData?.percent || 0}%
                  </span>
                </div>

                <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                  <div
                    className={`h-2.5 rounded-full transition-all duration-300 ${
                      restoreProgressData?.status === "COMPLETED"
                        ? "bg-emerald-600"
                        : restoreProgressData?.status === "FAILED"
                        ? "bg-red-600"
                        : "bg-amber-600"
                    }`}
                    style={{ width: `${restoreProgressData?.percent || 0}%` }}
                  />
                </div>

                {/* 8 Explicit Progress Stages */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                  {[
                    { key: "UPLOADING", label: "Uploading backup" },
                    { key: "VALIDATING", label: "Validating archive" },
                    { key: "SAFETY_BACKUP", label: "Creating safety backup" },
                    { key: "STAGING", label: "Preparing staging database" },
                    { key: "RESTORING", label: "Restoring PostgreSQL database" },
                    { key: "RESTORING_FILES", label: "Restoring uploaded files" },
                    { key: "VERIFYING", label: "Validating restored application" },
                    { key: "FINALIZING", label: "Finalizing restoration" },
                  ].map((stage, idx) => {
                    const status = restoreProgressData?.status || "VALIDATING";
                    const isCompleted = status === "COMPLETED";
                    const order = ["UPLOADING", "VALIDATING", "SAFETY_BACKUP", "STAGING", "RESTORING", "RESTORING_FILES", "VERIFYING", "FINALIZING", "COMPLETED"];
                    const curIdx = order.indexOf(status);
                    const stageIdx = order.indexOf(stage.key);

                    let state: "done" | "active" | "pending" | "failed" = "pending";
                    if (isCompleted) {
                      state = "done";
                    } else if (status === "FAILED" && curIdx === stageIdx) {
                      state = "failed";
                    } else if (stage.key === "UPLOADING") {
                      state = "done";
                    } else if (curIdx > stageIdx) {
                      state = "done";
                    } else if (curIdx === stageIdx) {
                      state = "active";
                    }

                    return (
                      <div
                        key={stage.key}
                        className={`flex items-center gap-2 p-1.5 rounded ${
                          state === "active"
                            ? "bg-amber-100/80 font-semibold text-amber-900 border border-amber-300"
                            : state === "done"
                            ? "text-slate-800 font-medium"
                            : "text-slate-400"
                        }`}
                      >
                        {state === "done" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : state === "active" ? (
                          <Loader2 className="h-4 w-4 animate-spin text-amber-600 shrink-0" />
                        ) : state === "failed" ? (
                          <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                        ) : (
                          <div className="h-4 w-4 rounded-full border border-slate-300 flex items-center justify-center shrink-0">
                            <div className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                          </div>
                        )}
                        <span className="text-[11px] truncate">
                          {idx + 1}. {stage.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Console Log Window */}
                {restoreProgressData?.logs && restoreProgressData.logs.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500">Live Operation Log</span>
                    <div className="bg-slate-950 text-emerald-400 p-2.5 rounded font-mono text-[11px] max-h-32 overflow-y-auto space-y-0.5">
                      {restoreProgressData.logs.map((log, i) => (
                        <div key={i} className="leading-tight">{log}</div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Success Card */}
                {restoreProgressData?.status === "COMPLETED" && (
                  <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      Restore Completed Successfully!
                    </div>
                    <p className="text-[11px] text-emerald-800">
                      All company records, PostgreSQL schema, and uploaded documents have been fully restored for <strong>{selectedCompany?.name}</strong>. Caches have been refreshed across the application.
                    </p>
                    {restoreProgressData.safetyBackupCode && (
                      <p className="text-[11px] text-emerald-700 font-mono">
                        Pre-restore Safety Backup: {restoreProgressData.safetyBackupCode}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            {restoreProgressData?.status === "COMPLETED" ? (
              <Button
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                onClick={() => {
                  setRestoreModalOpen(false);
                  setRestoreProgressData(null);
                  qc.invalidateQueries();
                }}
              >
                <Check className="h-4 w-4 mr-1.5" />
                Done & Refresh ERP
              </Button>
            ) : (
              <>
                <Button
                  variant="outline"
                  disabled={restoreActive || isUploadingLocal}
                  onClick={() => {
                    setRestoreModalOpen(false);
                    setRestoreProgressData(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={!canExecuteRestore}
                  onClick={() => triggerRestoreMut.mutate()}
                  className="bg-red-600 hover:bg-red-700 text-white font-medium gap-1.5"
                >
                  {restoreActive ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Restoring Databases...
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      Create Safety Backup & Restore
                    </>
                  )}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Server-Side Directory Explorer Modal */}
      <Dialog open={serverFolderModalOpen} onOpenChange={setServerFolderModalOpen}>
        <DialogContent className={cn(backupModalShellClass, "z-[80] max-w-xl")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <Server className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Browse Server Storage Folders
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Browse, select, or create directories on the BizOne server host ({serverFolderPlatform === "win32" ? "Windows" : "Linux"}).
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="space-y-3 px-6 py-5">
            {/* Quick Roots / Drives */}
            {serverFolderRoots.length > 0 && (
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">Quick Roots / Storage Drives:</Label>
                <div className="flex flex-wrap gap-1.5">
                  {serverFolderRoots.map((root) => (
                    <Button
                      key={root.path}
                      type="button"
                      variant="outline"
                      size="sm"
                      className={`h-7 text-xs gap-1 ${
                        serverFolderCurrentPath === root.path
                          ? "bg-emerald-50 border-emerald-500 text-emerald-800 font-semibold"
                          : "bg-white text-slate-700"
                      }`}
                      onClick={() => fetchServerDirectories(root.path)}
                    >
                      <HardDrive className="h-3 w-3 text-emerald-600" />
                      {root.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Current Path Bar & Up Button */}
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2 text-xs"
                disabled={!serverFolderParentPath || serverFolderLoading}
                onClick={() => serverFolderParentPath && fetchServerDirectories(serverFolderParentPath)}
                title="Go to parent directory"
              >
                <CornerLeftUp className="h-3.5 w-3.5 mr-1 text-slate-600" />
                Up
              </Button>
              <div className="relative flex-1">
                <Input
                  value={serverFolderCurrentPath}
                  readOnly
                  placeholder="Select a drive or root above..."
                  className="h-8 font-mono text-xs bg-slate-50 border-slate-200"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => fetchServerDirectories(serverFolderCurrentPath)}
                disabled={serverFolderLoading}
                title="Refresh folder contents"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${serverFolderLoading ? "animate-spin text-blue-600" : "text-slate-600"}`} />
              </Button>
            </div>

            {/* Directory List Container */}
            <div className="border rounded-lg bg-slate-50/50 p-2 min-h-[200px] max-h-[260px] overflow-y-auto space-y-1">
              {serverFolderLoading ? (
                <div className="flex flex-col items-center justify-center py-10 text-muted-foreground gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                  <span className="text-xs">Loading directories...</span>
                </div>
              ) : serverFolderDirs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-muted-foreground gap-1">
                  <Folder className="h-8 w-8 text-slate-300" />
                  <span className="text-xs font-medium text-slate-600">No subdirectories found</span>
                  <span className="text-[11px] text-slate-400">You can create a new folder below or select this directory</span>
                </div>
              ) : (
                serverFolderDirs.map((dir) => (
                  <div
                    key={dir.path}
                    className="flex items-center justify-between p-2 rounded hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer group transition-colors"
                    onClick={() => fetchServerDirectories(dir.path)}
                    onDoubleClick={() => handleSelectServerFolder(dir.path)}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Folder className="h-4 w-4 text-amber-500 fill-amber-100 flex-shrink-0" />
                      <span className="text-xs font-medium text-slate-800 truncate">{dir.name}</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px] text-blue-700 border-blue-200 bg-white hover:bg-blue-50"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectServerFolder(dir.path);
                      }}
                    >
                      Select
                    </Button>
                  </div>
                ))
              )}
            </div>

            {/* Create New Folder On Server */}
            {serverFolderCurrentPath && (
              <div className="flex items-center gap-1.5 pt-1">
                <Input
                  value={serverFolderNewName}
                  onChange={(e) => setServerFolderNewName(e.target.value)}
                  placeholder="New folder name..."
                  className="h-8 text-xs bg-white"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCreateServerFolder();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs whitespace-nowrap gap-1 border-slate-300 text-slate-700"
                  onClick={handleCreateServerFolder}
                  disabled={serverFolderCreating}
                >
                  {serverFolderCreating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FolderPlus className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  Create Folder
                </Button>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              className={backupCancelBtnClass}
              onClick={() => setServerFolderModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className={cn(inventoryCreateButtonClass, "gap-1.5 px-5 text-xs")}
              style={inventoryCreateButtonStyle}
              disabled={!serverFolderCurrentPath}
              onClick={() => handleSelectServerFolder(serverFolderCurrentPath)}
            >
              <Check className="h-3.5 w-3.5" />
              Select This Server Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
