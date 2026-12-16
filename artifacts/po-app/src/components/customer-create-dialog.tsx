import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { AddressAutocomplete } from "@/components/address-autocomplete";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Globe, Info, Check, Trash2, Plus } from "lucide-react";
import { CountrySelect } from "@/operations-8june/components/forms/CountrySelect";
import { SingaporePhoneInput } from "@/components/singapore-phone-input";
import { formatSingaporePhoneForApi, parseSingaporePhoneDigits } from "@/lib/singapore-phone";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { useGetSettings } from "@workspace/api-client-react";
import { CURRENCIES } from "@/lib/currencies";
import { isInternationalParty } from "@/lib/countries";
import {
  CustomerSupervisorsField,
  SupervisorCredentialsCreatedDialog,
  type CustomerSupervisorInput,
  type GeneratedSupervisorCredential,
} from "@/components/customer-supervisors-field";

interface Customer {
  id: number;
  name: string;
  address: string | null;
  postalCode: string | null;
  country: string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  phone: string | null;
  currency: string | null;
  gstRegistered: boolean;
  gstNo: string | null;
  creditLimitEnabled: boolean;
  creditLimit: string | null;
  shipToAddress: string | null;
  quotationTerms: string | null;
  invoiceTerms: string | null;
  perHourAmount?: string | null;
  supervisors?: CustomerSupervisorInput[];
  isActive: boolean;
}

const blank = () => ({
  name: "", address: "", postalCode: "", country: "Singapore", contactPerson: "",
  contactEmail: "", phone: "", currency: "SGD", gstRegistered: false, gstNo: "",
  creditLimitEnabled: false, creditLimit: "",
  shipToAddress: "", quotationTerms: "", invoiceTerms: "", perHourAmount: "", usageType: "manpower" as "general" | "manpower", isActive: true, employeeIds: [] as number[],
  supervisors: [] as CustomerSupervisorInput[],
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (customer: Customer) => void;
  initialName?: string;
  usageType?: "general" | "manpower";
}

async function createCustomer(data: Partial<Customer>): Promise<Customer> {
  const res = await fetch("/api/customers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data),
  });
  if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to save"); }
  return res.json();
}

