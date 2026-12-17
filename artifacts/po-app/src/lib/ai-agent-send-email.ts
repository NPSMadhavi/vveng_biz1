import { generatePO_PDF, generateInvoice_PDF, generateQuotation_PDF, generateDO_PDF, generateCreditNote_PDF, generateDebitNote_PDF } from "@/lib/pdf";
import { deliveryOrderPdfAttachments, markDeliveryOrdersSent } from "@/lib/invoice-delivery-order-email";

export type VedaEmailDocType = "inv" | "qt" | "po" | "do" | "cn" | "dn";

export const VEDA_EMAIL_DOC_TYPES: readonly VedaEmailDocType[] = ["inv", "qt", "po", "do", "cn", "dn"];

function base64ToBlob(base64: string, mime: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { credentials: "include", signal });
  if (!res.ok) {
    const err = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(err.error || `Failed to load document (${res.status})`);
  }
  return res.json();
}

function buildEmailCopy(
  docType: VedaEmailDocType,
  doc: any,
  companyName: string,
): { subject: string; body: string; filename: string; partyEmail?: string } {
  if (docType === "po") {
    const number = doc.poNumber || `PO-${doc.id}`;
    return {
      filename: `${number}.pdf`,
      partyEmail: doc.vendorContactEmail || undefined,
      subject: `${number} for ${doc.vendorName || "Vendor"} | ${companyName}`,
      body: `Dear ${doc.vendorContact || "Sir/Madam"},\n\nPlease find attached our Purchase Order ${number}.\n\nKindly acknowledge receipt and confirm acceptance.\n\nThank you.`,
    };
  }
  if (docType === "inv") {
    const number = doc.invNumber || `INV-${doc.id}`;
    return {
      filename: `${number}.pdf`,
      partyEmail: doc.customerContactEmail || undefined,
      subject: `Invoice ${number} | ${companyName}`,
      body: `Dear ${doc.customerContact || "Sir/Madam"},\n\nPlease find attached Invoice ${number} for your records.\n\nPlease arrange payment as per the agreed terms.\n\nThank you.`,
    };
  }
  if (docType === "qt") {
    const number = doc.qtNumber || `QT-${doc.id}`;
    return {
      filename: `${number}.pdf`,
      partyEmail: doc.customerContactEmail || undefined,
      subject: `Quotation ${number} | ${companyName}`,
      body: `Dear ${doc.customerContact || "Sir/Madam"},\n\nPlease find attached Quotation ${number}.\n\nThank you.`,
    };
  }
  if (docType === "cn" || docType === "dn") {
    // Same wording as the Credit / Debit Notes pages' own Send Email.
    const label = docType === "cn" ? "Credit Note" : "Debit Note";
    const number = (docType === "cn" ? doc.cnNumber : doc.dnNumber) || `${docType.toUpperCase()}-${doc.id}`;
    return {
      filename: `${number}.pdf`,
      partyEmail: doc.contactEmail || undefined,
      subject: `${label} ${number} | ${companyName}`,
      body: `Dear ${doc.contactPerson || "Sir/Madam"},\n\nPlease find attached ${label} ${number}.\n\nThank you.`,
    };
  }
  const number = doc.doNumber || `DO-${doc.id}`;
  return {
    filename: `${number}.pdf`,
    partyEmail: doc.customerContactEmail || undefined,
    subject: `Delivery Order ${number} | ${companyName}`,
    body: `Dear ${doc.customerContact || "Sir/Madam"},\n\nPlease find attached Delivery Order ${number}.\n\nThank you.`,
  };
}

