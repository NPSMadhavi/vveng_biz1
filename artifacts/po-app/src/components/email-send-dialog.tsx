import { useState, useRef, KeyboardEvent, useCallback, useEffect, type ReactNode } from "react";
import { Mail, Send, Loader2, Paperclip, X, Sparkles, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

export interface EmailDocInfo {
  docType: string;
  docNumber: string;
  customerName: string;
  companyName: string;
  items: { description: string }[];
  currency: string;
  totalAmount: number;
}

export interface EmailPdfAttachment {
  filename: string;
  content: string;
}

interface EmailSendDialogProps {
  defaultTo?: string;
  defaultSubject: string;
  defaultBody: string;
  pdfFilename?: string;
  generatePdf?: () => Promise<string>;
  /** When set, all generated PDFs are attached (first is the required PDF, rest are extras). */
  generateAttachments?: () => Promise<EmailPdfAttachment[]>;
  /** Labels shown in the attachments list. Falls back to pdfFilename. */
  pdfFilenames?: string[];
  triggerSize?: "default" | "sm" | "lg" | "icon";
  triggerLabel?: string;
  triggerClassName?: string;
  onSuccess?: (recipients: string[]) => void;
  poId?: number;
  docInfo?: EmailDocInfo;
  /** Controlled dialog (no trigger button). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
  timesheetAckToken?: string;
  /** Disable the Email trigger (e.g. waiting for approval token). */
  triggerDisabled?: boolean;
  /** Optional custom dialog title (e.g. "Email 1 of 2: ..."). */
  dialogTitle?: ReactNode;
  /** Optional banner rendered at the top of the dialog body (e.g. multi-recipient queue). */
  headerBanner?: ReactNode;
  /** Optional left-side footer action (e.g. "Skip & finish"). */
  footerLeft?: ReactNode;
  /** Optional custom Send button label (e.g. "Send 2 PDFs"). */
  sendButtonLabel?: string;
  /** When true, keep the dialog open after a successful send (used by multi-party queue). */
  keepOpenOnSuccess?: boolean;
}

interface EmailContact {
  id: number;
  email: string;
  name: string | null;
  useCount: number;
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function parseEmails(raw: string): string[] {
  return raw.split(/[,;\s]+/).map(e => e.trim()).filter(e => e.length > 0);
}

function base64ToBlob(base64: string, contentType: string) {
  const clean = base64.includes(",") ? base64.split(",")[1] : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: contentType || "application/octet-stream" });
}

async function fetchSuggestions(q: string): Promise<EmailContact[]> {
  try {
    const res = await fetch(`/api/email-contacts?q=${encodeURIComponent(q)}`, { credentials: "include" });
    if (!res.ok) return [];
    return await res.json();
  } catch { return []; }
}

async function trackEmails(emails: string[]) {
  try {
    await fetch("/api/email-contacts/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ emails }),
    });
  } catch { }
}

function composeEmailDraft(info: EmailDocInfo): { subject: string; body: string } {
  const plain = (value: unknown) => String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const docType = plain(info.docType) || "Document";
  const customerName = plain(info.customerName) || "Sir/Madam";
  const companyName = plain(info.companyName) || "our company";
  const docNumber = plain(info.docNumber);
  const desc = (info.items || [])
    .map((item) => plain(item.description))
    .find((text) => text && !/^(PQ|PO|INV|QT|SO|CN|DN|PI|VPI|DO|GRN)[\w-]*$/i.test(text));
  const topic = desc ? desc.split(" ").filter(Boolean).slice(0, 3).join(" ") : docType.replace(/s$/i, "");
  const amount = Number(info.totalAmount);
  const payable = Number.isFinite(amount) && amount > 0 ? ` for ${plain(info.currency) || "SGD"} ${amount.toFixed(2)}` : "";
  return {
    subject: `${docType} for ${topic} | ${companyName}`,
    body: [
      `Dear ${customerName},`,
      `Please find attached ${docType} ${docNumber}${payable}.`,
      "Please do not hesitate to contact us if you have any questions.",
      `Best regards,\n${companyName}`,
    ].join("\n\n"),
  };
}

function fallbackDocInfo(defaultSubject: string, filenames: string[]): EmailDocInfo {
  const [left = "Document", company = "Company"] = defaultSubject.split("|").map(s => s.trim());
  const forMatch = left.match(/^(.*?)\s+for\s+(.+)$/i);
  const docType = (forMatch?.[1] || left.split(/\s+/)[0] || "Document").trim();
  const customerName = (forMatch?.[2] || "Customer").replace(/\s*\(\d+\)\s*$/, "").trim() || "Customer";
  const numbers = filenames.map(n => n.replace(/\.pdf$/i, "")).filter(Boolean);
  return {
    docType,
    docNumber: numbers.join(", ") || left,
    customerName,
    companyName: company || "Company",
    items: numbers.map(n => ({ description: n })),
    currency: "SGD",
    totalAmount: 0,
  };
}

