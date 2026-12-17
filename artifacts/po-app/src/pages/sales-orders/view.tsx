import { useDocNav } from "@/lib/doc-nav";
import { useGetSalesOrder, getGetSalesOrderQueryKey, getListSalesOrdersQueryKey, useDeleteSalesOrder, useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { useParams } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Trash2, Pencil, Eye, Lock, Mail, Receipt, Copy } from "lucide-react";
import { fmtDate } from "@/lib/utils";
import { generateSalesOrder_PDF } from "@/lib/pdf";
import { PdfPreviewModal, isSentToExternal } from "@/components/pdf-preview-modal";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { ManpowerCustomerBillingRatesViewCard } from "@/components/manpower-quotation-fields";
import { useAuth } from "@/contexts/auth-context";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateDocumentList } from "@/lib/invalidate-document-lists";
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

function buildSalesOrderCopyPrefill(doc: any) {
  const soItems = (doc.items as any[]) ?? [];
  const sub = Number(doc.subtotal) || 0;
  const disc = Number(doc.discountAmount) || 0;
  const taxAmt = Number(doc.tax) || 0;
  const taxable = sub - disc;
  const taxPct = taxable > 0 && taxAmt > 0
    ? Math.round((taxAmt / taxable) * 1000) / 10
    : 9;

  return {
    customerName: doc.customerName || "",
    customerAddress: doc.customerAddress || "",
    customerContact: doc.customerContact || "",
    customerContactEmail: doc.customerContactEmail || "",
    deliveryAddress: doc.deliveryAddress || "",
    currency: doc.currency || "SGD",
    paymentTerms: doc.paymentTerms || "30 Days Net",
    notes: doc.notes || "",
    termsAndConditions: doc.termsAndConditions || "",
    deliveryInstructions: doc.deliveryInstructions || "",
    customerNote: doc.customerNote || "",
    authorisedSignature: doc.authorisedSignature || "",
    deliveryDate: doc.deliveryDate || "",
    tax: taxPct,
    discountAmount: disc,
    discountPct: disc > 0 && sub > 0 ? parseFloat((disc / sub * 100).toFixed(2)) : 0,
    sourceSoNumber: doc.soNumber,
    items: soItems.map((it: any) => ({
      type: it.type || "item",
      sectionLabel: it.sectionLabel || "",
      sectionAlign: it.sectionAlign || "left",
      partNumber: it.partNumber || "",
      description: it.description || "",
      qty: Number(it.qty) || 1,
      uom: it.uom || "",
      unitPrice: Number(it.unitPrice) || 0,
      discount: Number(it.discount) || 0,
      isFoc: !!it.isFoc,
      itemImage: it.itemImage || "",
    })),
  };
}

