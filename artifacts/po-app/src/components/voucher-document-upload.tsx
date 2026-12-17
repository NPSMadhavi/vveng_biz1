import { OptionalMark } from "@/components/optional-mark";
import { useRef, useState } from "react";
import { CloudUpload, FileText } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { EmployeeScanFile } from "@/operations-8june/components/employees/EmployeeFiles";

export type VoucherAttachmentPayload = {
  attachmentData?: string | null;
  attachmentName?: string | null;
  attachmentRemoved?: boolean;
};

export function useVoucherAttachment(options?: {
  storedPath?: string | null;
  storedName?: string | null;
  viewHref?: string;
}) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileData, setFileData] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [removed, setRemoved] = useState(false);

  const showingNew = !!fileData;
  const showingStored = !removed && !fileData && !!options?.storedPath;
  const value = showingNew ? fileData : showingStored ? options?.storedPath : "";
  const name = showingNew
    ? fileName
    : showingStored
      ? options?.storedName || options?.storedPath?.split("/").pop() || "Uploaded file"
      : "";

  const payload: VoucherAttachmentPayload = showingNew
    ? { attachmentData: fileData, attachmentName: fileName, attachmentRemoved: false }
    : removed
      ? { attachmentRemoved: true, attachmentData: null, attachmentName: null }
      : {};

  function onPick(file: File | undefined) {
    if (!file) return;
    const allowed = ["application/pdf", "image/jpeg", "image/png"];
    if (!allowed.includes(file.type)) {
      toast({ title: "Upload PDF, JPG, or PNG", variant: "destructive" });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast({ title: "File must be 8 MB or smaller", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result.startsWith("data:")) return;
      setFileData(result);
      setFileName(file.name);
      setRemoved(false);
    };
    reader.readAsDataURL(file);
  }

  const node = (
    <div className="w-full max-w-xl rounded-xl border border-[#E8EEF5] bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] md:p-5">
      <div className="mb-2 flex items-center gap-2.5">
        <FileText className="h-5 w-5 shrink-0 text-[#2563EB]" strokeWidth={1.9} />
        <div className="min-w-0">
          <div className="text-sm font-medium leading-5 text-[#0F172A]">
            Upload Documents <OptionalMark />
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-[#64748B]">
            Attach a supporting PDF or image for this document.
          </p>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        className="hidden"
        onChange={(event) => {
          onPick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onPick(e.dataTransfer.files?.[0]);
        }}
        className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFC] px-4 py-8 text-center transition-colors hover:border-[#93C5FD] hover:bg-[#F8FBFF]"
      >
        <CloudUpload className="h-8 w-8 text-[#2563EB]" strokeWidth={1.6} />
        <div className="text-sm text-[#475569]">
          Drag &amp; drop or <span className="font-semibold text-[#2563EB]">click to upload</span>
        </div>
        <div className="text-xs text-[#94A3B8]">PDF, JPG, PNG (max 8 MB)</div>
      </button>
      <div className="mt-2">
        <EmployeeScanFile
          value={value || undefined}
          pickedName={name || undefined}
          href={!showingNew && showingStored ? options?.viewHref : undefined}
          onRemove={() => {
            setFileData(null);
            setFileName("");
            setRemoved(true);
          }}
        />
      </div>
    </div>
  );

  return { node, payload };
}
