import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { X } from "lucide-react";

interface Props {
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  startAfterDay: number;
  onStartAfterDayChange: (value: number) => void;
  emails: string[];
  onEmailsChange: (value: string[]) => void;
}

export function VendorInvoicePaymentReminders({
  enabled,
  onEnabledChange,
  startAfterDay,
  onStartAfterDayChange,
  emails,
  onEmailsChange,
}: Props) {
  const [draft, setDraft] = useState("");

  function addEmail() {
    const next = draft.trim();
    if (!next || !next.includes("@")) return;
    if (emails.some((email) => email.toLowerCase() === next.toLowerCase())) {
      setDraft("");
      return;
    }
    onEmailsChange([...emails, next]);
    setDraft("");
  }

  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        <Label>Payment reminders</Label>
        <div className="flex h-11 items-center justify-between gap-3 rounded-md border border-input bg-background px-3">
          <p className="text-xs text-muted-foreground">After due date day</p>
          <Switch checked={enabled} onCheckedChange={onEnabledChange} />
        </div>
      </div>
      {enabled && (
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
          <div className="space-y-1">
            <Label className="text-xs">Remind after (days)</Label>
            <Input
              type="number"
              min={0}
              className="h-9"
              value={startAfterDay}
              onChange={(e) => {
                const n = Number(e.target.value);
                onStartAfterDayChange(Number.isFinite(n) ? Math.max(0, n) : 0);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Additional emails</Label>
            <div className="flex gap-2">
              <Input
                type="email"
                className="h-9"
                value={draft}
                placeholder="name@company.com"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addEmail();
                  }
                }}
              />
              <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={addEmail}>
                Add
              </Button>
            </div>
            {emails.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {emails.map((email) => (
                  <span key={email} className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 text-xs">
                    {email}
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => onEmailsChange(emails.filter((item) => item !== email))}
                      aria-label={`Remove ${email}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