export function CustomerCreateDialog({ open, onOpenChange, onSuccess, initialName = "", usageType = "general" }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany } = useAuth();
  const companyCountry = selectedCompany?.country ?? "";
  const { data: settings } = useGetSettings({});
  const companyGstRate = settings?.gstRate ?? 9;
  const taxLabel = (settings as any)?.taxLabel ?? "GST";

  const [form, setForm] = useState(() => ({ ...blank(), name: initialName }));
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [generatedCreds, setGeneratedCreds] = useState<GeneratedSupervisorCredential[]>([]);

  const handleOpenChange = (v: boolean) => {
    if (v) setForm({ ...blank(), name: initialName, usageType });
    onOpenChange(v);
  };

  const setField = (k: string, val: any) => setForm(p => ({ ...p, [k]: val }));

  const isInternational = isInternationalParty(form.country, companyCountry);

  const mutation = useMutation({
    mutationFn: createCustomer,
    onSuccess: async (created: any) => {
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast({ title: "Customer created", description: created.name });
      onOpenChange(false);
      onSuccess(created);
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <>
    <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="max-w-lg max-h-[90vh] overflow-y-auto"
          onPointerDownOutside={(event) => {
            if (document.body.hasAttribute("data-employee-picker-open")) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (document.body.hasAttribute("data-employee-picker-open")) event.preventDefault();
          }}
          onFocusOutside={(event) => {
            if (document.body.hasAttribute("data-employee-picker-open")) event.preventDefault();
          }}
        >
        <DialogHeader>
          <DialogTitle>New Customer</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Company / Customer Name <span className="text-destructive">*</span></Label>
            <Input value={form.name} onChange={e => setField("name", e.target.value)} autoFocus />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Country</Label>
              <CountrySelect
                value={form.country}
                onChange={v => {
                  const intl = isInternationalParty(v, companyCountry);
                  setForm(p => ({ ...p, country: v, gstRegistered: intl ? false : p.gstRegistered, gstNo: intl ? "" : p.gstNo }));
                }}
                hideChevron
                className="h-9 shadow-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Phone Number</Label>
              <SingaporePhoneInput
                value={form.phone}
                onChange={(digits) => setField("phone", digits)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Address</Label>
            <AddressAutocomplete
              value={form.address}
              onChange={v => setField("address", v)}
              onPostalCodeChange={v => setField("postalCode", v)}
              country={form.country || undefined}
              placeholder=""
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Postal Code</Label>
              <Input value={form.postalCode} onChange={e => setField("postalCode", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Default Currency</Label>
              <Popover open={currencyOpen} onOpenChange={setCurrencyOpen} modal>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" role="combobox" className="w-full justify-between font-normal">
                    <span className={form.currency ? "text-foreground" : "text-muted-foreground"}>
                      {form.currency ? CURRENCIES.find(c => c.code === form.currency)?.label ?? form.currency : "Select currency (optional)"}
                    </span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Search currency…" />
                    <CommandList>
                      <CommandEmpty>No currency found.</CommandEmpty>
                      <CommandGroup>
                        {CURRENCIES.map(c => (
                          <CommandItem key={c.code} value={c.label} onSelect={() => { setField("currency", c.code); setCurrencyOpen(false); }}>
                            <Check className={`mr-2 h-4 w-4 ${form.currency === c.code ? "opacity-100" : "opacity-0"}`} />
                            {c.label}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Contact Person</Label>
              <Input value={form.contactPerson} onChange={e => setField("contactPerson", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Contact Email</Label>
              <Input type="email" value={form.contactEmail} onChange={e => setField("contactEmail", e.target.value)} />
            </div>
          </div>

          <CustomerSupervisorsField
            value={form.supervisors}
            onChange={(supervisors) => setField("supervisors", supervisors)}
          />

{isInternational ? (
            <div className="border rounded-lg p-4 bg-blue-50 border-blue-200 flex gap-3">
              <Globe className="h-4 w-4 text-blue-500 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-blue-800">International Customer — GST Not Applicable</p>
                <p className="text-xs text-blue-700 mt-1">
                  This customer is based in <strong>{form.country}</strong>, outside your company's country ({companyCountry}).
                  Exports to overseas customers are <strong>zero-rated (0%)</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-sm font-semibold">GST / Tax Registered</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">Toggle on if this customer is {taxLabel} registered ({companyGstRate}%)</p>
                </div>
                <Switch checked={form.gstRegistered} onCheckedChange={v => setField("gstRegistered", v)} />
              </div>
              {form.gstRegistered && (
                <div className="space-y-1.5">
                  <Label>GST / Tax Registration Number</Label>
                  <Input value={form.gstNo} onChange={e => setField("gstNo", e.target.value)} />
                </div>
              )}
            </div>
          )}

          {!form.country && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
              <Info className="h-3.5 w-3.5 shrink-0" />
              Select a country to determine if GST applies to this customer.
            </div>
          )}

          {false && (<div className="border rounded-lg p-4 space-y-3 bg-muted/30">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-semibold">Credit Limit</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Toggle on to set a credit limit. Tax invoices that exceed it will show a warning.
                </p>
              </div>
              <Switch
                checked={form.creditLimitEnabled}
                onCheckedChange={v => setField("creditLimitEnabled", v)}
              />
            </div>
            {form.creditLimitEnabled && (
              <div className="space-y-1.5">
                <Label>Credit Limit</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  placeholder=""
                  value={form.creditLimit}
                  onChange={e => setField("creditLimit", e.target.value)}
                />
              </div>
            )}
          </div>)}
          <div className="space-y-1.5">
            <Label>Quotation Terms &amp; Conditions <span className="text-muted-foreground text-xs font-normal">(optional)</span></Label>
            <Textarea
              value={form.quotationTerms || ""}
              onChange={e => setField("quotationTerms", e.target.value)}
              className="resize-none text-sm"
              rows={3}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Invoice Terms &amp; Conditions <span className="text-muted-foreground text-xs font-normal">(optional)</span></Label>
            <Textarea
              value={form.invoiceTerms || ""}
              onChange={e => setField("invoiceTerms", e.target.value)}
              className="resize-none text-sm"
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={() => {
              const digits = parseSingaporePhoneDigits(form.phone || "");
              mutation.mutate({
                ...form,
                phone: digits ? formatSingaporePhoneForApi(digits) : "",
              });
            }}
            disabled={!form.name || mutation.isPending}
          >
            {mutation.isPending ? "Saving…" : "Create Customer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <SupervisorCredentialsCreatedDialog
      credentials={generatedCreds}
      onClose={() => setGeneratedCreds([])}
    />
    </>
  );
}
