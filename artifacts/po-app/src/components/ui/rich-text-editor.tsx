import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
// import { Underline } from "@tiptap/extension-underline";
import { TextStyle, FontSize } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";
import { Image } from "@tiptap/extension-image";
import { Bold, Italic, UnderlineIcon, List, ListOrdered, Maximize2, Sparkles, Loader2, AlignLeft, AlignCenter, AlignRight, AlignJustify, SpellCheck2, Check, X } from "lucide-react";
import { Toggle } from "@/components/ui/toggle";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  GrammarExtension,
  extractDocumentTextWithPosMap,
  grammarPluginKey,
  makeGrammarDismissKey,
  mapIssuesToRanges,
  type MappedGrammarIssue,
  type RawGrammarIssue,
} from "@/components/ui/grammar-extension";

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function cleanWordHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?(o|w|m):[^>]*>/gi, "")
    .replace(/<o:[^>]*>[\s\S]*?<\/o:[^>]*>/gi, "")
    .replace(/<w:[^>]*>[\s\S]*?<\/w:[^>]*>/gi, "")
    .replace(/\s+class="[^"]*Mso[^"]*"/gi, "")
    .replace(/\s+style="[^"]*mso-[^"]*"/gi, "")
    .replace(/<span[^>]*>\s*<\/span>/gi, "");
}

function buildTableHtml(rows: string[][]): string {
  const trs = rows
    .map((cells) => `<tr>${cells.map((c) => `<td><p>${escapeHtml(c)}</p></td>`).join("")}</tr>`)
    .join("");
  return `<table><tbody>${trs}</tbody></table>`;
}

const FONT_SIZES = [
  { label: "Small", value: "11px" },
  { label: "Normal", value: "13px" },
  { label: "Large", value: "16px" },
  { label: "XL", value: "20px" },
];

const EDITOR_CONTENT_CLASSES = [
  "[&_p]:my-0",
  "[&_ul]:my-1 [&_ul]:pl-5 [&_ul]:list-disc",
  "[&_ol]:my-1 [&_ol]:pl-5 [&_ol]:list-decimal",
  "[&_li]:my-0",
  "[&_table]:border-collapse [&_table]:my-1 [&_table]:w-full",
  "[&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_td_p]:my-0",
  "[&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:bg-muted [&_th]:font-semibold [&_th_p]:my-0",
  "[&_img]:max-w-full [&_img]:max-h-48 [&_img]:rounded [&_img]:my-1",
].join(" ");

interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  expandable?: boolean;
  tall?: boolean;
  disabled?: boolean;
}