async function generatePdfBase64(
  docType: VedaEmailDocType,
  doc: any,
  company: any,
): Promise<string> {
  let content: string | void;
  if (docType === "po") content = await generatePO_PDF(doc, company, { returnBase64: true });
  else if (docType === "inv") content = await generateInvoice_PDF(doc, company, null, { returnBase64: true });
  else if (docType === "qt") content = await generateQuotation_PDF(doc, company, null, { returnBase64: true });
  else if (docType === "cn") content = await generateCreditNote_PDF({ ...doc, items: doc.items || [] }, company, { returnBase64: true });
  else if (docType === "dn") content = await generateDebitNote_PDF({ ...doc, items: doc.items || [] }, company, { returnBase64: true });
  else content = await generateDO_PDF(doc, company, { returnBase64: true });

  if (typeof content !== "string" || !content) {
    throw new Error("Could not generate the PDF attachment.");
  }
  return content;
}

/**
 * Generate the document PDF in the browser and send it through /api/send-email,
 * then mark the document as sent. Used by Veda when the user asks to email a document.
 */
export async function vedaAutoSendDocumentEmail(options: {
  docType: VedaEmailDocType;
  id: number;
  recipients: string[];
  company?: any;
  companyName?: string;
  signal?: AbortSignal;
}): Promise<{ ok: true; recipients: string[]; docNumber: string } | { ok: false; error: string }> {
  const { docType, id, company } = options;
  const recipients = (options.recipients || [])
    .map((e) => String(e || "").trim())
    .filter(Boolean);

  if (!id) return { ok: false, error: "Missing document id." };
  if (recipients.length === 0) return { ok: false, error: "No recipient email provided." };

  try {
    const pathMap: Record<VedaEmailDocType, string> = {
      po: "purchase-orders",
      inv: "invoices",
      qt: "quotations",
      do: "delivery-orders",
      cn: "credit-notes",
      dn: "debit-notes",
    };
    const apiPath = pathMap[docType];
    options.signal?.throwIfAborted();
    const doc = await fetchJson<any>(`/api/${apiPath}/${id}`, options.signal);
    const companyName = options.companyName || company?.name || "BizOne";
    const copy = buildEmailCopy(docType, doc, companyName);
    const pdfBase64 = await generatePdfBase64(docType, doc, company);
    options.signal?.throwIfAborted();
    const deliveryOrders = docType === "inv"
      ? await deliveryOrderPdfAttachments({ id: doc.id, invNumber: doc.invNumber, soId: doc.soId }, company)
      : [];
    if (deliveryOrders.length > 0) {
      const names = deliveryOrders.map((file) => file.filename.replace(/\.pdf$/i, "")).join(", ");
      copy.body = copy.body.replace(
        `Please find attached Invoice ${doc.invNumber || `INV-${doc.id}`} for your records.`,
        `Please find attached Invoice ${doc.invNumber || `INV-${doc.id}`} and Delivery Order ${names}.`,
      );
    }

    const form = new FormData();
    form.append("to", recipients.join(", "));
    form.append("subject", copy.subject);
    form.append("body", copy.body);
    form.append("filename", copy.filename);
    if (docType === "po") form.append("poId", String(id));
    form.append("pdf", base64ToBlob(pdfBase64, "application/pdf"), copy.filename);
    for (const file of deliveryOrders) {
      form.append("attachments", base64ToBlob(file.content, "application/pdf"), file.filename);
    }

    // Once submitted, finish recording the result even if the conversation stops.
    options.signal?.throwIfAborted();
    const sendRes = await fetch("/api/send-email", {
      method: "POST",
      credentials: "include",
      body: form,
    });
    const sendData = await sendRes.json().catch(() => ({} as { error?: string }));
    if (!sendRes.ok) {
      throw new Error(sendData.error || `Failed to send email (${sendRes.status})`);
    }

    await fetch(`/api/${apiPath}/${id}/mark-sent`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sentTo: recipients }),
    });
    if (docType === "inv") {
      await markDeliveryOrdersSent({ id: doc.id, invNumber: doc.invNumber, soId: doc.soId }, recipients);
    }

    const docNumber =
      doc.poNumber || doc.invNumber || doc.qtNumber || doc.doNumber || doc.cnNumber || doc.dnNumber || String(id);

    return { ok: true, recipients, docNumber };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Failed to send email." };
  }
}
