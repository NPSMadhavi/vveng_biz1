import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import {
  createReportTemplate,
  deleteReportTemplate,
  duplicateReportTemplate,
  listReportDefinitions,
  listReportTemplates,
  setActiveReportTemplate,
  updateReportTemplate,
} from "@/lib/report-designer/api";
import type { ReportTemplate } from "@/lib/report-designer/types";
import { mergeReportTypeOptions } from "@/lib/report-designer/document-types";
import { Copy, Eye, FileText, MoreHorizontal, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ManagementPageHeader,
  ManagementTableCard,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventorySelectTriggerClass,
  inventoryThClass,
  inventoryTrClass,
} from "@/pages/inventory/inventory-page-ui";

const rtFieldLabelClass = "text-[13px] font-semibold text-[#334155]";
const rtModalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "max-h-[90vh] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
);
const rtCancelBtnClass =
  "h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]";

function statusBadge(tpl: ReportTemplate) {
  if (tpl.isSystemTemplate) return <Badge variant="outline">SYSTEM DEFAULT</Badge>;
  if (tpl.isActive) return <Badge className="bg-emerald-600 hover:bg-emerald-700">ACTIVE</Badge>;
  return <Badge variant="secondary">INACTIVE</Badge>;
}

export default function ReportTemplateList() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { hasPermission, isAdmin } = useAuth();
  const qc = useQueryClient();
  const canCreate = isAdmin || hasPermission("report_templates:create");
  const canEdit = isAdmin || hasPermission("report_templates:edit");
  const canDelete = isAdmin || hasPermission("report_templates:delete");

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [reportType, setReportType] = useState("invoice");
  const [pageSize, setPageSize] = useState<"A4" | "Letter">("A4");
  const [orientation, setOrientation] = useState<"portrait" | "landscape">("portrait");
  const [creating, setCreating] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [setAsFor, setSetAsFor] = useState<ReportTemplate | null>(null);
  const [setAsTemplateId, setSetAsTemplateId] = useState("");
  const [settingAs, setSettingAs] = useState(false);

  const { data: definitions = [] } = useQuery({
    queryKey: ["report-definitions"],
    queryFn: listReportDefinitions,
  });
  const { data: templates = [], isLoading } = useQuery({
    queryKey: ["report-templates"],
    queryFn: () => listReportTemplates(),
  });

  const rows = useMemo(() => templates, [templates]);
  const typeOptions = useMemo(() => mergeReportTypeOptions(definitions), [definitions]);
  const selectedType = typeOptions.find((d) => d.reportType === reportType);

  const refresh = () => qc.invalidateQueries({ queryKey: ["report-templates"] });

  const handleCreate = async () => {
    if (!name.trim()) {
      toast({ title: "Name required", description: "Enter a template name.", variant: "destructive" });
      return;
    }
    setCreating(true);
    try {
      const created = await createReportTemplate({
        name: name.trim(),
        reportType,
        pageSize,
        orientation,
      });
      await qc.invalidateQueries({ queryKey: ["report-templates"] });
      toast({ title: "Template created", description: `Default ${selectedType?.name || "document"} layout loaded. Customize and save.` });
      setCreateOpen(false);
      setName("");
      setLocation(`/report-templates/${created.id}/edit`);
    } catch (err: any) {
      toast({ title: "Could not create template", description: err.message, variant: "destructive" });
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicate = async (tpl: ReportTemplate) => {
    try {
      const copy = await duplicateReportTemplate(tpl.id);
      toast({ title: "Duplicated", description: copy.name });
      refresh();
    } catch (err: any) {
      toast({ title: "Duplicate failed", description: err.message, variant: "destructive" });
    }
  };

  const setAsChoices = useMemo(() => {
    if (!setAsFor) return [];
    return rows.filter((t) => t.reportDefinitionId === setAsFor.reportDefinitionId);
  }, [rows, setAsFor]);

  const openSetAs = (tpl: ReportTemplate) => {
    const sameType = rows.filter((t) => t.reportDefinitionId === tpl.reportDefinitionId);
    const inUse = sameType.find((t) => t.isActive && !t.isSystemTemplate)
      || sameType.find((t) => t.isSystemTemplate)
      || tpl;
    setSetAsFor(tpl);
    setSetAsTemplateId(String(inUse.id));
  };

  const handleSetAs = async () => {
    const chosen = rows.find((t) => String(t.id) === setAsTemplateId);
    if (!chosen) {
      toast({ title: "Select a template", description: "Choose which template to apply.", variant: "destructive" });
      return;
    }
    setSettingAs(true);
    try {
      if (chosen.isSystemTemplate) {
        const actives = rows.filter(
          (t) => t.reportDefinitionId === chosen.reportDefinitionId && t.isActive && !t.isSystemTemplate,
        );
        for (const active of actives) {
          await updateReportTemplate(active.id, { isActive: false });
        }
        try {
          await setActiveReportTemplate(chosen.id);
        } catch {
          // Deactivating custom templates already falls back to the system default.
        }
      } else {
        await setActiveReportTemplate(chosen.id);
      }
      toast({
        title: "Template set",
        description: `${chosen.name} will be used when generating ${chosen.reportTypeName || "this document"}.`,
      });
      setSetAsFor(null);
      refresh();
    } catch (err: any) {
      toast({ title: "Could not set template", description: err.message, variant: "destructive" });
    } finally {
      setSettingAs(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const tpl = rows.find((t) => t.id === deleteId);
      if (tpl?.isActive && !tpl.isSystemTemplate) {
        await updateReportTemplate(deleteId, { isActive: false });
      }
      await deleteReportTemplate(deleteId);
      toast({ title: "Template deleted" });
      setDeleteId(null);
      refresh();
    } catch (err: any) {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-8">
      <ManagementPageHeader
        title="Report Templates"
        action={
          canCreate ? (
            <Button
              className={cn("gap-2", inventoryCreateButtonClass)}
              style={inventoryCreateButtonStyle}
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-4 w-4" />Create Template
            </Button>
          ) : undefined
        }
      />

      <ManagementTableCard>
        <div className="flex items-center gap-2 border-b border-[#E8EDF5] px-5 py-3">
          <FileText className="h-4 w-4 text-[#2B7BE8]" />
          <p className="text-sm font-semibold text-[#0F172A]">Document templates</p>
        </div>
        {isLoading ? (
          <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-0">
                  <th className={cn(inventoryThClass, "rounded-l-xl")}>Template Name</th>
                  <th className={inventoryThClass}>Report Type</th>
                  <th className={inventoryThClass}>Status</th>
                  <th className={cn(inventoryThClass, "rounded-r-xl text-right")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((tpl) => (
                  <tr key={tpl.id} className={inventoryTrClass}>
                    <td className="px-4 py-3.5 font-medium text-[#111827]">{tpl.name}</td>
                    <td className="px-4 py-3.5 text-[#475569]">{tpl.reportTypeName || "—"}</td>
                    <td className="px-4 py-3.5">{statusBadge(tpl)}</td>
                    <td className="px-4 py-3.5 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8"><MoreHorizontal className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setLocation(`/report-templates/${tpl.id}/edit?mode=view`)}>
                            <Eye className="h-4 w-4 mr-2" />View
                          </DropdownMenuItem>
                          {canEdit && (
                            <DropdownMenuItem onClick={() => setLocation(`/report-templates/${tpl.id}/edit`)}>
                              <Pencil className="h-4 w-4 mr-2" />Edit
                            </DropdownMenuItem>
                          )}
                          {canCreate && (
                            <DropdownMenuItem onClick={() => handleDuplicate(tpl)}>
                              <Copy className="h-4 w-4 mr-2" />Duplicate
                            </DropdownMenuItem>
                          )}
                          {canEdit && (
                            <DropdownMenuItem onClick={() => openSetAs(tpl)}>
                              <Star className="h-4 w-4 mr-2" />Set As
                            </DropdownMenuItem>
                          )}
                          {canDelete && !tpl.isSystemTemplate && (
                            <DropdownMenuItem className="text-red-600" onClick={() => setDeleteId(tpl.id)}>
                              <Trash2 className="h-4 w-4 mr-2" />Delete
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-12 text-center text-[#6B7280]">No templates yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </ManagementTableCard>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className={cn(rtModalShellClass, "w-[calc(100vw-2rem)] max-w-2xl sm:max-w-2xl")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <FileText className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Create Template
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    The default {selectedType?.name || "document"} layout will load automatically. You will not start from a blank canvas.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>
          <div className="space-y-4 px-6 py-5">
            <div className="space-y-1.5">
              <Label className={rtFieldLabelClass}>Template Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={`Modern ${selectedType?.name || "Invoice"}`}
                className={inventoryFieldClass}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={rtFieldLabelClass}>Report Type</Label>
              <Select value={reportType} onValueChange={setReportType}>
                <SelectTrigger className={inventorySelectTriggerClass}><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-[11rem]">
                  <SelectGroup>
                    <SelectLabel>Sales</SelectLabel>
                    {typeOptions.filter((d) => d.group === "sales").map((d) => (
                      <SelectItem key={d.reportType} value={d.reportType}>{d.name}</SelectItem>
                    ))}
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>Purchase</SelectLabel>
                    {typeOptions.filter((d) => d.group === "purchase").map((d) => (
                      <SelectItem key={d.reportType} value={d.reportType}>{d.name}</SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className={rtFieldLabelClass}>Page Size</Label>
                <Select value={pageSize} onValueChange={(v) => setPageSize(v as any)}>
                  <SelectTrigger className={inventorySelectTriggerClass}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="A4">A4</SelectItem>
                    <SelectItem value="Letter">Letter</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className={rtFieldLabelClass}>Orientation</Label>
                <Select value={orientation} onValueChange={(v) => setOrientation(v as any)}>
                  <SelectTrigger className={inventorySelectTriggerClass}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="portrait">Portrait</SelectItem>
                    <SelectItem value="landscape">Landscape</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)} className={rtCancelBtnClass}>Cancel</Button>
            <Button
              disabled={creating}
              onClick={handleCreate}
              className={cn(inventoryCreateButtonClass, "px-5")}
              style={inventoryCreateButtonStyle}
            >
              {creating ? "Creating…" : "Open Designer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={setAsFor != null} onOpenChange={(open) => { if (!open) setSetAsFor(null); }}>
        <DialogContent className={cn(rtModalShellClass, "w-[calc(100vw-2rem)] max-w-lg sm:max-w-lg")}>
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <Star className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Set As
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Choose which {setAsFor?.reportTypeName || "document"} template to use when generating PDFs.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>
          <div className="space-y-1.5 px-6 py-5">
            <Label className={rtFieldLabelClass}>Template</Label>
            <Select value={setAsTemplateId} onValueChange={setSetAsTemplateId}>
              <SelectTrigger className={inventorySelectTriggerClass}><SelectValue placeholder="Select a template" /></SelectTrigger>
              <SelectContent className="max-h-[11rem]">
                <SelectGroup>
                  <SelectLabel>System default</SelectLabel>
                  {setAsChoices.filter((t) => t.isSystemTemplate).map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                  ))}
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>Custom</SelectLabel>
                  {setAsChoices.filter((t) => !t.isSystemTemplate).length === 0 ? (
                    <div className="px-2 py-1.5 text-sm text-muted-foreground">No custom templates yet</div>
                  ) : (
                    setAsChoices.filter((t) => !t.isSystemTemplate).map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {t.name}{t.isActive ? " (Active)" : ""}
                      </SelectItem>
                    ))
                  )}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <Button variant="outline" onClick={() => setSetAsFor(null)} className={rtCancelBtnClass}>Cancel</Button>
            <Button
              disabled={settingAs}
              onClick={handleSetAs}
              className={cn(inventoryCreateButtonClass, "px-5")}
              style={inventoryCreateButtonStyle}
            >
              {settingAs ? "Saving…" : "Apply"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteId != null} onOpenChange={(open) => { if (!open) setDeleteId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this template?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Printing will use another template of this type, or a new one you create.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={handleDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
