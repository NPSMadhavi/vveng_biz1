import { OptionalMark } from "@/components/optional-mark";
import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Search, Edit2, Trash2, Mail, Plus, BookUser } from "lucide-react";
import { usePagination } from "@/hooks/use-pagination";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";
import { cn } from "@/lib/utils";

interface EmailContact {
  id: number;
  name: string | null;
  email: string;
  useCount: number;
  lastUsedAt: string;
}

const createButtonStyle = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
} as const;

export default function AddressBookPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [editContact, setEditContact] = useState<EmailContact | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [deleteContact, setDeleteContact] = useState<EmailContact | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState("");
  const [addEmail, setAddEmail] = useState("");

  const { data: contacts = [], isLoading } = useQuery<EmailContact[]>({
    queryKey: ["email-contacts"],
    queryFn: async () => {
      const res = await fetch("/api/email-contacts", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  const addMutation = useMutation({
    mutationFn: async ({ name, email }: { name: string; email: string }) => {
      const res = await fetch("/api/email-contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name, email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add contact");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["email-contacts"] });
      toast({ title: "Contact added." });
      setAddOpen(false);
      setAddName("");
      setAddEmail("");
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, name, email }: { id: number; name: string; email: string }) => {
      const res = await fetch(`/api/email-contacts/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name, email }),
      });
      if (!res.ok) throw new Error("Failed to update");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["email-contacts"] });
      toast({ title: "Contact updated." });
      setEditContact(null);
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/email-contacts/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["email-contacts"] });
      toast({ title: "Contact removed." });
      setDeleteContact(null);
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const filtered = useMemo(() => contacts.filter((c) =>
    c.email.toLowerCase().includes(search.toLowerCase()) ||
    (c.name || "").toLowerCase().includes(search.toLowerCase())
  ), [contacts, search]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filtered);

  useEffect(() => {
    setPage(1);
  }, [search, setPage]);

  const fmtDate = (s: string) => {
    try {
      return new Date(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    } catch {
      return s;
    }
  };

  const openAdd = () => {
    setAddName("");
    setAddEmail("");
    setAddOpen(true);
  };

  return (
    <>
      <ManagementPageHeader
        title="Address Book"
        action={
          <Button
            className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
            style={createButtonStyle}
            onClick={openAdd}
          >
            <Plus className="mr-2 h-4 w-4" /> Add Contact
          </Button>
        }
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-sm font-semibold text-[#2563EB]">
              <BookUser className="h-4 w-4" />
              All Contacts ({contacts.length})
            </span>
          </div>
          <div className="relative w-full min-w-[260px] max-w-md lg:w-[380px]">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        {isLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : contacts.length > 0 && filtered.length > 0 ? (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  {["Name", "Email", "Last Used", "Emails Sent", "Actions"].map((label, index, arr) => (
                    <TableHead
                      key={label}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                        index === 0 && "rounded-l-xl",
                        index === arr.length - 1 && "rounded-r-xl w-px",
                      )}
                    >
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedItems.map((contact) => (
                  <TableRow
                    key={contact.id}
                    className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">
                      {contact.name || "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                      {contact.email}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3.5 text-left text-base text-[#475569]">
                      {fmtDate(contact.lastUsedAt)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                      {contact.useCount}
                    </TableCell>
                    <TableCell className="w-px whitespace-nowrap px-4 py-3.5">
                      <div className="flex items-center justify-start gap-0.5">
                        <button
                          type="button"
                          title="Edit contact"
                          onClick={() => {
                            setEditContact(contact);
                            setEditName(contact.name || "");
                            setEditEmail(contact.email);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                        >
                          <Edit2 className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          title="Delete contact"
                          onClick={() => setDeleteContact(contact)}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#EF4444] shadow-none hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ManagementTableContainer>
        ) : (
          <ManagementEmptyState
            title={search ? "No results found" : "No contacts yet"}
            description={
              search
                ? "Try adjusting your search terms."
                : "Add a contact, or they'll be saved automatically when you send documents."
            }
            action={
              !search ? (
                <Button
                  className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                  style={createButtonStyle}
                  onClick={openAdd}
                >
                  <Plus className="mr-2 h-4 w-4" /> Add Contact
                </Button>
              ) : undefined
            }
          />
        )}
      </ManagementTableCard>

      <Dialog open={addOpen} onOpenChange={(v) => !v && setAddOpen(false)}>
        <DialogContent
          className={cn(
            "gap-0 overflow-hidden border-0 p-0 sm:max-w-[460px] sm:rounded-2xl",
            "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
            "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
            "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
            "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
            "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
          )}
        >
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <BookUser className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Add Contact
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Save a contact email for quick selection when sending documents.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>
          <div className="space-y-4 px-6 py-5">
            <div className="space-y-1.5">
              <Label>Display Name <OptionalMark /></Label>
              <Input value={addName} onChange={(e) => setAddName(e.target.value)} placeholder="John Smith" />
            </div>
            <div className="space-y-1.5">
              <Label>
                Email Address <span className="text-destructive">*</span>
              </Label>
              <Input
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                placeholder="john@company.com"
                type="email"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && addEmail) {
                    addMutation.mutate({ name: addName, email: addEmail });
                  }
                }}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="h-10 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[14px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <Button
              onClick={() => addMutation.mutate({ name: addName, email: addEmail })}
              disabled={addMutation.isPending}
              className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
            >
              {addMutation.isPending ? "Adding..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editContact} onOpenChange={(v) => !v && setEditContact(null)}>
        <DialogContent
          className={cn(
            "gap-0 overflow-hidden border-0 p-0 sm:max-w-[460px] sm:rounded-2xl",
            "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
            "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
            "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
            "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
            "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
          )}
        >
          <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <BookUser className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Edit Contact
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                    Update the contact display name or email address.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>
          <div className="space-y-4 px-6 py-5">
            <div className="space-y-1.5">
              <Label>Display Name <OptionalMark /></Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="John Smith" />
            </div>
            <div className="space-y-1.5">
              <Label>Email Address</Label>
              <Input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="john@company.com" />
            </div>
          </div>
          <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
            <button
              type="button"
              onClick={() => setEditContact(null)}
              className="h-10 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[14px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <Button
              onClick={() =>
                editContact &&
                updateMutation.mutate({ id: editContact.id, name: editName, email: editEmail })
              }
              disabled={updateMutation.isPending}
              className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteContact} onOpenChange={(v) => !v && setDeleteContact(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove contact?</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove <strong>{deleteContact?.email}</strong> from the address book. It won&apos;t affect any sent emails.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteContact && deleteMutation.mutate(deleteContact.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
