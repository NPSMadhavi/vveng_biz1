import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { useParams, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Pencil, Eye, Lock, Trash2, CheckCircle2, Mail } from "lucide-react";
import { fmtDate, cn } from "@/lib/utils";
import { generateVendorProformaInvoice_PDF } from "@/lib/pdf";
import { PdfPreviewModal, isSentToExternal } from "@/components/pdf-preview-modal";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { useAuth } from "@/contexts/auth-context";
import { useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { formatCurrency as formatCurrencySafe } from "@/lib/currencies";
import { StickyPageHeader } from "@/components/sticky-page-header";

function isoToReadable(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  return fmtDate(dateStr);
}

export default function VendorProformaInvoiceView() {
  const params = useParams();
  const id = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { selectedCompany, canManage } = useAuth();
  const qc = useQueryClient();

  const [previewOpen, setPreviewOpen] = useState(false);

  const { data: doc, isLoading, refetch } = useQuery<any>({
    queryKey: ["vendor-proforma-invoices", id],
    queryFn: async () => {
      const res = await fetch(`/api/vendor-proforma-invoices/${id}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load vendor proforma invoice");
      return res.json();
    },
    enabled: !!id,
  });

  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });

  useAiAgentFormActions({
    onSave: () => {
      if (!id) return;
      setLocation(`/vendor-proforma-invoices/${id}/edit`);
    },
    onPreview: () => {
      setPreviewOpen(true);
    },
    onDownload: () => {
      setPreviewOpen(true);
    },
  });

  const markSentMutation = useMutation({
    mutationFn: async (sentTo: string[]) => {
      const res = await fetch(`/api/vendor-proforma-invoices/${id}/mark-sent`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentTo }),
      });
      if (!res.ok) throw new Error("Failed to mark as sent");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vendor-proforma-invoices"] });
      refetch();
    },
  });

  const markConfirmedMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/vendor-proforma-invoices/${id}/mark-confirmed`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error("Failed to confirm");
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Vendor Proforma Invoice confirmed." });
      qc.invalidateQueries({ queryKey: ["vendor-proforma-invoices"] });
      refetch();
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const fmt = (v: number) => formatCurrencySafe(v, doc?.currency);

  const getStatusBadge = (s: string) => {
    switch (s) {
      case "confirmed": return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-sm py-1">Confirmed</Badge>;
      case "sent":      return <Badge className="bg-violet-600 hover:bg-violet-700 text-sm py-1">Sent</Badge>;
      case "draft":     return <Badge variant="secondary" className="text-sm py-1">Draft</Badge>;
      case "cancelled": return <Badge variant="destructive" className="text-sm py-1">Cancelled</Badge>;
      default:          return <Badge variant="outline" className="text-sm py-1">{s}</Badge>;
    }
  };

  if (isLoading) return (
    <div className="space-y-6">
      <Skeleton className="h-10 w-48" />
      <div className="grid md:grid-cols-2 gap-6"><Skeleton className="h-48" /><Skeleton className="h-48" /></div>
      <Skeleton className="h-64" />
    </div>
  );

  if (!doc) return <div className="text-center py-20 text-muted-foreground">Proforma invoice not found.</div>;

  const items = (doc.items as any[]) || [];
  const subtotal = Number(doc.subtotal) || 0;
  const tax = Number(doc.tax) || 0;
  const total = Number(doc.totalAmount) || 0;
  const discountAmt = Number(doc.discountAmount) || 0;
  const regularItems = items.filter((item: any) => item.type !== "section");
  const hasItemDiscount = regularItems.some((item: any) => Number(item.discount) > 0);
  const hasPartNo = regularItems.some((item: any) => item.partNumber && String(item.partNumber).trim() !== "");
  const hasUom = regularItems.some((item: any) => item.uom && String(item.uom).trim() !== "");
  const totalViewCols = 3 + (hasPartNo ? 1 : 0) + (hasItemDiscount ? 1 : 0) + (hasUom ? 1 : 0) + 2;

  const docStatus = doc.status as string;
  const isDraft = docStatus === "draft";
  const isConfirmed = docStatus === "confirmed";

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <StickyPageHeader className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/vendor-proforma-invoices")}><ArrowLeft className="h-4 w-4" /></Button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">{doc.vpiNumber}</h1>
              {getStatusBadge(doc.status)}
            </div>
            <p className="text-muted-foreground text-sm mt-0.5">Created {fmtDate(doc.createdAt)}</p>
            {doc.emailSentTo && (
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1 w-fit mt-1">
                <Mail className="h-3 w-3 shrink-0" />
                <span>{isSentToExternal(doc.emailSentTo) ? "Sent to External" : `Emailed to: ${doc.emailSentTo}`}</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {doc.isPrivate && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground border rounded-md px-2 py-1">
              <Lock className="h-3 w-3" />Private
            </span>
          )}
          <Button variant="outline" className="gap-2" onClick={() => setPreviewOpen(true)}>
            <Eye className="h-4 w-4" />Preview
          </Button>
          {(isDraft || isConfirmed) && (
            <Button variant="outline" className="gap-2" onClick={() => setLocation(`/vendor-proforma-invoices/${id}/edit`)}>
              <Pencil className="h-4 w-4" />Edit
            </Button>
          )}
          {isDraft && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button className="gap-2 bg-emerald-600 hover:bg-emerald-700" disabled={markConfirmedMutation.isPending}>
                  <CheckCircle2 className="h-4 w-4" />Confirm
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Confirm Vendor Proforma Invoice?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will mark <strong>{doc.vpiNumber}</strong> as confirmed. You can still edit it after confirming.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction className="bg-emerald-600 hover:bg-emerald-700" onClick={() => markConfirmedMutation.mutate()}>
                    Confirm
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {canManage && isDraft && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="icon" className="border-red-300 text-red-700 hover:bg-red-50" title="Delete">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will permanently delete <strong>{doc.vpiNumber}</strong>. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-red-600 hover:bg-red-700"
                    onClick={async () => {
                      try {
                        const res = await fetch(`/api/vendor-proforma-invoices/${id}`, { method: "DELETE", credentials: "include" });
                        if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed"); }
                        qc.setQueryData(["vendor-proforma-invoices"], (old: any) =>
                          Array.isArray(old) ? old.filter((d: any) => d.id !== id) : old,
                        );
                        await qc.invalidateQueries({ queryKey: ["vendor-proforma-invoices"] });
                        toast({ title: "Vendor Proforma Invoice deleted." });
                        setLocation("/vendor-proforma-invoices");
                      } catch (err: any) {
                        toast({ title: "Error", description: err.message, variant: "destructive" });
                      }
                    }}
                  >
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </StickyPageHeader>

      <div className="grid md:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle className="text-base">Vendor</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div><span className="font-medium text-base">{doc.vendorName}</span></div>
            {doc.vendorAddress && <p className="text-muted-foreground whitespace-pre-line">{doc.vendorAddress}</p>}
            {doc.vendorContact && (
              <div className="text-sm">
                <span className="text-muted-foreground">Contact: </span>
                <span>{doc.vendorContact}</span>
              </div>
            )}
            {doc.vendorContactEmail && (
              <div className="text-sm">
                <span className="text-muted-foreground">Email: </span>
                <a href={`mailto:${doc.vendorContactEmail}`} className="text-primary hover:underline">
                  {doc.vendorContactEmail}
                </a>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Vendor Proforma Invoice Details</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {doc.issueDate && <div className="flex justify-between"><span className="text-muted-foreground">Issue Date</span><span>{isoToReadable(doc.issueDate)}</span></div>}
            {doc.paymentTerms && <div className="flex justify-between"><span className="text-muted-foreground">Payment Terms</span><span>{doc.paymentTerms}</span></div>}
            {doc.pqRefNo && <div className="flex justify-between"><span className="text-muted-foreground">PQ Reference</span><span className="font-mono">{doc.pqRefNo}</span></div>}
            {doc.deliveryDate && <div className="flex justify-between"><span className="text-muted-foreground">Delivery Date</span><span>{isoToReadable(doc.deliveryDate)}</span></div>}
            {doc.currency && <div className="flex justify-between"><span className="text-muted-foreground">Currency</span><span>{doc.currency}</span></div>}
            {doc.notes && <div><span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Notes</span><div className="mt-1 text-sm prose prose-sm max-w-none [&_p]:my-1 [&_ul]:pl-5 [&_ul]:my-1 [&_ol]:pl-5 [&_ol]:my-1 [&_li]:my-0.5" dangerouslySetInnerHTML={{ __html: doc.notes || "" }} /></div>}
            {(doc as any).customerNote && (
              <div className="border-t pt-2 mt-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Customer Note</span>
                <p className="mt-1 text-sm text-foreground whitespace-pre-line">{(doc as any).customerNote}</p>
              </div>
            )}
            {(doc as any).deliveryInstructions && (
              <div className="border-t pt-2 mt-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Delivery Instructions</span>
                <p className="mt-1 text-sm text-foreground whitespace-pre-line">{(doc as any).deliveryInstructions}</p>
              </div>
            )}
            {(doc as any).termsAndConditions && (
              <div className="border-t pt-2 mt-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Additional Notes</span>
                <p className="mt-1 text-sm text-foreground whitespace-pre-line">{(doc as any).termsAndConditions}</p>
              </div>
            )}
            {(doc as any).authorisedSignature && (
              <div className="border-t pt-2 mt-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide block mb-1">Authorised Signature</span>
                <div className="border rounded bg-white p-2 w-fit max-w-[200px]">
                  <img src={(doc as any).authorisedSignature} alt="Signature" className="max-h-16 object-contain" />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 border-b text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-6 py-3 text-left w-8">#</th>
                {hasPartNo && <th className="px-6 py-3 text-left whitespace-nowrap min-w-[140px]">Item / Part Number</th>}
                <th className="px-6 py-3 text-left">Description</th>
                <th className="px-6 py-3 text-right whitespace-nowrap">Qty</th>
                {hasUom && <th className="px-6 py-3 text-center whitespace-nowrap">UOM</th>}
                <th className="px-6 py-3 text-right whitespace-nowrap">Unit Price</th>
                {hasItemDiscount && <th className="px-6 py-3 text-right whitespace-nowrap">Disc %</th>}
                <th className="px-6 py-3 text-right whitespace-nowrap">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(() => {
                let seq = 0;
                return items.map((item: any, i: number) => {
                  if (item.type === "section") {
                    return (
                      <tr key={i} className="bg-muted/40">
                        <td colSpan={totalViewCols} className={cn("px-6 py-2 font-semibold text-sm text-foreground prose prose-sm max-w-none [&_p]:my-0.5 [&_ul]:my-0.5 [&_ol]:my-0.5", item.sectionAlign === "center" ? "text-center" : "text-left")} dangerouslySetInnerHTML={{ __html: item.sectionLabel || "Section" }} />
                      </tr>
                    );
                  }
                  seq++;
                  const isFocItem = !!(item as any).isFoc;
                  const displayAmount = isFocItem
                    ? (Number(item.amount) > 0 ? Number(item.amount) : Number(item.qty) * Number(item.unitPrice) * (1 - (Number(item.discount) || 0) / 100))
                    : (Number(item.amount) || (Number(item.qty) * Number(item.unitPrice)));
                  return (
                    <tr key={i} className="hover:bg-muted/30">
                      <td className="px-6 py-3 text-muted-foreground align-top">{seq}</td>
                      {hasPartNo && <td className="px-6 py-3 text-muted-foreground align-top break-all">{item.partNumber || "—"}</td>}
                      <td className="px-6 py-3 font-medium align-top">
                        <div className="flex gap-3 items-start">
                          <div className="flex-1 min-w-0">
                            <div className="prose prose-sm max-w-none [&_p]:my-0 [&_ul]:my-0 [&_ol]:my-0" dangerouslySetInnerHTML={{ __html: item.description }} />
                            {isFocItem && <span className="inline-block mt-1 text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">FOC</span>}
                          </div>
                          {item.itemImage && <img src={item.itemImage} alt="" className="w-24 h-20 object-contain rounded border border-border flex-shrink-0" />}
                        </div>
                      </td>
                      <td className={`px-6 py-3 text-right align-top ${isFocItem ? "text-amber-600 font-medium" : ""}`}>{item.qty}</td>
                      {hasUom && <td className="px-6 py-3 text-center text-muted-foreground align-top">{item.uom || "—"}</td>}
                      <td className={`px-6 py-3 text-right align-top ${isFocItem ? "text-amber-600 font-medium" : ""}`}>{fmt(Number(item.unitPrice) || 0)}</td>
                      {hasItemDiscount && <td className="px-6 py-3 text-right text-muted-foreground align-top">{Number(item.discount) > 0 ? `${item.discount}%` : "—"}</td>}
                      <td className={`px-6 py-3 text-right align-top ${isFocItem ? "text-amber-600 font-medium" : ""}`}>{fmt(displayAmount)}</td>
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
        <div className="border-t p-6 flex justify-end bg-muted/10">
          <div className="w-72 space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{fmt(subtotal)}</span></div>
            {discountAmt > 0 && <div className="flex justify-between text-red-600"><span>Discount{subtotal > 0 ? ` (${Math.round(discountAmt / subtotal * 1000) / 10}%)` : ""}</span><span>-{fmt(discountAmt)}</span></div>}
            {discountAmt > 0 && <div className="flex justify-between text-xs text-muted-foreground"><span>Net Amount</span><span>{fmt(subtotal - discountAmt)}</span></div>}
            <div className="flex justify-between"><span className="text-muted-foreground">GST</span><span>{fmt(tax)}</span></div>
            <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span>{fmt(total)}</span></div>
          </div>
        </div>
      </Card>

      <PdfPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={`Vendor Proforma Invoice ${doc.vpiNumber}`}
        generatePdf={(opts) => generateVendorProformaInvoice_PDF(doc, selectedCompany, settings, opts)}
        pdfFilename={`${doc.vpiNumber}.pdf`}
        defaultEmailTo={doc.vendorContactEmail || ""}
        defaultEmailSubject={`Vendor Proforma Invoice ${doc.vpiNumber}`}
        defaultEmailBody={`Dear ${doc.vendorContact || "Sir/Madam"},\n\nPlease find attached our Vendor Proforma Invoice ${doc.vpiNumber} for your consideration.\n\nThank you.`}
        docInfo={{
          docType: "Vendor Proforma Invoice",
          docNumber: doc.vpiNumber,
          customerName: doc.vendorName,
          companyName: (selectedCompany as any)?.name || "RSV Infotech",
          items: ((doc.items as any[]) || []).filter((i: any) => i.type !== "section"),
          currency: (doc as any).currency || "SGD",
          totalAmount: Number(doc.totalAmount) || 0,
        }}
        onEdit={() => setLocation(`/vendor-proforma-invoices/${id}/edit`)}
        askMarkSentOnClose
        markSentUrl={`/api/vendor-proforma-invoices/${id}/mark-sent`}
        onMarkAsSentExternal={async () => {
          qc.invalidateQueries({ queryKey: ["vendor-proforma-invoices"] });
          await refetch();
        }}
        onEmailSent={(recipients) => markSentMutation.mutate(recipients)}
      />
    </div>
  );
}
