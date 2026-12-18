import { jsPDF } from "jspdf";
import html2canvas from "../vendor/html2canvas.mjs";
import { Download, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

export type Ir8aOfficialFormData = {
  year: number;
  employerName: string;
  employerUen: string;
  employerAddress: string;
  employerContact: string;
  employeeName: string;
  nric: string;
  dateOfBirth: string | null;
  gender: string;
  residentialAddress: string;
  designation: string;
  commencement: string | null;
  cessation: string | null;
  bank: string;
  grossSalary: number;
  bonus: number;
  directorsFees: number;
  fees: number;
  allowances: number;
  otherPayments: number;
  gross: number;
  employeeCpf: number;
  employerCpf: number;
  benefitsInKind: number;
  shareOption: number;
  retirementBenefits: number;
  incomeTaxBorne: number;
  incomeTaxBorneByEmployer: boolean;
  signatoryName: string;
  signatoryDesignation: string;
  declarationDate: string;
  signature: string;
};

function money(value: number) {
  return value.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dash(value?: string | null) {
  const text = String(value || "").trim();
  return text || "—";
}

function formatFormDate(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function formatGender(value?: string | null) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  if (raw.startsWith("m")) return "Male";
  if (raw.startsWith("f")) return "Female";
  return String(value || "").trim();
}

let printInProgress = false;

function ensurePrintStyle() {
  let style = document.getElementById("ir8a-print-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "ir8a-print-style";
    document.head.appendChild(style);
  }
  style.textContent = `
    #ir8a-print-root { display: none; }
    @media print {
      @page { size: A4 portrait; margin: 8mm; }
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; }
      body.ir8a-printing > *:not(#ir8a-print-root) { display: none !important; }
      #ir8a-print-root {
        display: block !important;
        width: 100% !important;
        margin: 0 auto !important;
        padding: 0 !important;
        position: static !important;
        overflow: visible !important;
        background: #fff !important;
      }
      #ir8a-print-root .ir8a-sheet {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 auto !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function layoutSheet(sheet: HTMLElement, widthPx = 794) {
  sheet.style.width = `${widthPx}px`;
  sheet.style.maxWidth = "none";
  sheet.style.margin = "0 auto";
  sheet.style.boxSizing = "border-box";
}

function waitForForm() {
  return new Promise<HTMLElement | null>((resolve) => {
    let tries = 0;
    const tick = () => {
      const node = document.getElementById("ir8a-official-form");
      if (node && node.getBoundingClientRect().height > 40) {
        resolve(node);
        return;
      }
      if (tries++ > 40) {
        resolve(node);
        return;
      }
      window.requestAnimationFrame(tick);
    };
    tick();
  });
}

export function downloadIr8aForm(data: Ir8aOfficialFormData) {
  void captureFormPdf(data);
  return true;
}

async function captureFormPdf(data: Ir8aOfficialFormData) {
  const node = await waitForForm();
  if (!node) return;
  const mount = document.createElement("div");
  mount.style.position = "fixed";
  mount.style.left = "-10000px";
  mount.style.top = "0";
  mount.style.width = "794px";
  mount.style.background = "#ffffff";
  const sheet = node.cloneNode(true);
  if (!(sheet instanceof HTMLElement)) return;
  layoutSheet(sheet);
  // Draw the frame in PDF coordinates so neither side is cropped by the capture.
  Object.assign(sheet.style, { border: "none", borderRadius: "0", boxShadow: "none", overflowWrap: "anywhere" });
  mount.appendChild(sheet);
  document.body.appendChild(mount);
  try {
    await document.fonts.ready;
    await Promise.all(Array.from(sheet.querySelectorAll("img"), img => img.decode().catch(() => undefined)));
    const bounds = sheet.getBoundingClientRect();
    const breaks = Array.from(sheet.querySelectorAll(":scope > section > *:not(:first-child)"),
      row => row.getBoundingClientRect().bottom - bounds.top);
    const canvas = await html2canvas(sheet, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
      width: Math.ceil(bounds.width),
      height: Math.ceil(bounds.height),
    });
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 6;
    const usableWidth = pageWidth - margin * 2;
    const usableHeight = pageHeight - margin * 2;
    const mmPerPixel = usableWidth / canvas.width;
    const capacity = Math.floor(usableHeight / mmPerPixel);
    const stops = breaks.map(y => Math.round(y * canvas.width / bounds.width)).reverse();
    const page = document.createElement("canvas");
    page.width = canvas.width;
    for (let top = 0; top < canvas.height;) {
      const limit = top + capacity;
      const bottom = limit >= canvas.height ? canvas.height :
        (stops.find(y => y > top && y <= limit) ?? limit);
      page.height = bottom - top;
      const ctx = page.getContext("2d");
      if (!ctx) throw new Error("Unable to render IR8A page");
      ctx.drawImage(canvas, 0, top, page.width, page.height, 0, 0, page.width, page.height);
      if (top) doc.addPage();
      const height = page.height * mmPerPixel;
      doc.addImage(page.toDataURL("image/jpeg", 0.95), "JPEG", margin, margin, usableWidth, height);
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.rect(margin, margin, usableWidth, height);
      top = bottom;
    }

    const safeName = (data.employeeName || "form").replace(/[^\w.-]+/g, "-");
    doc.save(`IR8A-${safeName}-YA${data.year}.pdf`);
  } finally {
    mount.remove();
  }
}

export function printIr8aForm() {
  const node = document.getElementById("ir8a-official-form");
  if (!node || printInProgress) return false;
  printInProgress = true;
  ensurePrintStyle();
  document.getElementById("ir8a-print-root")?.remove();
  const mount = document.createElement("div");
  mount.id = "ir8a-print-root";
  const sheet = node.cloneNode(true);
  mount.appendChild(sheet);
  if (sheet instanceof HTMLElement) layoutSheet(sheet);
  document.body.appendChild(mount);
  document.body.classList.add("ir8a-printing");
  const previousTitle = document.title;
  document.title = "FORM IR8A";
  const finish = () => {
    document.title = previousTitle;
    document.getElementById("ir8a-print-root")?.remove();
    document.body.classList.remove("ir8a-printing");
    printInProgress = false;
    window.removeEventListener("afterprint", finish);
  };
  window.addEventListener("afterprint", finish);
  window.print();
  return true;
}

function IrasMark() {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <img src="/iras-logo.png" alt="" className="h-14 w-14 shrink-0 object-contain" />
      <div className="min-w-0 text-[10px] font-semibold leading-tight tracking-[0.02em] text-[#6B7280]">
        <div>INLAND REVENUE</div>
        <div>AUTHORITY</div>
        <div>OF SINGAPORE</div>
      </div>
    </div>
  );
}

function FieldRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-2 border-b border-[#E5E7EB] px-3 py-1.5 text-[11px] leading-4">
      <span className="text-[#475569]">{label}</span>
      <span className={`font-medium text-[#111827] ${mono ? "tabular-nums" : ""}`}>{dash(value)}</span>
    </div>
  );
}

function AmountRow({
  label,
  value,
  indent,
  bold,
  tint,
}: {
  label: string;
  value?: number | null;
  indent?: boolean;
  bold?: boolean;
  tint?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)_110px] gap-2 border-b border-[#E5E7EB] px-3 py-1.5 text-[11px] leading-4 ${
        tint ? "bg-[#EEF5FC]" : ""
      }`}
    >
      <span className={`${indent ? "pl-4" : ""} ${bold ? "font-semibold text-[#0F172A]" : "text-[#334155]"}`}>
        {label}
      </span>
      <span className={`text-right tabular-nums ${bold ? "font-semibold text-[#0F172A]" : "text-[#111827]"}`}>
        {value == null ? "" : money(value)}
      </span>
    </div>
  );
}

function Note({ children }: { children: string }) {
  return <p className="px-3 py-1 text-[10px] leading-4 text-[#64748B]">{children}</p>;
}

export function Ir8aFormView({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: Ir8aOfficialFormData | null;
}) {
  // data.year is Year of Assessment; income year is the prior calendar year.
  const assessmentYear = data?.year ?? 0;
  const incomeYear = assessmentYear > 0 ? assessmentYear - 1 : 0;
  const othersTotal =
    (data?.allowances || 0) +
    (data?.fees || 0) +
    (data?.otherPayments || 0) +
    (data?.retirementBenefits || 0) +
    (data?.shareOption || 0) +
    (data?.benefitsInKind || 0);
  const taxBorne = Boolean(data?.incomeTaxBorneByEmployer);
  const declaredOn = formatFormDate(data?.declarationDate) || formatFormDate(new Date().toISOString());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[94vh] w-[min(900px,calc(100vw-1rem))] max-w-none flex-col gap-0 overflow-hidden bg-[#F4F7FB] p-0 [&>button]:hidden">
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] bg-white px-5 py-4 print:hidden">
          <div>
            <h2 className="text-xl font-bold text-[#1E3A5F]">IR8A Form</h2>
            <p className="text-sm text-[#64748B]">Year of Assessment {assessmentYear || ""}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-2 border-[#2563EB] text-[#2563EB] hover:bg-[#EFF6FF]"
              onClick={() => printIr8aForm()}
            >
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button
              type="button"
              className="h-9 gap-2 bg-[#2563EB] hover:bg-[#1D4ED8]"
              onClick={() => data && downloadIr8aForm(data)}
            >
              <Download className="h-4 w-4" /> Download PDF
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-[#64748B]"
              onClick={() => onOpenChange(false)}
              aria-label="Close IR8A form"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="overflow-y-auto px-4 py-4 sm:px-6">
          {data && (
            <article
              id="ir8a-official-form"
              className="ir8a-sheet mx-auto overflow-hidden rounded-md border border-[#94A3B8] bg-white text-[#0F172A] shadow-sm"
            >
              <header className="border-b border-[#94A3B8] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <IrasMark />
                  <div className="min-w-0 flex-1 text-center">
                    <h1 className="text-[22px] font-bold tracking-wide text-[#1E3A8A]">FORM IR8A</h1>
                    <p className="mt-1 text-[12px] font-semibold text-[#1E293B]">
                      Return of Employee&apos;s Remuneration for the Year Ended 31 Dec {incomeYear}
                    </p>
                    <p className="mt-1 text-[10px] text-[#475569]">
                      Fill in this form and give it to your employee by 1 Mar {assessmentYear}
                    </p>
                    <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#B45309]">
                      (DO NOT SUBMIT THIS FORM TO IRAS UNLESS REQUESTED TO DO SO)
                    </p>
                  </div>
                  <div className="w-[120px] rounded border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-2 text-center">
                    <p className="text-[9px] font-medium text-[#64748B]">Year of Assessment</p>
                    <p className="text-[22px] font-bold leading-none text-[#1E3A8A]">{assessmentYear}</p>
                    <p className="mt-1 text-[9px] leading-3 text-[#64748B]">
                      Income Year
                      <br />
                      1 Jan {incomeYear} – 31 Dec {incomeYear}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-[10px] leading-4 text-[#64748B]">
                  This Form will take about 10 minutes to complete. Please get ready the employee&apos;s personal
                  particulars and details of his/her employment income. Please read the explanatory notes when
                  completing this form.
                </p>
              </header>

              <section className="border-b border-[#94A3B8]">
                <div className="bg-[#E7F1FC] px-3 py-1.5 text-[11px] font-bold tracking-wide text-[#1D4ED8]">
                  EMPLOYER / EMPLOYEE PARTICULARS
                </div>
                <FieldRow label="Employer’s Tax Ref. No. / UEN" value={data.employerUen} />
                <FieldRow label="Employee’s Tax Reference No. (*NRIC / FIN / Passport)" value={data.nric} />
                <FieldRow label="Full Name of Employee as per NRIC / FIN / Passport" value={data.employeeName} />
                <FieldRow label="Date of Birth" value={formatFormDate(data.dateOfBirth)} />
                <FieldRow label="Sex" value={formatGender(data.gender)} />
                <FieldRow label="Residential Address" value={data.residentialAddress} />
                <FieldRow label="Designation" value={data.designation} />
                <FieldRow label="Name of Bank to which salary is credited" value={data.bank} />
                <Note>
                  If employment commenced and/or ceased during the year, state: (See Explanatory Note 5)
                </Note>
                <FieldRow label="Date of Commencement" value={formatFormDate(data.commencement)} />
                <FieldRow label="Date of Cessation" value={formatFormDate(data.cessation)} />
              </section>

              <section className="border-b border-[#94A3B8]">
                <div className="flex items-center justify-between bg-[#E7F1FC] px-3 py-1.5">
                  <h3 className="text-[11px] font-bold tracking-wide text-[#1D4ED8]">
                    INCOME (See Explanatory Note 9 unless otherwise specified)
                  </h3>
                  <span className="text-[11px] font-bold text-[#1D4ED8]">$</span>
                </div>
                <AmountRow
                  label="a) Gross Salary, Fees, Leave Pay, Wages and Overtime Pay"
                  value={data.grossSalary}
                />
                <AmountRow
                  label={`b) Bonus (non-contractual bonus paid in ${incomeYear} and/or contractual bonus)`}
                  value={data.bonus}
                />
                <AmountRow label="c) Director’s fees (approved at the company’s AGM/EGM)" value={data.directorsFees} />
                <div className="border-b border-[#E5E7EB] px-3 py-1.5 text-[11px] font-semibold text-[#0F172A]">
                  d) Others:
                </div>
                <AmountRow label="1. Allowances" value={data.allowances} indent />
                <AmountRow label="2. Gross Commission" value={data.fees} indent />
                <AmountRow
                  label="3. Lump sum payment: Gratuity / Notice Pay / Ex-gratia payment / Compensation for loss of office"
                  value={data.otherPayments}
                  indent
                />
                <AmountRow
                  label="4. Pension / Retirement benefits accrued from 1993 (Other than CPF Benefits)"
                  value={data.retirementBenefits}
                  indent
                />
                <AmountRow
                  label="5. Contributions made by employer to any Pension/Provident Fund constituted outside Singapore"
                  value={0}
                  indent
                />
                <AmountRow
                  label="6. Excess / Voluntary contribution to CPF by employer (less amount refunded/to be refunded)"
                  value={0}
                  indent
                />
                <AmountRow
                  label="7i. Gains or profits under S10(1)(b), including gains and profits from share options"
                  value={data.shareOption}
                  indent
                />
                <AmountRow
                  label='7ii. Gains or profits under S10(1)(g), including gains and profits from share options (to be declared under "Other Income" by employee)'
                  value={0}
                  indent
                />
                <AmountRow
                  label="8. Value of Benefits-in-kind [See Explanatory Note 12 and complete Appendix 8A]"
                  value={data.benefitsInKind}
                  indent
                />
                <AmountRow
                  label="TOTAL of items d1 to d8 (excluding 7ii)"
                  value={othersTotal}
                  bold
                  tint
                />
                <div className="border-b border-[#E5E7EB] px-3 py-1.5 text-[11px] font-semibold text-[#0F172A]">
                  e) Remission / Overseas Posting / Exempt Income
                </div>
                <AmountRow label="1. Remission: Amount of Income" value={0} indent />
                <FieldRow label="2. Overseas Posting (*Full Year / Part of the Year)" value="—" />
                <AmountRow label="3. Exempt Income" value={0} indent />
                <div className="border-b border-[#E5E7EB] px-3 py-1.5 text-[11px] leading-4 text-[#334155]">
                  <span className="font-semibold text-[#0F172A]">f) Employee&apos;s income tax borne by employer?</span>
                  <span className="ml-3 font-medium">* {taxBorne ? "YES" : "NO"}</span>
                </div>
                <Note>
                  If tax is fully borne by employer, DO NOT enter any amount in (i) and (ii)
                </Note>
                <AmountRow
                  label="(i) If tax is partially borne by employer, state the amount of income for which tax is borne by employer"
                  value={taxBorne ? data.incomeTaxBorne : 0}
                  indent
                />
                <AmountRow
                  label="(ii) If a fixed amount of tax is borne by employee, state the amount of tax to be paid by employee"
                  value={0}
                  indent
                />
                <AmountRow
                  label="Gross Employment Income (a + b + c + TOTAL of d1 to d8 excl. 7ii)"
                  value={data.gross + data.benefitsInKind + data.shareOption + data.retirementBenefits}
                  bold
                  tint
                />
              </section>

              <section className="border-b border-[#94A3B8]">
                <div className="bg-[#E7F1FC] px-3 py-1.5 text-[11px] font-bold tracking-wide text-[#1D4ED8]">
                  DEDUCTIONS (See Explanatory Note 10 - Deductions)
                </div>
                <AmountRow
                  label="EMPLOYEE’S COMPULSORY contribution to *CPF / Designated Pension or Provident Fund (less amount refunded/to be refunded)"
                  value={data.employeeCpf}
                  bold
                  tint
                />
                <FieldRow label="Name of Fund" value="CPF" />
                <Note>
                  Apply the appropriate CPF rates published by CPF Board. Do not include excess/voluntary contributions
                  to CPF, voluntary MediSave, Retirement Sum Topping-up, SRS, or overseas pension/provident fund in
                  this item.
                </Note>
                <AmountRow
                  label="Donations deducted from salaries for: *Yayasan Mendaki Fund / Community Chest of Singapore / SINDA / CDAC / ECF / Other tax exempt donations"
                  value={0}
                />
                <AmountRow label="Contributions deducted from salaries to Mosque Building Fund" value={0} />
                <AmountRow label="Life Insurance premiums deducted from salaries" value={0} />
                <AmountRow label="Employer’s CPF Contribution (for reference)" value={data.employerCpf} />
              </section>

              <section>
                <div className="bg-[#E7F1FC] px-3 py-1.5 text-[11px] font-bold tracking-wide text-[#1D4ED8]">
                  DECLARATION (See Explanatory Note 2)
                </div>
                <FieldRow label="Name of Employer" value={data.employerName} />
                <FieldRow label="Address of Employer" value={data.employerAddress} />
                <FieldRow label="Name of authorised person making the declaration" value={data.signatoryName} />
                <FieldRow label="Designation" value={data.signatoryDesignation} />
                <FieldRow label="Tel. No. / Email" value={data.employerContact} />
                <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-2 border-b border-[#E5E7EB] px-3 py-2 text-[11px] leading-4">
                  <span className="text-[#475569]">Signature</span>
                  <div>
                    {data.signature ? (
                      <img src={data.signature} alt="Employer signature" className="h-10 max-w-[180px] object-contain" />
                    ) : (
                      <span className="mb-1 mt-4 block h-6 border-b border-[#94A3B8]" />
                    )}
                  </div>
                </div>
                <FieldRow label="Date" value={declaredOn} />
                <div className="flex items-end justify-between gap-3 px-3 py-2 text-[10px] text-[#64748B]">
                  <p>There are penalties for failing to give a return or furnishing an incorrect or late return.</p>
                  <p className="shrink-0 font-medium text-[#475569]">IR8A (1/{assessmentYear}) &nbsp;* Delete where applicable</p>
                </div>
              </section>
            </article>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