export default function SalesOrderView() {
  const params = useParams();
  const id = Number(params.id);
  const { setLocation } = useDocNav();
  const { toast } = useToast();
  const { selectedCompany, canManage } = useAuth();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [converting, setConverting] = useState<"tax" | "do" | null>(null);
  const qc = useQueryClient();

  const handleConvert = async (type: "tax" | "do") => {
    setConverting(type);
    try {
      const res = await fetch(`/api/sales-orders/${id}/convert`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      });
      const raw = await res.text();
      let data: any = null;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        throw new Error(
          res.status === 404 || raw.trimStart().startsWith("<!")
            ? "Convert API is unavailable. Restart the API server and try again."
            : `Convert failed (${res.status})`,
        );
      }
      if (!res.ok) {
        if (res.status === 400 && data?.id) {
          setLocation(type === "tax" ? `/invoices/${data.id}/edit` : `/delivery-orders/${data.id}/edit`);
          return;
        }
        throw new Error(data?.error || "Failed to convert");
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: getGetSalesOrderQueryKey(id) }),
        qc.invalidateQueries({ queryKey: getListSalesOrdersQueryKey() }),
        invalidateDocumentList(qc, type === "tax" ? "invoices" : "delivery-orders"),
        ...(type === "tax" ? [invalidateDocumentList(qc, "delivery-orders")] : []),
      ]);

      toast({
        title: type === "tax" ? "Tax Invoice Created" : "Delivery Order Created",
        description: type === "tax" && data.doNumber
          ? `${data.number} created. Draft Delivery Order ${data.doNumber} also created.`
          : `${data.number} created successfully`,
      });
      setLocation(type === "tax" ? `/invoices/${data.id}/edit` : `/delivery-orders/${data.id}/edit`);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setConverting(null);
    }
  };

  const { data: doc, isLoading, refetch } = useGetSalesOrder(id, {
    query: { queryKey: getGetSalesOrderQueryKey(id), enabled: !!id },
  });

  const handleCopyToNew = () => {
    if (!doc) return;
    (window as any).__vedaPrefill = buildSalesOrderCopyPrefill(doc);
    setLocation("/sales-orders/new");
  };

  const { data: docSettings } = useGetSettings({
    query: { queryKey: getGetSettingsQueryKey() },
  });

  useAiAgentFormActions({
    onSave: () => {
      if (!id) return;
      setLocation(`/sales-orders/${id}/edit`);
    },
    onPreview: () => {
      setPreviewOpen(true);
    },
    onDownload: () => {
      setPreviewOpen(true);
    },
  });

  const deleteMutation = useDeleteSalesOrder();

  const fmt = (v: number) => formatCurrencySafe(v, (doc as any)?.currency);

  const resolveSoStatus = (d: any) => {
    const hasInv = !!d?.invId;
    const hasDo = !!d?.doId;
    if (hasInv && hasDo) return "converted";
    if (hasInv) return "converted_to_invoice";
    if (hasDo) return "converted_to_do";
    return d?.status || "draft";
  };

  const getStatusBadge = (s: string) => {
    switch (s) {
      case "confirmed": return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-sm py-1">Confirmed</Badge>;
      case "draft": return <Badge variant="secondary" className="text-sm py-1">Draft</Badge>;
      case "cancelled": return <Badge variant="destructive" className="text-sm py-1">Cancelled</Badge>;
      case "sent": return <Badge className="bg-violet-600 hover:bg-violet-700 text-sm py-1">Sent</Badge>;
      case "converted_to_invoice": return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-sm py-1">Convert to Invoice</Badge>;
      case "converted_to_do": return <Badge className="bg-sky-600 hover:bg-sky-700 text-sm py-1">Converted to DO</Badge>;
      case "converted": return <Badge className="bg-indigo-600 hover:bg-indigo-700 text-sm py-1">Converted</Badge>;
      default: return <Badge variant="outline" className="text-sm py-1">{s}</Badge>;
    }
  };

  if (isLoading) return (
    <div className="space-y-6">
      <Skeleton className="h-10 w-48" />
      <div className="grid md:grid-cols-2 gap-6">
        <Skeleton className="h-48" /><Skeleton className="h-48" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );

  if (!doc) return <div className="text-center py-20 text-muted-foreground">Sales order not found.</div>;

  const items = (doc.items as any[]) || [];
  const subtotal = Number(doc.subtotal) || 0;
  const tax = Number(doc.tax) || 0;
  const total = Number(doc.totalAmount) || 0;
  const discountAmt = Number((doc as any).discountAmount) || 0;
  const regularQtItems = items.filter((item: any) => item.type !== "section");
  const hasItemDiscount = regularQtItems.some((item: any) => Number(item.discount) > 0);
  const hasQtUom = regularQtItems.some((item: any) => item.uom && String(item.uom).trim() !== "");
  const hasQtPartNo = regularQtItems.some((item: any) => item.partNumber && String(item.partNumber).trim() !== "");
  const qtColCount = 2 + (hasQtPartNo ? 1 : 0) + (hasQtUom ? 1 : 0) + (hasItemDiscount ? 1 : 0) + 3;
  const md = (doc as any).manpowerDetails;
  const isManpower = !!(md && typeof md === "object" && (
    md.source || md.customerRate || md.supplierRate || md.weekdayOtRate || md.otSupplierRate
    || (Array.isArray(md.customerBillingRates) && md.customerBillingRates.length > 0)
  ));

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <StickyPageHeader className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/sales-orders")}><ArrowLeft className="h-4 w-4" /></Button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">{doc.soNumber}</h1>
              {getStatusBadge(resolveSoStatus(doc))}
            </div>
            <p className="text-muted-foreground text-sm mt-0.5">Created {fmtDate(doc.createdAt)}</p>
            {(doc as any).emailSentTo && (
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1 w-fit mt-1">
                <Mail className="h-3 w-3 shrink-0" />
                <span>{isSentToExternal((doc as any).emailSentTo) ? "Sent to External" : `Emailed to: ${(doc as any).emailSentTo}`}</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {(doc as any).isPrivate && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground border rounded-md px-2 py-1">
              <Lock className="h-3 w-3" />Private
            </span>
          )}
          <Button variant="outline" className="gap-2" onClick={() => setPreviewOpen(true)}>
            <Eye className="h-4 w-4" />Preview
          </Button>
          <Button
            variant="outline"
            className="gap-2 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
            onClick={() => handleConvert("tax")}
            disabled={!!converting || !!(doc as any).invId}
            title={(doc as any).invId ? "Already converted to Tax Invoice" : undefined}
          >
            {converting === "tax" ? <span className="h-4 w-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" /> : <Receipt className="h-4 w-4" />}
            Convert to Invoice
          </Button>

          <Button
            variant="outline"
            className="gap-2"
            onClick={() => setLocation(`/sales-orders/${id}/edit`)}
          >
            <Pencil className="h-4 w-4" />Edit
          </Button>
          <Button variant="outline" className="gap-2" onClick={handleCopyToNew}>
            <Copy className="h-4 w-4" />Copy to New Sales Order
          </Button>
          {canManage && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" size="icon"><Trash2 className="h-4 w-4" /></Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete Sales Order?</AlertDialogTitle>
                  <AlertDialogDescription>This will permanently delete {doc.soNumber}.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => deleteMutation.mutate({ id }, {
                    onSuccess: async () => {
                      qc.setQueryData(getListSalesOrdersQueryKey(), (old: any) =>
                        Array.isArray(old) ? old.filter((d: any) => d.id !== id) : old,
                      );
                      await invalidateDocumentList(qc, "sales-orders");
                      toast({ title: "Deleted" });
                      setLocation("/sales-orders");
                    },
                    onError: () => toast({ title: "Error", description: "Failed to delete", variant: "destructive" }),
                  })}>Delete</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </StickyPageHeader>

      <div className="grid md:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle className="text-base">Customer</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div><span className="font-medium text-base">{doc.customerName}</span></div>
            {doc.customerAddress && <p className="text-muted-foreground whitespace-pre-line">{doc.customerAddress}</p>}
            {doc.customerContact && (
              <div className="text-sm">
                <span className="text-muted-foreground">Contact: </span>
                <span>{doc.customerContact}</span>
              </div>
            )}
            {(doc as any).customerContactEmail && (
              <div className="text-sm">
                <span className="text-muted-foreground">Email: </span>
                <a href={`mailto:${(doc as any).customerContactEmail}`} className="text-primary hover:underline">
                  {(doc as any).customerContactEmail}
                </a>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Sales Order Details</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {(doc as any).qtNumber && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Quotation Ref No.</span>
                <button
                  type="button"
                  className="font-mono text-primary hover:underline"
                  onClick={() => (doc as any).qtId && setLocation(`/quotations/${(doc as any).qtId}`)}
                >
                  {(doc as any).qtNumber}
                </button>
              </div>
            )}
            {((doc as any).customerPoRef || (doc as any).poRefNo) && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Customer PO Ref No.</span>
                <span className="font-mono">{(doc as any).customerPoRef || (doc as any).poRefNo}</span>
              </div>
            )}
            {(doc as any).invNumber && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Converted to Tax Invoice</span>
                <button
                  type="button"
                  className="font-mono text-primary hover:underline"
                  onClick={() => (doc as any).invId && setLocation(`/invoices/${(doc as any).invId}`)}
                >
                  {(doc as any).invNumber}
                </button>
              </div>
            )}
            {(doc as any).doNumber && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Converted to DO</span>
                <button
                  type="button"
                  className="font-mono text-primary hover:underline"
                  onClick={() => (doc as any).doId && setLocation(`/delivery-orders/${(doc as any).doId}`)}
                >
                  {(doc as any).doNumber}
                </button>
              </div>
            )}
            {doc.paymentTerms && <div className="flex justify-between"><span className="text-muted-foreground">Payment Terms</span><span>{doc.paymentTerms}</span></div>}
            {doc.notes && <div><span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Notes</span><div className="mt-1 text-sm prose prose-sm max-w-none [&_p]:my-1 [&_ul]:pl-5 [&_ul]:my-1 [&_ol]:pl-5 [&_ol]:my-1 [&_li]:my-0.5" dangerouslySetInnerHTML={{ __html: (doc as any).notes || "" }} /></div>}
          </CardContent>
        </Card>
      </div>

      {isManpower && (
        <ManpowerCustomerBillingRatesViewCard
          manpowerDetails={md}
          currency={(doc as any).currency || "SGD"}
        />
      )}

      {!isManpower && (
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 border-b text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-6 py-3 text-left w-8">#</th>
                {hasQtPartNo && <th className="px-6 py-3 text-left whitespace-nowrap min-w-[140px]">Item / Part No.</th>}
                <th className="px-6 py-3 text-left">Description</th>
                <th className="px-6 py-3 text-right whitespace-nowrap">Qty</th>
                {hasQtUom && <th className="px-6 py-3 text-center whitespace-nowrap">UOM</th>}
                <th className="px-6 py-3 text-right whitespace-nowrap">Unit Price</th>
                {hasItemDiscount && <th className="px-6 py-3 text-right whitespace-nowrap">Disc %</th>}
                <th className="px-6 py-3 text-right whitespace-nowrap">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(() => { let _n = 0; return items.map((item: any, i: number) => {
                if (item.type === "section") {
                  return (
                    <tr key={i} className="bg-muted/40 border-b">
                      <td colSpan={qtColCount} className={`px-6 py-2 font-semibold text-sm text-foreground prose prose-sm max-w-none [&_p]:my-0.5 [&_ul]:my-0.5 [&_ol]:my-0.5 ${item.sectionAlign === "center" ? "text-center" : "text-left"}`} dangerouslySetInnerHTML={{ __html: item.sectionLabel || "Section" }} />
                    </tr>
                  );
                }
                _n++;
                const isFocItem = !!(item as any).isFoc;
                const qtDisplayAmount = isFocItem
                  ? (Number(item.amount) > 0 ? Number(item.amount) : Number(item.qty) * Number(item.unitPrice) * (1 - (Number(item.discount) || 0) / 100))
                  : (Number(item.amount) || (Number(item.qty) * Number(item.unitPrice)));
                return (
                  <tr key={i} className="hover:bg-muted/30">
                    <td className="px-6 py-3 text-muted-foreground align-top">{_n}</td>
                    {hasQtPartNo && <td className="px-6 py-3 text-muted-foreground align-top break-all">{item.partNumber || "—"}</td>}
                    <td className="px-6 py-3 font-medium align-top">
                      <div className="flex gap-3 items-start">
                        <div className="flex-1 min-w-0">
                          <div className="prose prose-sm max-w-none [&_p]:my-0 [&_ul]:my-0 [&_ol]:my-0" dangerouslySetInnerHTML={{ __html: item.description }} />
                          {isFocItem && <span className="inline-block mt-1 text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">FOC</span>}
                        </div>
                        {(item as any).itemImage && <img src={(item as any).itemImage} alt="" className="w-24 h-20 object-contain rounded border border-border flex-shrink-0" />}
                      </div>
                    </td>
                    <td className={`px-6 py-3 text-right align-top ${isFocItem ? "text-amber-600 font-medium" : ""}`}>{item.qty}</td>
                    {hasQtUom && <td className="px-6 py-3 text-center text-muted-foreground">{item.uom || "—"}</td>}
                    <td className={`px-6 py-3 text-right align-top ${isFocItem ? "text-amber-600 font-medium" : ""}`}>{fmt(Number(item.unitPrice) || 0)}</td>
                    {hasItemDiscount && <td className="px-6 py-3 text-right text-muted-foreground">{Number(item.discount) > 0 ? `${item.discount}%` : "—"}</td>}
                    <td className={`px-6 py-3 text-right align-top ${isFocItem ? "text-amber-600 font-medium" : ""}`}>{fmt(qtDisplayAmount)}</td>
                  </tr>
                );
              }); })()}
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
      )}

      <PdfPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={`Sales Order ${doc.soNumber}`}
        generatePdf={(opts) => generateSalesOrder_PDF(
          doc as any,
          selectedCompany,
          {
            ...(docSettings as any),
            // Customer-specific terms take priority over company-wide SalesOrder terms
            quotationTerms: (doc as any).customerquotationTerms || (docSettings as any)?.quotationTerms || "",
          },
          opts
        )}
        pdfFilename={`${doc.soNumber}.pdf`}
        defaultEmailTo={(doc as any).customerContactEmail || ""}
        defaultEmailSubject={`Sales Order ${doc.soNumber}`}
        defaultEmailBody={`Dear ${doc.customerContact || "Sir/Madam"},\n\nPlease find attached our Sales Order ${doc.soNumber} for your consideration.\n\nDo not hesitate to contact us if you have any questions.\n\nThank you.`}
        docInfo={{
          docType: "Sales Order",
          docNumber: doc.soNumber,
          customerName: doc.customerName,
          companyName: (selectedCompany as any)?.name || "RSV Infotech",
          items: ((doc.items as any[]) || []).filter((i: any) => i.type !== "section"),
          currency: (doc as any).currency || "SGD",
          totalAmount: Number(doc.totalAmount) || 0,
        }}
        onEdit={() => { setPreviewOpen(false); setLocation(`/sales-orders/${id}/edit`); }}
        askMarkSentOnClose
        markSentUrl={`/api/sales-orders/${id}/mark-sent`}
        onMarkAsSentExternal={async () => {
          await qc.invalidateQueries({ queryKey: getListSalesOrdersQueryKey() });
          await refetch();
        }}
        onEmailSent={async (recipients) => {
          await fetch(`/api/sales-orders/${id}/mark-sent`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sentTo: recipients }) });
          await qc.invalidateQueries({ queryKey: getListSalesOrdersQueryKey() });
          await refetch();
        }}
      />
    </div>
  );
}
