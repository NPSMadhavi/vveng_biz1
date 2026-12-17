import { OptionalMark } from "@/components/optional-mark";
import { useQuery } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { Edit, ArrowLeft, Eye, Ban, Lock } from "lucide-react";
import { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { generateDebitNote_PDF } from "@/lib/pdf";
import { cn } from "@/lib/utils";
import { stripHtml } from "@/lib/vendor-invoice-items";
import { StickyPageHeader } from "@/components/sticky-page-header";

interface DebitNote {
  id: number; dnNumber: string; customerName: string; customerAddress: string | null;
  contactPerson: string | null; contactEmail: string | null;
  refInvNumber: string | null; reason: string | null;
  issueDate: string | null; currency: string;
  subtotal: number; discountAmount: number; taxRate: number; tax: number; totalAmount: number;
  status: string; voidReason: string | null; notes: string | null; isPrivate: boolean;
  items: any[]; createdByUsername: string | null; createdAt: string; paymentTerms: string | null;
}

function statusBadge(status: string) {
  if (status === "confirmed") return <Badge className="bg-emerald-100 text-emerald-800 border-0 text-sm px-3 py-1">Confirmed</Badge>;
  if (status === "void")      return <Badge className="bg-red-100 text-red-700 border-0 text-sm px-3 py-1">Void</Badge>;
  return <Badge className="bg-amber-100 text-amber-800 border-0 text-sm px-3 py-1">Draft</Badge>;
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  try { return new Date(d + "T00:00:00").toLocaleDateString("en-SG", { day: "2-digit", month: "short", year: "numeric" }); } catch { return d; }
}

function fmt(currency: string, n: number) {
  return `${currency} ${new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2 }).format(n)}`;
}

export default function DebitNoteView() {
  const { id } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { canManage, selectedCompany } = useAuth();
  const [showVoid, setShowVoid] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [showPreview, setShowPreview] = useState(false);

  const { data: doc, isLoading, refetch } = useQuery<DebitNote>({
    queryKey: ["debit-note", id],
    queryFn: async () => {
      const r = await fetch(`/api/debit-notes/${id}`, { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load");
      return r.json();
    },
  });

  async function handleConfirm() {
    const r = await fetch(`/api/debit-notes/${id}/confirm`, { method: "POST", credentials: "include" });
    if (r.ok) { toast({ title: "Credit note confirmed" }); refetch(); }
    else { const e = await r.json().catch(() => ({})); toast({ title: "Error", description: e.error, variant: "destructive" }); }
  }

  async function handleVoid() {
    const r = await fetch(`/api/debit-notes/${id}/void`, {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
      body: JSON.stringify({ reason: voidReason.trim() || null }),
    });
    if (r.ok) { toast({ title: "Credit note voided" }); setShowVoid(false); refetch(); }
    else { const e = await r.json().catch(() => ({})); toast({ title: "Error", description: e.error, variant: "destructive" }); }
  }

  if (isLoading) return <div className="text-center py-16 text-gray-400">Loading…</div>;
  if (!doc) return <div className="text-center py-16 text-red-500">Credit note not found</div>;

  const regularItems = doc.items.filter((i: any) => i.type !== "section");
  const hasPartNo = regularItems.some((i: any) => i.partNumber && String(i.partNumber).trim());
  const hasUom = regularItems.some((i: any) => i.uom && String(i.uom).trim());
  const hasFoc = regularItems.some((i: any) => !!i.isFoc);

  return (
    <div className="max-w-7xl mx-auto pb-20 space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <StickyPageHeader className="flex items-start justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setLocation("/debit-notes")}
            className="h-9 w-9 shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-2xl font-bold text-[#2563EB]">{doc.dnNumber}</h1>
          {doc.isPrivate && <Lock className="h-4 w-4 text-gray-400" />}
          {statusBadge(doc.status)}
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" className="gap-2" onClick={() => setShowPreview(true)}>
            <Eye className="h-4 w-4" />Preview
          </Button>
          {doc.status !== "void" && (
            <Button variant="outline" className="gap-2" onClick={() => setLocation(`/debit-notes/${id}/edit`)}>
              <Edit className="h-4 w-4" />Edit
            </Button>
          )}
          {doc.status === "draft" && (
            <Button className="bg-emerald-600 hover:bg-emerald-700 gap-2" onClick={handleConfirm}>
              Confirm Debit Note
            </Button>
          )}
          {doc.status !== "void" && canManage && (
            <Button variant="outline" className="gap-2 text-red-600 border-red-200 hover:bg-red-50" onClick={() => setShowVoid(true)}>
              <Ban className="h-4 w-4" />Void
            </Button>
          )}
        </div>
      </StickyPageHeader>

      {/* Void banner */}
      {doc.status === "void" && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
          <p className="text-red-700 font-semibold">This credit note has been voided.</p>
          {doc.voidReason && <p className="text-red-600 text-sm mt-1">Reason: {doc.voidReason}</p>}
        </div>
      )}

      {/* Info cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle className="text-sm text-gray-600">Vendor</CardTitle></CardHeader>
          <CardContent className="space-y-1.5">
            <p className="font-semibold text-gray-900">{doc.customerName}</p>
            {doc.customerAddress && <p className="text-sm text-gray-600 whitespace-pre-wrap">{doc.customerAddress}</p>}
            {doc.contactPerson && <p className="text-sm text-gray-500">Attn: {doc.contactPerson}</p>}
            {doc.contactEmail && <p className="text-sm text-gray-500">{doc.contactEmail}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm text-gray-600">Debit Note Details</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <dt className="text-gray-500">Debit Note Date</dt><dd className="font-medium">{fmtDate(doc.issueDate)}</dd>
              {(doc as any).vendorInvoiceDate && <><dt className="text-gray-500">Vendor Invoice Date</dt><dd className="font-medium">{fmtDate((doc as any).vendorInvoiceDate)}</dd></>}
              {doc.refInvNumber && <><dt className="text-gray-500">Ref Vendor Invoice</dt><dd className="font-mono font-medium text-gray-900">{doc.refInvNumber}</dd></>}
              <dt className="text-gray-500">Currency</dt><dd className="font-medium">{doc.currency}</dd>
              <dt className="text-gray-500">GST Treatment</dt>
              <dd className="font-medium">
                {Number(doc.taxRate) > 0 ? `Standard Rate (${Number(doc.taxRate).toFixed(1)}%)` : "Zero-Rated / Exempt"}
              </dd>
              {doc.paymentTerms && <><dt className="text-gray-500">Payment Terms</dt><dd className="font-medium">{doc.paymentTerms}</dd></>}
              <dt className="text-gray-500">Created By</dt><dd className="font-medium">{doc.createdByUsername || "—"}</dd>
            </dl>
            {doc.reason && (
              <div className="mt-3 pt-3 border-t border-gray-100">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Reason for Return</p>
                <p className="text-sm text-gray-700">{doc.reason}</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Items */}
      <Card>
        <CardHeader><CardTitle className="text-sm text-gray-600">Line Items</CardTitle></CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500">#</th>
                  {hasPartNo && <th className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500">Item / Part Number</th>}
                  <th className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500">Description</th>
                  <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500">Qty</th>
                  {hasUom && <th className="text-center px-4 py-2.5 text-xs font-semibold text-gray-500">UOM</th>}
                  <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500">Unit Price</th>
                  <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500">Disc %</th>
                  <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500">Amount</th>
                  {hasFoc && <th className="text-center px-4 py-2.5 text-xs font-semibold text-gray-500">FOC</th>}
                </tr>
              </thead>
              <tbody>
                {doc.items.map((item: any, idx: number) => {
                  const colSpan = 5 + (hasPartNo ? 1 : 0) + (hasUom ? 1 : 0) + (hasFoc ? 1 : 0);
                  if (item.type === "section") {
                    return (
                      <tr key={idx} className="bg-gray-50 border-b border-gray-100">
                        <td colSpan={colSpan} className="px-4 py-2 font-bold text-gray-700">
                          {stripHtml(item.sectionLabel || "")}
                        </td>
                      </tr>
                    );
                  }
                  let lineNum = 0;
                  doc.items.slice(0, idx + 1).forEach((i: any) => { if (i.type !== "section") lineNum++; });
                  return (
                    <tr key={idx} className="border-b border-gray-100 hover:bg-gray-50/40">
                      <td className="px-4 py-2.5 text-gray-400 text-xs">{lineNum}</td>
                      {hasPartNo && <td className="px-4 py-2.5 font-mono text-xs text-gray-500">{item.partNumber || "—"}</td>}
                      <td className="px-4 py-2.5 text-gray-700">{stripHtml(item.description || "") || "—"}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-600">{item.qty}</td>
                      {hasUom && <td className="px-4 py-2.5 text-center text-gray-600">{item.uom || "—"}</td>}
                      <td className="px-4 py-2.5 text-right font-mono text-gray-600">{new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2 }).format(Number(item.unitPrice))}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-gray-500">{Number(item.discount) > 0 ? `${item.discount}%` : "—"}</td>
                      <td className={cn("px-4 py-2.5 text-right font-mono font-medium", item.isFoc ? "text-amber-600" : "text-gray-800")}>
                        {new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2 }).format(Number(item.amount))}
                      </td>
                      {hasFoc && <td className="px-4 py-2.5 text-center text-xs text-gray-500">{item.isFoc ? "Yes" : "—"}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* Totals */}
          <div className="flex justify-end p-4 border-t border-gray-200">
            <div className="w-72 space-y-2 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal</span><span className="font-mono">{fmt(doc.currency, doc.subtotal)}</span>
              </div>
              {Number(doc.discountAmount) > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>Discount</span><span className="font-mono text-red-600">- {fmt(doc.currency, Number(doc.discountAmount))}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-600">
                <span>GST ({Number(doc.taxRate).toFixed(1)}%)</span><span className="font-mono">{fmt(doc.currency, doc.tax)}</span>
              </div>
              <div className="flex justify-between font-bold text-base border-t pt-2 text-gray-900">
                <span>Debit Total</span><span className="font-mono">{fmt(doc.currency, doc.totalAmount)}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {doc.notes && (
        <Card>
          <CardHeader><CardTitle className="text-sm text-gray-600">Notes</CardTitle></CardHeader>
          <CardContent><p className="text-sm text-gray-700">{doc.notes}</p></CardContent>
        </Card>
      )}

      {/* Void dialog */}
      <Dialog open={showVoid} onOpenChange={setShowVoid}>
        <DialogContent>
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Ban className="h-5 w-5 text-red-600" />Void Debit Note</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-600">Are you sure you want to void <strong>{doc.dnNumber}</strong>? This cannot be undone.</p>
            <div className="space-y-1.5">
              <Label>Reason <OptionalMark /></Label>
              <Textarea value={voidReason} onChange={e => setVoidReason(e.target.value)} placeholder="Reason for voiding…" rows={3} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowVoid(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleVoid}>Void Debit Note</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {showPreview && (
        <PdfPreviewModal
          open={showPreview}
          onOpenChange={setShowPreview}
          title={`Debit Note ${doc.dnNumber}`}
          generatePdf={(opts) => generateDebitNote_PDF(doc as any, selectedCompany, opts)}
          pdfFilename={`${doc.dnNumber}.pdf`}
          defaultEmailTo={doc.contactEmail || ""}
          defaultEmailSubject={`Debit Note ${doc.dnNumber}`}
          defaultEmailBody={`Dear ${doc.contactPerson || "Sir/Madam"},\n\nPlease find attached Debit Note ${doc.dnNumber}.\n\nThank you.`}
          docInfo={{
            docType: "Debit Note",
            docNumber: doc.dnNumber,
            customerName: (doc as any).customerName || doc.contactPerson || "",
            companyName: (selectedCompany as any)?.name || "RSV Infotech",
            items: ((doc.items as any[]) || []).filter((i: any) => i.type !== "section"),
            currency: (doc as any).currency || "SGD",
            totalAmount: Number((doc as any).totalAmount) || 0,
          }}
          onEdit={doc.status !== "void" ? () => setLocation(`/debit-notes/${id}/edit`) : undefined}
          askMarkSentOnClose
          markSentUrl={`/api/debit-notes/${id}/mark-sent`}
          onEmailSent={async (recipients) => {
            await fetch(`/api/debit-notes/${id}/mark-sent`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sentTo: recipients }),
            });
            await refetch();
          }}
          onMarkAsSentExternal={async () => {
            toast({ title: "Marked as sent", description: "Sent to External" });
            await refetch();
          }}
        />
      )}
    </div>
  );
}