function EditorCore({
  value,
  onChange,
  placeholder = "Enter description...",
  className,
  expandable = true,
  tall = false,
  disabled = false,
}: RichTextEditorProps) {
  const isUpdatingRef = useRef(false);
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const [expanded, setExpanded] = useState(false);
  const [expandedHtml, setExpandedHtml] = useState("");
  const [formatting, setFormatting] = useState(false);

  // Live inline grammar checking state
  const [checkingGrammar, setCheckingGrammar] = useState(false);
  const [grammarIssues, setGrammarIssues] = useState<MappedGrammarIssue[]>([]);
  const [activeIssue, setActiveIssue] = useState<{ issue: MappedGrammarIssue; rect: DOMRect } | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const debounceTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastCheckedTextRef = useRef<string | null>(null);
  const dismissedKeysRef = useRef<Set<string>>(new Set());
  const floatingCardRef = useRef<HTMLDivElement | null>(null);
  const summaryPopoverRef = useRef<HTMLDivElement | null>(null);

  const runGrammarCheck = useCallback(async (ed: NonNullable<ReturnType<typeof useEditor>>, force = false) => {
    if (ed.isDestroyed || disabled) return;
    const { text, posMap } = extractDocumentTextWithPosMap(ed.state.doc);
    const trimmed = text.trim();
    const words = trimmed.split(/\s+/).filter(Boolean);

    if (trimmed.length < 6 || words.length < 2) {
      lastCheckedTextRef.current = text;
      abortControllerRef.current?.abort();
      setCheckingGrammar(false);
      setGrammarIssues([]);
      setActiveIssue(null);
      ed.view?.dispatch(ed.state.tr.setMeta(grammarPluginKey, { type: "clear" }));
      return;
    }

    if (!force && lastCheckedTextRef.current === text) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const sentText = text;
    setCheckingGrammar(true);

    try {
      const res = await fetch("/api/ai/check-grammar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: sentText }),
        credentials: "include",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error("Grammar check failed");
      const data = (await res.json()) as { issues?: RawGrammarIssue[] };
      if (controller.signal.aborted || ed.isDestroyed) return;

      const latest = extractDocumentTextWithPosMap(ed.state.doc);
      if (latest.text !== sentText) {
        return;
      }

      lastCheckedTextRef.current = sentText;
      const mapped = mapIssuesToRanges(
        Array.isArray(data.issues) ? data.issues : [],
        latest.text,
        latest.posMap,
        dismissedKeysRef.current,
      );
      setGrammarIssues(mapped);
      setActiveIssue(null);
      ed.view?.dispatch(ed.state.tr.setMeta(grammarPluginKey, { type: "set", issues: mapped }));
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        // fail silently — keep editor usable
      }
    } finally {
      if (abortControllerRef.current === controller) {
        setCheckingGrammar(false);
      }
    }
  }, [disabled]);

  const scheduleGrammarCheck = useCallback((ed: NonNullable<ReturnType<typeof useEditor>>) => {
    if (disabled) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runGrammarCheck(ed, false);
    }, 1200);
  }, [disabled, runGrammarCheck]);

  const contentHeightClass = tall
    ? "min-h-full"
    : "min-h-[60px] max-h-[200px] overflow-y-auto";

  const editor = useEditor({
    // React 19 / Strict Mode: avoid creating the editor during SSR/hydration
    // (prevents "Cannot read properties of null (reading 'cached')")
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ heading: false }),
      // Underline,
      TextStyle,
      FontSize,
      TextAlign.configure({ types: ["paragraph", "listItem"] }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Image.configure({ inline: false }),
      GrammarExtension.configure({
        onIssueClick: (issue, rect) => {
          setSummaryOpen(false);
          setActiveIssue({ issue, rect });
        },
      }),
    ],
    editable: !disabled,
    content: value || "",
    onUpdate({ editor: ed }) {
      if (ed.isDestroyed) return;
      isUpdatingRef.current = true;
      try {
        const html = ed.getHTML();
        onChange(html === "<p></p>" ? "" : html);
      } finally {
        isUpdatingRef.current = false;
      }
      const pluginIssues = grammarPluginKey.getState(ed.state)?.issues ?? [];
      setGrammarIssues(pluginIssues);
      setActiveIssue(null);
      scheduleGrammarCheck(ed);
    },
    editorProps: {
      attributes: {
        class: `${contentHeightClass} px-2.5 py-2 text-sm focus:outline-none ${EDITOR_CONTENT_CLASSES}`,
      },
      transformPastedHTML(html) {
        return cleanWordHtml(html);
      },
      handlePaste(_view, event) {
        const clipboardData = event.clipboardData;
        if (!clipboardData) return false;

        const imageFile = Array.from(clipboardData.items).find(
          (item) => item.type.startsWith("image/")
        );
        if (imageFile) {
          event.preventDefault();
          const file = imageFile.getAsFile();
          if (!file) return false;
          const reader = new FileReader();
          reader.onload = (e) => {
            const src = e.target?.result as string;
            if (src) editorRef.current?.commands.setImage({ src });
          };
          reader.readAsDataURL(file);
          return true;
        }

        const htmlData = clipboardData.getData("text/html");

        if (htmlData && /<table/i.test(htmlData)) {
          event.preventDefault();
          const parser = new DOMParser();
          const doc = parser.parseFromString(cleanWordHtml(htmlData), "text/html");
          const rows = Array.from(doc.querySelectorAll("tr"));
          if (rows.length > 0) {
            const grid = rows.map((row) =>
              Array.from(row.querySelectorAll("td, th")).map(
                (c) => (c.textContent ?? "").replace(/\s+/g, " ").trim()
              )
            );
            editorRef.current?.commands.insertContent(buildTableHtml(grid), {
              parseOptions: { preserveWhitespace: true },
            });
            return true;
          }
        }

        if (htmlData) {
          return false;
        }

        const textData = clipboardData.getData("text/plain");
        if (!textData) return false;

        const hasNewlines = textData.includes("\n");
        const hasTabs = textData.includes("\t");
        if (!hasNewlines && !hasTabs) return false;

        event.preventDefault();

        if (hasTabs) {
          const rows = textData
            .split("\n")
            .map((line) => line.split("\t").map((c) => c.trim()))
            .filter((cells) => cells.some((c) => c));
          editorRef.current?.commands.insertContent(buildTableHtml(rows), {
            parseOptions: { preserveWhitespace: true },
          });
        } else {
          const lines = textData.split("\n");
          const html = lines
            .map((line) => `<p>${escapeHtml(line) || "<br>"}</p>`)
            .join("");
          editorRef.current?.commands.insertContent(html, {
            parseOptions: { preserveWhitespace: true },
          });
        }
        return true;
      },
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isUpdatingRef.current) return;
    // View can be briefly null while TipTap tears down / remounts (React Strict Mode)
    if (!editor.view) return;
    try {
      const currentHTML = editor.getHTML();
      const normalizedCurrent = currentHTML === "<p></p>" ? "" : currentHTML;
      if (normalizedCurrent !== value) {
        editor.commands.setContent(value || "", { emitUpdate: false });
      }
    } catch {
      // Editor mid-destroy — ignore sync until next mount
    }
  }, [value, editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(!disabled);
  }, [disabled, editor]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!activeIssue && !summaryOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveIssue(null);
        setSummaryOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (activeIssue && !floatingCardRef.current?.contains(target) && !target.closest?.("[data-grammar-id]")) {
        setActiveIssue(null);
      }
      if (summaryOpen && !summaryPopoverRef.current?.contains(target) && !target.closest?.("[data-grammar-trigger]")) {
        setSummaryOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [activeIssue, summaryOpen]);

  if (!editor || editor.isDestroyed) return null;

  const applyGrammarIssue = (issue: MappedGrammarIssue) => {
    const latestIssues = grammarPluginKey.getState(editor.state)?.issues ?? [];
    const current = latestIssues.find((i) => i.id === issue.id) ?? issue;
    const remaining = latestIssues.filter((i) => i.id !== current.id);

    editor.chain().focus().command(({ tr, dispatch }) => {
      if (dispatch) {
        tr.insertText(current.suggestion, current.from, current.to);
        const remapped = remaining
          .map((r) => ({
            ...r,
            from: tr.mapping.map(r.from, 1),
            to: tr.mapping.map(r.to, -1),
          }))
          .filter((r) => r.to > r.from);
        tr.setMeta(grammarPluginKey, { type: "set", issues: remapped });
        setGrammarIssues(remapped);
      }
      return true;
    }).run();
    lastCheckedTextRef.current = extractDocumentTextWithPosMap(editor.state.doc).text;
    setActiveIssue(null);
  };

  const ignoreGrammarIssue = (issue: MappedGrammarIssue) => {
    dismissedKeysRef.current.add(makeGrammarDismissKey(issue.original, issue.suggestion));
    const latestIssues = grammarPluginKey.getState(editor.state)?.issues ?? [];
    const remaining = latestIssues.filter((i) => i.id !== issue.id);
    editor.view?.dispatch(editor.state.tr.setMeta(grammarPluginKey, { type: "set", issues: remaining }));
    setGrammarIssues(remaining);
    setActiveIssue(null);
  };

  const applyAllGrammarIssues = () => {
    const latestIssues = grammarPluginKey.getState(editor.state)?.issues ?? [];
    if (!latestIssues.length) return;
    const sorted = [...latestIssues].sort((a, b) => b.from - a.from);
    editor.chain().focus().command(({ tr, dispatch }) => {
      if (dispatch) {
        for (const item of sorted) {
          if (item.from >= 0 && item.to <= tr.doc.content.size && item.to > item.from) {
            tr.insertText(item.suggestion, item.from, item.to);
          }
        }
        tr.setMeta(grammarPluginKey, { type: "clear" });
      }
      return true;
    }).run();
    lastCheckedTextRef.current = extractDocumentTextWithPosMap(editor.state.doc).text;
    setGrammarIssues([]);
    setActiveIssue(null);
    setSummaryOpen(false);
  };

  const currentFontSize = editor.getAttributes("textStyle").fontSize ?? "13px";
  const isEmpty = !editor.getText().trim();

  const smartToggleList = (type: "orderedList" | "bulletList") => {
    if (editor.isActive(type)) {
      if (type === "orderedList") editor.chain().focus().toggleOrderedList().run();
      else editor.chain().focus().toggleBulletList().run();
      return;
    }

    editor.chain().focus().command(({ tr, state, dispatch }) => {
      const { $from } = state.selection;
      const parent = $from.parent;
      if (parent.type.name !== "paragraph") return true;

      let hasHardBreak = false;
      parent.forEach((n) => { if (n.type.name === "hardBreak") hasHardBreak = true; });
      if (!hasHardBreak) return true;

      const newParas: any[] = [];
      let inline: any[] = [];
      parent.forEach((child) => {
        if (child.type.name === "hardBreak") {
          newParas.push(state.schema.nodes.paragraph.create(parent.attrs, inline.length ? inline : []));
          inline = [];
        } else {
          inline.push(child);
        }
      });
      if (inline.length > 0) newParas.push(state.schema.nodes.paragraph.create(parent.attrs, inline));

      const nodeStart = $from.before($from.depth);
      if (dispatch) dispatch(tr.replaceWith(nodeStart, nodeStart + parent.nodeSize, newParas));
      return true;
    })[type === "orderedList" ? "toggleOrderedList" : "toggleBulletList"]().run();
  };

  const autoFormat = async (currentHtml: string, applyFn: (html: string) => void) => {
    if (!currentHtml.trim() || formatting) return;
    setFormatting(true);
    try {
      const res = await fetch("/api/ai/format-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: currentHtml }),
        credentials: "include",
      });
      if (!res.ok) throw new Error("Request failed");
      const data = await res.json();
      if (data.html) applyFn(data.html);
    } catch {
      // silently ignore — user can retry
    } finally {
      setFormatting(false);
    }
  };

  const openExpanded = () => {
    setExpandedHtml(value);
    setExpanded(true);
  };

  const closeExpanded = (save: boolean) => {
    if (save) onChange(expandedHtml);
    setExpanded(false);
  };

  return (
    <>
      <div className={cn("rounded-md border bg-background", disabled && "opacity-60 pointer-events-none", className)}>
        {!disabled && <div className="flex flex-nowrap items-center gap-0.5 overflow-x-auto border-b px-1 py-1 shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Toggle size="sm" pressed={editor.isActive("bold")} onPressedChange={() => editor.chain().focus().toggleBold().run()} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Bold"><Bold className="h-3 w-3" /></Toggle>
          <Toggle size="sm" pressed={editor.isActive("italic")} onPressedChange={() => editor.chain().focus().toggleItalic().run()} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Italic"><Italic className="h-3 w-3" /></Toggle>
          <Toggle size="sm" pressed={editor.isActive("underline")} onPressedChange={() => editor.chain().focus().toggleUnderline().run()} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Underline"><UnderlineIcon className="h-3 w-3" /></Toggle>
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <Toggle size="sm" pressed={editor.isActive("bulletList")} onPressedChange={() => smartToggleList("bulletList")} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Bullet list"><List className="h-3 w-3" /></Toggle>
          <Toggle size="sm" pressed={editor.isActive("orderedList")} onPressedChange={() => smartToggleList("orderedList")} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Numbered list (type '1. ' at line start to auto-convert)"><ListOrdered className="h-3 w-3" /></Toggle>
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <Toggle size="sm" pressed={editor.isActive({ textAlign: "left" }) || !editor.isActive({ textAlign: "center" }) && !editor.isActive({ textAlign: "right" }) && !editor.isActive({ textAlign: "justify" })} onPressedChange={() => editor.chain().focus().setTextAlign("left").run()} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Align left"><AlignLeft className="h-3 w-3" /></Toggle>
          <Toggle size="sm" pressed={editor.isActive({ textAlign: "center" })} onPressedChange={() => editor.chain().focus().setTextAlign("center").run()} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Align center"><AlignCenter className="h-3 w-3" /></Toggle>
          <Toggle size="sm" pressed={editor.isActive({ textAlign: "right" })} onPressedChange={() => editor.chain().focus().setTextAlign("right").run()} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Align right"><AlignRight className="h-3 w-3" /></Toggle>
          <Toggle size="sm" pressed={editor.isActive({ textAlign: "justify" })} onPressedChange={() => editor.chain().focus().setTextAlign("justify").run()} className="h-6 w-6 shrink-0 p-0 data-[state=on]:bg-muted" title="Justify"><AlignJustify className="h-3 w-3" /></Toggle>
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <Select value={currentFontSize} onValueChange={(size) => editor.chain().focus().setFontSize(size).run()}>
            <SelectTrigger className="h-6 w-[4.75rem] shrink-0 border-0 bg-transparent px-1.5 py-0 text-xs hover:bg-muted focus:ring-0"><SelectValue /></SelectTrigger>
            <SelectContent>{FONT_SIZES.map((s) => <SelectItem key={s.value} value={s.value} className="text-xs">{s.label}</SelectItem>)}</SelectContent>
          </Select>
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <button
            type="button"
            disabled={formatting}
            onClick={() => autoFormat(editor.getHTML(), (html) => { editor.commands.setContent(html); onChange(html); })}
            title="AI Auto-Format"
            className="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-xs font-medium text-violet-600 transition-colors hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {formatting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
            <span>Format</span>
          </button>
          <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          <div className="relative shrink-0">
            <button
              type="button"
              data-grammar-trigger
              disabled={checkingGrammar || isEmpty}
              onClick={() => {
                if (grammarIssues.length > 0) {
                  setSummaryOpen((v) => !v);
                } else {
                  void runGrammarCheck(editor, true);
                }
              }}
              title={
                checkingGrammar
                  ? "Checking grammar..."
                  : grammarIssues.length > 0
                    ? `${grammarIssues.length} grammar/spelling suggestion${grammarIssues.length === 1 ? "" : "s"}`
                    : "Check grammar & spelling"
              }
              className={cn(
                "flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                grammarIssues.length > 0
                  ? "bg-blue-50 text-blue-700 hover:bg-blue-100"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {checkingGrammar ? (
                <Loader2 className="h-3 w-3 animate-spin text-blue-600" />
              ) : (
                <SpellCheck2 className="h-3 w-3" />
              )}
              {grammarIssues.length > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white">
                  {grammarIssues.length}
                </span>
              )}
            </button>
            {summaryOpen && grammarIssues.length > 0 && (
              <div
                ref={summaryPopoverRef}
                className="fixed z-[60] mt-1 w-80 rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-[0_14px_34px_rgba(15,23,42,0.16)]"
                style={{ right: "16px" }}
              >
                <div className="mb-2 flex items-center justify-between border-b border-[#EEF2F7] pb-2">
                  <span className="text-xs font-bold text-[#0F172A]">
                    Suggestions ({grammarIssues.length})
                  </span>
                  <button
                    type="button"
                    onClick={applyAllGrammarIssues}
                    className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    Apply all
                  </button>
                </div>
                <div className="max-h-56 space-y-2 overflow-y-auto pr-0.5">
                  {grammarIssues.map((item) => (
                    <div key={item.id} className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-semibold capitalize",
                            item.type === "grammar" && "bg-blue-100 text-blue-800",
                            item.type === "clarity" && "bg-violet-100 text-violet-800",
                            item.type === "spelling" && "bg-red-100 text-red-800",
                          )}
                        >
                          {item.type}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => applyGrammarIssue(item)}
                            className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3 w-3" /> Apply
                          </button>
                          <button
                            type="button"
                            onClick={() => ignoreGrammarIssue(item)}
                            className="inline-flex items-center gap-0.5 rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px] font-medium text-[#475569] hover:bg-[#F1F5F9]"
                          >
                            <X className="h-3 w-3" /> Ignore
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-[11px] text-[#64748B]">{item.reason}</p>
                      <p className="mt-1 text-xs">
                        <span className="line-through text-red-600">{item.original}</span>
                        {" → "}
                        <span className="font-semibold text-emerald-700">{item.suggestion}</span>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          {activeIssue && (() => {
        const cardWidth = 300;
        const left = typeof window !== "undefined"
          ? Math.max(12, Math.min(activeIssue.rect.left, window.innerWidth - cardWidth - 12))
          : activeIssue.rect.left;
        const flipAbove = typeof window !== "undefined" && activeIssue.rect.bottom + 150 > window.innerHeight;
        const top = flipAbove
          ? Math.max(12, activeIssue.rect.top - 138)
          : activeIssue.rect.bottom + 6;
        const { issue } = activeIssue;
        return (
          <div
            ref={floatingCardRef}
            style={{ position: "fixed", zIndex: 60, left, top, width: cardWidth }}
            className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-[0_14px_34px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[11px] font-semibold capitalize",
                  issue.type === "grammar" && "bg-blue-100 text-blue-800",
                  issue.type === "clarity" && "bg-violet-100 text-violet-800",
                  issue.type === "spelling" && "bg-red-100 text-red-800",
                )}
              >
                {issue.type}
              </span>
              <button
                type="button"
                onClick={() => setActiveIssue(null)}
                className="rounded p-0.5 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#475569]">{issue.reason}</p>
            <div className="mt-1.5 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-xs">
              <span className="line-through text-red-600">{issue.original}</span>
              <span className="mx-1.5 text-[#94A3B8]">→</span>
              <span className="font-semibold text-emerald-700">{issue.suggestion}</span>
            </div>
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => ignoreGrammarIssue(issue)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#475569] hover:bg-[#F1F5F9]"
              >
                Ignore
              </button>
              <button
                type="button"
                onClick={() => applyGrammarIssue(issue)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <Check className="h-3 w-3" /> Apply
              </button>
            </div>
          </div>
        );
      })()}

      {expandable && (
            <>
              <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
              <button
                type="button"
                onClick={openExpanded}
                title="Expand editor"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
            </>
          )}
        </div>}

        <div className={cn("relative", tall && "flex-1 min-h-0 overflow-y-auto")}>
          {isEmpty && (
            <div className="absolute top-0 left-0 px-2.5 py-2 text-sm text-muted-foreground/50 pointer-events-none select-none">
              {placeholder}
            </div>
          )}
          <EditorContent editor={editor} />
        </div>
      </div>

      {activeIssue && (() => {
        const cardWidth = 300;
        const left = typeof window !== "undefined"
          ? Math.max(12, Math.min(activeIssue.rect.left, window.innerWidth - cardWidth - 12))
          : activeIssue.rect.left;
        const flipAbove = typeof window !== "undefined" && activeIssue.rect.bottom + 150 > window.innerHeight;
        const top = flipAbove
          ? Math.max(12, activeIssue.rect.top - 138)
          : activeIssue.rect.bottom + 6;
        const { issue } = activeIssue;
        return (
          <div
            ref={floatingCardRef}
            style={{ position: "fixed", zIndex: 60, left, top, width: cardWidth }}
            className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-[0_14px_34px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[11px] font-semibold capitalize",
                  issue.type === "grammar" && "bg-blue-100 text-blue-800",
                  issue.type === "clarity" && "bg-violet-100 text-violet-800",
                  issue.type === "spelling" && "bg-red-100 text-red-800",
                )}
              >
                {issue.type}
              </span>
              <button
                type="button"
                onClick={() => setActiveIssue(null)}
                className="rounded p-0.5 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#475569]">{issue.reason}</p>
            <div className="mt-1.5 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-xs">
              <span className="line-through text-red-600">{issue.original}</span>
              <span className="mx-1.5 text-[#94A3B8]">→</span>
              <span className="font-semibold text-emerald-700">{issue.suggestion}</span>
            </div>
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => ignoreGrammarIssue(issue)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#475569] hover:bg-[#F1F5F9]"
              >
                Ignore
              </button>
              <button
                type="button"
                onClick={() => applyGrammarIssue(issue)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <Check className="h-3 w-3" /> Apply
              </button>
            </div>
          </div>
        );
      })()}

      {expandable && (
        <Dialog open={expanded} onOpenChange={(open) => { if (!open) closeExpanded(true); }}>
          <DialogContent className="max-w-4xl w-[90vw] flex flex-col gap-0 p-0 overflow-hidden" style={{ height: "80vh" }}>
            <DialogHeader className="px-4 pt-4 pb-2 border-b shrink-0">
              <DialogTitle className="text-base">Edit Notes</DialogTitle>
            </DialogHeader>

            <div className="flex-1 overflow-hidden px-4 py-3">
              <RichTextEditor
                value={expandedHtml}
                onChange={setExpandedHtml}
                placeholder={placeholder}
                expandable={false}
                tall
                className="h-full flex flex-col"
              />
            </div>

            <div className="flex justify-end gap-2 px-4 py-3 border-t shrink-0">
              <Button variant="outline" size="sm" onClick={() => closeExpanded(false)}>Cancel</Button>
              <Button size="sm" onClick={() => closeExpanded(true)}>Done</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function RichTextEditor(props: RichTextEditorProps) {
  return <EditorCore {...props} />;
}
