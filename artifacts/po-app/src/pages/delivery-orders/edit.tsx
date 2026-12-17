import { FormQtyInput } from "@/components/form-qty-input";
import { useState, useEffect, useRef } from "react";
import { useForm, useFieldArray, type Resolver } from "react-hook-form";
import type { FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useParams, useLocation } from "wouter";
import { ContactAutocomplete } from "@/components/contact-autocomplete";
import { useGetDeliveryOrder, useUpdateDeliveryOrder, getGetDeliveryOrderQueryKey, getListDeliveryOrdersQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { FormStickyActions } from "@/components/form-sticky-actions";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { ItemImageField } from "@/components/item-image-field";
import { PaymentTermsSelect } from "@/components/payment-terms-select";
import { DirectoryPickerButton } from "@/components/directory-picker-button";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { Trash2, Save, ArrowLeft, Eye, Lock, Plus, FileInput, Package, X, Upload } from "lucide-react";
import { StockItemPickerDialog, type StockItemSelection } from "@/components/stock-item-picker-dialog";
import { ImportItemsDialog } from "@/components/import-items-dialog";
import { DeliveryDateField } from "@/components/delivery-date-field";
import { IssueDateField } from "@/components/issue-date-field";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { generateDO_PDF } from "@/lib/pdf";
import { UomSelect } from "@/components/uom-select";
import { useAuth } from "@/contexts/auth-context";
import { plainText } from "@/lib/utils";

const itemSchema = z.object({
  partNumber: z.coerce.string().default(""),
  description: z.coerce.string(),
  qty: z.coerce.number().min(1),
  uom: z.coerce.string().default(""),
  itemImage: z.coerce.string().default(""),
  serialNumbers: z.coerce.string().default(""),
});

const schema = z.object({
  customerName: z.string().min(1, "Customer name is required"),
  customerAddress: z.string().optional(),
  customerContact: z.string().optional(),
  customerContactEmail: z.string().email("Invalid email").optional().or(z.literal("")),
  deliveryAddress: z.string().optional(),
  issueDate: z.string().optional(),
  deliveryDate: z.string().optional(),
  paymentTerms: z.string().optional(),
  notes: z.string().optional(),
  termsAndConditions: z.string().optional(),
  deliveryInstructions: z.string().optional(),
  customerNote: z.string().optional(),
  authorisedSignature: z.string().optional(),
  isPrivate: z.boolean().default(false),
  status: z.enum(["draft", "confirmed", "cancelled", "sent"]),
  items: z.array(itemSchema).min(1),
});

export default function DeliveryOrderEdit() {
  const params = useParams();
  const id = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { selectedCompany } = useAuth();
  const queryClient = useQueryClient();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const initialized = useRef(false);

  const { data: doc } = useGetDeliveryOrder(id, {
    query: { queryKey: getGetDeliveryOrderQueryKey(id), enabled: !!id },
  });

  const attachment = useVoucherAttachment({
    storedPath: (doc as any)?.attachmentPath,
    storedName: (doc as any)?.attachmentName,
    viewHref: id ? `/api/delivery-orders/${id}/attachment` : undefined,
  });

  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema) as Resolver<z.input<typeof schema>, unknown, z.output<typeof schema>>,
    defaultValues: {
      customerName: "", customerAddress: "", customerContact: "", customerContactEmail: "",
      deliveryAddress: "",
      issueDate: "", deliveryDate: "", paymentTerms: "", notes: "", isPrivate: false, status: "draft",
      termsAndConditions: "", deliveryInstructions: "", customerNote: "", authorisedSignature: "",
      items: [{ partNumber: "", description: "", qty: 1, uom: "", itemImage: "", serialNumbers: "" }],
    },
  });
  useAiAgentFormFill(form);

  useEffect(() => {
    if (doc && !initialized.current) {
      const items = (doc.items as any[]) || [];
      form.reset({
        customerName: doc.customerName,
        customerAddress: doc.customerAddress || "",
        customerContact: doc.customerContact || "",
        customerContactEmail: (doc as any).customerContactEmail || "",
        deliveryAddress: (doc as any).deliveryAddress || "",
        issueDate: (doc as any).issueDate || "",
        deliveryDate: doc.deliveryDate || "",
        paymentTerms: (doc as any).paymentTerms || "",
        notes: doc.notes || "",
        termsAndConditions: (doc as any).termsAndConditions || "",
        deliveryInstructions: (doc as any).deliveryInstructions || "",
        customerNote: (doc as any).customerNote || "",
        authorisedSignature: (doc as any).authorisedSignature || "",
        isPrivate: (doc as any).isPrivate ?? false,
        status: (["draft", "confirmed", "cancelled", "sent"].includes(doc.status) ? doc.status : "draft") as any,
        items: items.length > 0 ? items.map((i: any) => ({
          partNumber: String(i.partNumber ?? ""),
          description: String(i.description ?? ""),
          qty: Number(i.qty) || 1,
          uom: i.uom || "",
          itemImage: (i as any).itemImage || "",
          serialNumbers: (i as any).serialNumbers || "",
        })) : [{ partNumber: "", description: "", qty: 1, uom: "", itemImage: "", serialNumbers: "" }],
      });
      initialized.current = true;
    }
  }, [doc]);

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const [stockPickerIndex, setStockPickerIndex] = useState<number | null>(null);
  const updateMutation = useUpdateDeliveryOrder();

  const [importExcelOpen, setImportExcelOpen] = useState(false);

  const appendLock = useRef(false);
  useEffect(() => {
    if (!initialized.current) return;
    const sub = form.watch((values, { name }) => {
      if (!name?.startsWith("items.")) return;
      const match = name.match(/^items\.(\d+)\./);
      if (!match) return;
      const idx = parseInt(match[1], 10);
      const allItems = values.items ?? [];
      if (idx !== allItems.length - 1) return;
      const last = allItems[idx];
      if (!last) return;
      const isEmpty = plainText(last.description) === "" && (Number(last.qty) <= 1);
      if (!isEmpty && !appendLock.current) {
        appendLock.current = true;
        const focused = document.activeElement as HTMLElement | null;
        append({ partNumber: "", description: "", qty: 1, uom: "", itemImage: "", serialNumbers: "" });
        requestAnimationFrame(() => { focused?.focus(); appendLock.current = false; });
      }
    });
    return () => sub.unsubscribe();
  }, [form, append]);

  function firstErrorMessage(errors: FieldErrors): string | undefined {
    for (const value of Object.values(errors)) {
      if (!value) continue;
      if ("message" in value && value.message) return String(value.message);
      const nested = firstErrorMessage(value as FieldErrors);
      if (nested) return nested;
    }
    return undefined;
  }

  function onFormInvalid(errors: FieldErrors<z.infer<typeof schema>>) {
    toast({
      title: "Cannot save",
      description: firstErrorMessage(errors) || "Please fill in all required fields.",
      variant: "destructive",
    });
  }

  async function onSubmit(values: z.infer<typeof schema>, openPreview = false) {
    if (isSubmitting) return;
    setIsSubmitting(true);
    const filledItems = values.items.filter(i =>
      plainText(i.partNumber) !== "" || plainText(i.description) !== ""
    ).map(i => ({
      ...i,
      partNumber: plainText(i.partNumber),
    }));
    if (filledItems.length === 0) {
      toast({ title: "Error", description: "At least one item required.", variant: "destructive" });
      setIsSubmitting(false);
      return;
    }
    const isCancelled = values.status === "cancelled";
    const newStatus = isCancelled ? "cancelled" : openPreview ? "confirmed" : values.status;
    updateMutation.mutate({ id, data: { ...values, status: newStatus as any /* "sent" is a real status the generated type leaves out */, items: filledItems as any, ...attachment.payload } }, {
      onSuccess: async () => {
        await queryClient.refetchQueries({ queryKey: getGetDeliveryOrderQueryKey(id) });
        await queryClient.invalidateQueries({ queryKey: getListDeliveryOrdersQueryKey() });
        setIsSubmitting(false);
        if (openPreview) { setPreviewOpen(true); }
        else { toast({ title: "Saved." }); }
      },
      onError: (err: any) => {
        toast({ title: "Error", description: err?.message || "Update failed.", variant: "destructive" });
        setIsSubmitting(false);
      },
    });
  }

  useAiAgentFormActions({
    onSave: () => { void form.handleSubmit((v) => onSubmit(v, false), onFormInvalid)(); },
    onPreview: () => { void form.handleSubmit((v) => onSubmit(v, true), onFormInvalid)(); },
    onDownload: () => { void form.handleSubmit((v) => onSubmit(v, true), onFormInvalid)(); },
  });

  if (!doc) return <div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" /></div>;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => setLocation(`/delivery-orders/${id}`)}><ArrowLeft className="h-4 w-4" /></Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">Edit Delivery Order</h1>
          <p className="text-muted-foreground mt-1">{doc.doNumber}</p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit((v) => onSubmit(v), onFormInvalid)} className="space-y-8">
          <div className="space-y-6">
            <Card className="rounded-xl border border-[#E8EEF5] shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Customer Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField control={form.control} name="customerName" render={({ field }) => (
                    <FormItem>
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <FormLabel className="text-[17px] font-semibold text-[#334155]">Customer Name <span className="text-destructive">*</span></FormLabel>
                        <DirectoryPickerButton
                          className="h-7 px-2.5 text-xs"
                          type="customer"
                          onSelect={
                            (c) => {
                              form.setValue("customerName", c.name);
                              form.setValue("customerAddress", c.fullAddress);
                              form.setValue("customerContact", c.contactPerson);
                              form.setValue("customerContactEmail", c.contactEmail);
                            }
                          }
                        />
                      </div>
                    <FormControl>
                            <ContactAutocomplete
                              type="customer"
                              value={field.value}
                              onChange={field.onChange}
                              onSelect={
                                (c) => {
                                  form.setValue("customerName", c.name);
                                  if (c.address) form.setValue("customerAddress", c.address);
                                  if (c.contact) form.setValue("customerContact", c.contact);
                                  if (c.email) form.setValue("customerContactEmail", c.email);
                                  if (c.deliveryAddress) form.setValue("deliveryAddress", c.deliveryAddress);
                                }
                              }
                              className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
                            />
                          </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="customerContact" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Person</FormLabel>
                      <FormControl><Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="customerContactEmail" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Email</FormLabel>
                      <FormControl><Input type="email" {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormField control={form.control} name="customerAddress" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Delivery Address</FormLabel>
                      <FormControl><Textarea className="resize-none rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" rows={3} {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-4"><CardTitle className="text-lg">Delivery Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField control={form.control} name="issueDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormControl>
                        <IssueDateField value={field.value || ""} onChange={field.onChange} label="DO Date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="paymentTerms" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Payment Terms</FormLabel>
                      <FormControl><PaymentTermsSelect value={field.value} onChange={field.onChange} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <div className="min-w-0">
                    <p className="mb-1.5 text-[17px] font-semibold text-[#334155]">Sales Order Ref No</p>
                    <p className="h-11 flex items-center px-3 rounded-xl border border-[#E2E8F0] bg-white text-sm font-mono text-[#94A3B8]">
                      {(doc as any).soNumber || "—"}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField control={form.control} name="deliveryDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Delivery Date</FormLabel>
                      <FormControl><DeliveryDateField value={field.value || ""} onChange={field.onChange} allowCustomText={false} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="isPrivate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Private Document</FormLabel>
                      <div className="flex h-11 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3">
                        <Lock className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                        <p className="flex-1 text-xs text-[#94A3B8]">Only you &amp; admins</p>
                        <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                      </div>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="status" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Status</FormLabel>
                      <select value={field.value} onChange={e => field.onChange(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring">
                        <option value="draft">Draft</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="pb-4 bg-muted/20 border-b">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">Items to Deliver</CardTitle>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7 text-primary border-primary/30 hover:bg-primary/5" onClick={() => setImportExcelOpen(true)}>
                    <FileInput className="h-3 w-3" /> Import from PDF / Excel
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/30 text-xs text-muted-foreground uppercase border-b">
                    <tr>
                      <th className="px-4 py-3 text-left w-8">#</th>
                      <th className="px-4 py-3 text-left w-32">Item No.</th>
                      <th className="px-4 py-3 text-left">Description</th>
                      <th className="px-4 py-3 text-right w-24">Qty</th>
                      <th className="px-4 py-3 text-center w-16">UOM</th>
                      <th className="px-4 py-3 w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {fields.map((field, index) => (
                      <tr key={field.id} className="border-b last:border-0 hover:bg-muted/20">
                        <td className="px-4 py-2 text-muted-foreground text-xs align-top pt-3">{index + 1}</td>
                        <td className="px-4 py-2 align-top">
                          <div className="flex gap-1 items-center">
                            <FormField control={form.control} name={`items.${index}.partNumber`} render={({ field }) => (
                              <FormItem className="flex-1"><FormControl><Input className="h-8 text-sm font-mono"  {...field} /></FormControl></FormItem>
                            )} />
                            <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-primary" title="Pick from stock catalog" onClick={() => setStockPickerIndex(index)}>
                              <Package className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                        <td className="px-4 py-2 align-top">
                          <div className="flex gap-2 items-start">
                            <FormField control={form.control} name={`items.${index}.description`} render={({ field }) => (
                              <FormItem className="flex-1 min-w-0"><FormControl><RichTextEditor value={field.value} onChange={field.onChange}  /></FormControl></FormItem>
                            )} />
                            <FormField control={form.control} name={`items.${index}.itemImage`} render={({ field }) => (
                              <FormItem><FormControl><ItemImageField value={field.value ?? ""} onChange={field.onChange} /></FormControl></FormItem>
                            )} />
                          </div>
                        </td>
                        <td className="px-4 py-2 align-top">
                          <FormField control={form.control} name={`items.${index}.qty`} render={({ field }) => (
                            <FormItem><FormControl><FormQtyInput value={field.value} onChange={(v) => field.onChange(v)} className="border-0 focus:bg-background" /></FormControl></FormItem>
                          )} />
                        </td>
                        <td className="px-4 py-2 align-top">
                          <FormField control={form.control} name={`items.${index}.uom`} render={({ field }) => (
                            <FormItem><FormControl><UomSelect value={field.value ?? ""} onChange={field.onChange} /></FormControl></FormItem>
                          )} />
                        </td>
                        <td className="px-4 py-2 align-top pt-2">
                          {fields.length > 1 && (
                            <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(index)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch">
            <Card className="min-w-0 flex-1">
              <CardHeader className="pb-4"><CardTitle className="text-lg">Additional Information</CardTitle></CardHeader>
              <CardContent>
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Internal Notes</FormLabel>
                    <FormControl>
                      <Textarea
                        value={field.value ?? ""}
                        onChange={field.onChange}
                        placeholder=""
                        className="min-h-[140px] resize-y bg-white"
                        rows={5}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </CardContent>
            </Card>
            <div className="w-full max-w-xl shrink-0 lg:self-stretch [&>div]:h-full [&>div]:max-w-none">
              {attachment.node}
            </div>
          </div>

          <FormStickyActions>
            <Button type="button" variant="outline" onClick={() => setLocation(`/delivery-orders/${id}`)}>Cancel</Button>
            <Button
              type="button"
 variant="outline"
 disabled={isSubmitting}
 className="gap-2 min-w-32"
 onClick={form.handleSubmit(v => onSubmit(v, false), onFormInvalid)}
            >
              <Save className="h-4 w-4" />
              {isSubmitting ? "Saving..." : "Save Changes"}
            </Button>
            <Button
              type="button"
 disabled={isSubmitting}
 className="gap-2"
 onClick={form.handleSubmit(v => onSubmit(v, true), onFormInvalid)}
            >
              <Eye className="h-4 w-4" />
              Save & Preview
            </Button>
          </FormStickyActions>
        </form>
      </Form>
      <StockItemPickerDialog
 open={stockPickerIndex !== null}
 onOpenChange={(v) => { if (!v) setStockPickerIndex(null); }}
        requireWarehouse
          onSelect={({ item, selectedSerials, qty }: StockItemSelection) => {
            if (stockPickerIndex === null) return;
            const desc = [item.name, item.description].filter(Boolean).join(" — ");
            form.setValue(`items.${stockPickerIndex}.partNumber`, item.code);
            form.setValue(`items.${stockPickerIndex}.description`, desc);
            form.setValue(`items.${stockPickerIndex}.uom`, item.uom);
            form.setValue(`items.${stockPickerIndex}.qty`, Number(qty) > 0 ? Number(qty) : 1);
            form.setValue(`items.${stockPickerIndex}.serialNumbers`, selectedSerials.join("\n"));
            setStockPickerIndex(null);
          }}
      />
      <ImportItemsDialog
 open={importExcelOpen}
 onClose={() => setImportExcelOpen(false)}
 onImport={(imported, replace) => {
          const newItems = imported.map(it => ({ partNumber: it.partNumber, description: it.description, qty: it.qty, uom: it.uom, itemImage: "", serialNumbers: "" }));
          if (replace) { form.setValue("items", newItems); } else { for (const item of newItems) append(item); }
        }}
      />
      <PdfPreviewModal
 open={previewOpen}
 onOpenChange={(open) => {
          setPreviewOpen(open);
          if (!open) setLocation(`/delivery-orders`);
        }}
 title={doc ? `Delivery Order ${doc.doNumber}` : "Delivery Order Preview"}
 generatePdf={(opts) => generateDO_PDF(doc!, selectedCompany, opts)}
 pdfFilename={doc ? `${doc.doNumber}.pdf` : "delivery-order.pdf"}
 defaultEmailTo={(doc as any)?.customerContactEmail || ""}
 defaultEmailSubject={doc ? `Delivery Order ${doc.doNumber}` : "Delivery Order"}
 docInfo={doc ? {
          docType: "Delivery Order",
          docNumber: doc.doNumber,
          customerName: doc.customerName,
          companyName: (selectedCompany as any)?.name || "RSV Infotech",
          items: ((doc.items as any[]) || []),
          currency: "SGD",
          totalAmount: 0,
        } : undefined}
        askMarkSentOnClose
        markSentUrl={`/api/delivery-orders/${id}/mark-sent`}
 onEmailSent={async (recipients) => {
          await fetch(`/api/delivery-orders/${id}/mark-sent`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sentTo: recipients }) });
          await queryClient.invalidateQueries({ queryKey: getGetDeliveryOrderQueryKey(id) });
          await queryClient.invalidateQueries({ queryKey: getListDeliveryOrdersQueryKey() });
        }}
 onEdit={() => { setPreviewOpen(false); }}
      />
    </div>
  );
}