export function EmailSendDialog({
  defaultTo = "",
  defaultSubject,
  defaultBody,
  pdfFilename,
  generatePdf,
  generateAttachments,
  pdfFilenames,
  triggerSize = "default",
  triggerLabel,
  triggerClassName,
  onSuccess,
  poId,
  docInfo,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
  timesheetAckToken,
  triggerDisabled = false,
  dialogTitle,
  headerBanner,
  footerLeft,
  sendButtonLabel,
  keepOpenOnSuccess = false,
}: EmailSendDialogProps) {
  const { toast } = useToast();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const autoFilenames = pdfFilenames?.length ? pdfFilenames : (pdfFilename ? [pdfFilename] : []);
  const [recipients, setRecipients] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState(defaultBody);
  const [sending, setSending] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [sendingLabel, setSendingLabel] = useState("Sending…");
  const [suggestions, setSuggestions] = useState<EmailContact[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [extraFiles, setExtraFiles] = useState<File[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedBodyRef = useRef(defaultBody);

  const handleOpen = (isOpen: boolean) => {
    if (sending && !isOpen) return;
    if (isOpen) {
      const initial = parseEmails(defaultTo).filter(isValidEmail);
      setRecipients(initial);
      setInputValue(defaultTo && !initial.length ? defaultTo : "");
      setSubject(defaultSubject);
      setBody(defaultBody);
      setSuggestions([]);
      setShowSuggestions(false);
      setActiveSuggestion(-1);
      setExtraFiles([]);
    }
    setOpen(isOpen);
  };

  // Controlled open (no trigger) does not fire onOpenChange — apply the latest To/subject/body when it opens.
  useEffect(() => {
    if (!open) return;
    const initial = parseEmails(defaultTo).filter(isValidEmail);
    setRecipients(initial);
    setInputValue(defaultTo && !initial.length ? defaultTo : "");
    setSubject(defaultSubject);
    setBody(defaultBody);
    appliedBodyRef.current = defaultBody;
    setSuggestions([]);
    setShowSuggestions(false);
    setActiveSuggestion(-1);
    setExtraFiles([]);
    // Intentionally only when `open` becomes true, so typing is not overwritten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setBody((current) => {
      if (current === appliedBodyRef.current) {
        appliedBodyRef.current = defaultBody;
        return defaultBody;
      }
      return current;
    });
  }, [open, defaultBody]);

  const handleFilesPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (!picked.length) return;
    setExtraFiles(prev => {
      const existing = new Set(prev.map(f => f.name + f.size));
      return [...prev, ...picked.filter(f => !existing.has(f.name + f.size))];
    });
    e.target.value = "";
  };

  const removeExtraFile = (idx: number) =>
    setExtraFiles(prev => prev.filter((_, i) => i !== idx));

  const addRecipient = useCallback((raw: string) => {
    const emails = parseEmails(raw).filter(isValidEmail);
    if (emails.length) {
      setRecipients(prev => [...prev, ...emails.filter(e => !prev.includes(e))]);
      setInputValue("");
      setSuggestions([]);
      setShowSuggestions(false);
      setActiveSuggestion(-1);
    }
  }, []);

  const handleInputChange = (value: string) => {
    setInputValue(value);
    setActiveSuggestion(-1);

    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (value.trim().length >= 1) {
      debounceRef.current = setTimeout(async () => {
        const results = await fetchSuggestions(value.trim());
        const filtered = results.filter(r => !recipients.includes(r.email));
        setSuggestions(filtered);
        setShowSuggestions(filtered.length > 0);
      }, 200);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  };

  const selectSuggestion = (contact: EmailContact) => {
    setRecipients(prev => prev.includes(contact.email) ? prev : [...prev, contact.email]);
    setInputValue("");
    setSuggestions([]);
    setShowSuggestions(false);
    setActiveSuggestion(-1);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (showSuggestions && suggestions.length > 0) {
      if (e.key === "ArrowDown") { e.preventDefault(); setActiveSuggestion(i => Math.min(i + 1, suggestions.length - 1)); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setActiveSuggestion(i => Math.max(i - 1, -1)); return; }
      if (e.key === "Escape") { setShowSuggestions(false); setActiveSuggestion(-1); return; }
      if ((e.key === "Enter" || e.key === "Tab") && activeSuggestion >= 0) {
        e.preventDefault();
        selectSuggestion(suggestions[activeSuggestion]);
        return;
      }
    }
    if (["Enter", "Tab", ",", ";"].includes(e.key)) {
      e.preventDefault();
      if (inputValue.trim()) addRecipient(inputValue);
    } else if (e.key === "Backspace" && !inputValue && recipients.length) {
      setRecipients(prev => prev.slice(0, -1));
    }
  };

  const removeRecipient = (email: string) => setRecipients(prev => prev.filter(e => e !== email));

  const handleGenerateAI = () => {
    const payload = docInfo ?? fallbackDocInfo(defaultSubject, autoFilenames);
    const draft = composeEmailDraft(payload);
    setSubject(draft.subject);
    setBody(draft.body);
    toast({ title: "Email generated", description: "Subject and message are ready. You can edit them before sending." });

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    void fetch("/api/ai/generate-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (!data?.subject && !data?.body) return;
        setSubject((current) => (current === draft.subject && data.subject ? data.subject : current));
        setBody((current) => (current === draft.body && data.body ? data.body : current));
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timer));
  };

  const handleSend = async () => {
    const finalRecipients = [...recipients];
    if (inputValue.trim()) {
      parseEmails(inputValue).filter(isValidEmail).forEach(e => {
        if (!finalRecipients.includes(e)) finalRecipients.push(e);
      });
    }
    if (finalRecipients.length === 0) {
      toast({ title: "Recipient required", description: "Please enter at least one recipient email address.", variant: "destructive" });
      return;
    }

    setSending(true);
    setLaunched(true);
    const closeTimer = !keepOpenOnSuccess
      ? window.setTimeout(() => {
          setOpen(false);
          setLaunched(false);
        }, 2500)
      : undefined;
    setSendingLabel(generateAttachments ? "Generating PDFs…" : "Sending…");
    try {
      let pdfBase64 = "";
      let filename = pdfFilename || "document.pdf";
      const generatedExtras: { filename: string; content: string; contentType: string }[] = [];

      if (generateAttachments) {
        const atts = await generateAttachments();
        if (!atts.length) throw new Error("No PDFs could be generated.");
        pdfBase64 = atts[0].content;
        filename = atts[0].filename;
        for (const att of atts.slice(1)) {
          generatedExtras.push({ filename: att.filename, content: att.content, contentType: "application/pdf" });
        }
      } else if (generatePdf) {
        pdfBase64 = await generatePdf();
      } else {
        throw new Error("No PDF generator provided.");
      }

      setSendingLabel("Sending email…");

      const form = new FormData();
      form.append("to", finalRecipients.join(", "));
      form.append("subject", subject);
      form.append("body", body);
      form.append("filename", filename);
      if (poId) form.append("poId", String(poId));
      if (timesheetAckToken) form.append("timesheetAckToken", timesheetAckToken);
      form.append("pdf", base64ToBlob(pdfBase64, "application/pdf"), filename);
      for (const att of generatedExtras) {
        form.append("attachments", base64ToBlob(att.content, att.contentType || "application/pdf"), att.filename);
      }
      for (const file of extraFiles) {
        form.append("attachments", file, file.name);
      }

      const res = await fetch("/api/send-email", {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const data = await res.json().catch(() => ({} as { error?: string }));
      if (!res.ok) throw new Error(data.error || `Failed to send email (${res.status})`);
      await trackEmails(finalRecipients);
      toast({ title: "Email sent", description: `Email sent to ${finalRecipients.join(", ")}.` });
      await onSuccess?.(finalRecipients);
    } catch (err: any) {
      if (closeTimer) window.clearTimeout(closeTimer);
      setLaunched(false);
      toast({ title: "Failed to send", description: err.message || "Email could not be sent.", variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button
            variant="outline"
            size={triggerSize as any}
            className={cn("gap-2", triggerClassName)}
            disabled={triggerDisabled}
          >
            <Mail className="h-4 w-4" />
            {triggerLabel ?? (triggerSize === "sm" ? "Email" : "Send Email")}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        className="w-[calc(100vw-2rem)] max-w-3xl sm:max-w-3xl max-h-[min(90vh,820px)] flex flex-col overflow-visible rounded-[22px] border border-[#E2E8F0] bg-white p-0 shadow-[0_24px_60px_rgba(15,23,42,0.18)] [&>button]:right-5 [&>button]:top-5 [&>button]:flex [&>button]:h-9 [&>button]:w-9 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:text-[#334155] [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]"
        onPointerDownOutside={e => { if (sending) e.preventDefault(); }}
        onEscapeKeyDown={e => { if (sending) e.preventDefault(); }}
      >
        <div className="relative shrink-0 overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-4 pt-5">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <Mail className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[21px] font-bold tracking-tight text-[#0F172A]">
                  {dialogTitle ?? "Send Document via Email"}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                  {autoFilenames.length > 1
                    ? `${autoFilenames.length} generated PDFs will be attached to this email.`
                    : "The generated PDF will be automatically attached to this email."}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto space-y-4 px-6 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {headerBanner}
          <div className="space-y-1.5">
            <Label>To</Label>
            <div className="relative">
              <div
                className="flex flex-wrap gap-1.5 min-h-[42px] rounded-md border border-input bg-background px-3 py-2 cursor-text focus-within:ring-1 focus-within:ring-ring"
                onClick={() => inputRef.current?.focus()}
              >
                {recipients.map(email => (
                  <Badge key={email} variant="secondary" className="flex items-center gap-1 text-xs font-normal pr-1">
                    {email}
                    <button type="button" onClick={(e) => { e.stopPropagation(); removeRecipient(email); }} className="ml-0.5 rounded-full hover:bg-muted-foreground/20 p-0.5">
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
                <input
                  ref={inputRef}
                  value={inputValue}
                  onChange={e => handleInputChange(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onBlur={() => {
                    setTimeout(() => {
                      setShowSuggestions(false);
                      if (inputValue.trim() && !showSuggestions) addRecipient(inputValue);
                    }, 150);
                  }}
                  placeholder={recipients.length === 0 ? "recipient@example.com" : "Add more..."}
                  className="flex-1 min-w-[160px] bg-transparent outline-none text-sm placeholder:text-muted-foreground"
                  autoComplete="nope"
                />
              </div>
              {showSuggestions && suggestions.length > 0 && (
                <div className="absolute z-50 w-full mt-1 bg-popover border border-border rounded-md shadow-md max-h-48 overflow-y-auto">
                  {suggestions.map((contact, idx) => (
                    <button
                      key={contact.id}
                      type="button"
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors flex flex-col ${idx === activeSuggestion ? "bg-accent" : ""}`}
                      onMouseDown={(e) => { e.preventDefault(); selectSuggestion(contact); }}
                    >
                      {contact.name && <span className="font-medium">{contact.name}</span>}
                      <span className={contact.name ? "text-muted-foreground text-xs" : ""}>{contact.email}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="email-subject">Subject</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 text-xs text-primary hover:text-primary/80"
                onClick={handleGenerateAI}
                disabled={sending}
              >
                <Sparkles className="h-3.5 w-3.5" />Generate with AI
              </Button>
            </div>
            <Input id="email-subject" value={subject} onChange={e => setSubject(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email-body">Message</Label>
            <Textarea id="email-body" rows={6} value={body} onChange={e => setBody(e.target.value)} className="resize-y min-h-[120px] max-h-[220px] font-mono text-sm" />
          </div>

          {/* Attachments */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Attachments</Label>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Add file
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFilesPick}
              />
            </div>
            <div className="space-y-1 max-h-44 overflow-y-auto">
              {/* Auto-attached PDFs */}
              {autoFilenames.map((name) => (
                <div key={name} className="flex items-center gap-2 text-sm text-muted-foreground border rounded-md px-3 py-2 bg-muted/30">
                  <Paperclip className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1">{name}</span>
                  <span className="text-xs shrink-0">auto</span>
                </div>
              ))}
              {/* Extra attachments */}
              {extraFiles.map((file, idx) => (
                <div key={idx} className="flex items-center gap-2 text-sm border rounded-md px-3 py-2 bg-background">
                  <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate flex-1">{file.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {file.size < 1024 * 1024
                      ? `${(file.size / 1024).toFixed(0)} KB`
                      : `${(file.size / 1024 / 1024).toFixed(1)} MB`}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeExtraFile(idx)}
                    className="ml-1 rounded-full hover:bg-muted p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter className="shrink-0 flex-col sm:flex-col items-stretch gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-3">
          {sending && (
            <p className="text-xs text-muted-foreground text-center">
              {autoFilenames.length > 1
                ? `Sending ${autoFilenames.length} PDFs via Gmail. Please wait — this can take about a minute.`
                : "Please wait while the email is sent."}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <div>{footerLeft}</div>
            <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={sending || launched}
              className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[15px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSend}
              disabled={sending || launched}
              className="h-10 gap-2 overflow-visible rounded-xl px-6 text-[15px] font-semibold text-white hover:opacity-95 disabled:opacity-100"
              style={{ background: "linear-gradient(135deg, #0D2E6E 0%, #1B64E0 100%)", boxShadow: "0 4px 14px rgba(13, 46, 110, 0.28)" }}
            >
              <Send className={cn("h-4 w-4 transition-all duration-[2400ms] ease-in-out", launched && "-translate-y-[420px] translate-x-[420px] scale-150 text-[#1B64E0]")} />
              {sending ? sendingLabel : (sendButtonLabel ?? "Send Email")}
            </Button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
