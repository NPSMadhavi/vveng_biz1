import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type GrammarIssueType = "grammar" | "spelling" | "clarity";

export interface RawGrammarIssue {
  original: string;
  suggestion: string;
  reason: string;
  type: GrammarIssueType;
}

export interface MappedGrammarIssue extends RawGrammarIssue {
  id: string;
  from: number;
  to: number;
}

export interface GrammarPluginState {
  decorations: DecorationSet;
  issues: MappedGrammarIssue[];
}

export type GrammarMetaAction =
  | { type: "set"; issues: MappedGrammarIssue[] }
  | { type: "clear" };

export const grammarPluginKey = new PluginKey<GrammarPluginState>("grammarChecker");

export function makeGrammarDismissKey(original: string, suggestion: string): string {
  return `${original}\0${suggestion}`;
}

export function extractDocumentTextWithPosMap(doc: ProseMirrorNode): {
  text: string;
  posMap: number[];
} {
  let text = "";
  const posMap: number[] = [];
  let needsBlockSep = false;

  doc.descendants((node, pos) => {
    if (node.isText && node.text) {
      if (needsBlockSep && text.length > 0) {
        text += "\n";
        posMap.push(-1);
        needsBlockSep = false;
      }
      for (let i = 0; i < node.text.length; i++) {
        text += node.text[i];
        posMap.push(pos + i);
      }
    } else if (node.isBlock && text.length > 0) {
      needsBlockSep = true;
    } else if (node.type.name === "hardBreak" && text.length > 0) {
      text += "\n";
      posMap.push(-1);
    }
    return true;
  });

  return { text, posMap };
}

export function mapIssuesToRanges(
  issues: RawGrammarIssue[],
  text: string,
  posMap: number[],
  dismissedKeys?: Set<string>,
): MappedGrammarIssue[] {
  const mapped: MappedGrammarIssue[] = [];
  const usedRanges: Array<{ start: number; end: number }> = [];

  for (let idx = 0; idx < issues.length; idx++) {
    const issue = issues[idx];
    if (!issue.original || issue.original === issue.suggestion) continue;
    if (dismissedKeys?.has(makeGrammarDismissKey(issue.original, issue.suggestion))) {
      continue;
    }

    let searchFrom = 0;
    while (searchFrom <= text.length - issue.original.length) {
      const startIdx = text.indexOf(issue.original, searchFrom);
      if (startIdx === -1) break;
      const endIdx = startIdx + issue.original.length;

      const overlaps = usedRanges.some(
        (r) => startIdx < r.end && endIdx > r.start,
      );
      let crossesBoundary = false;
      for (let i = startIdx; i < endIdx; i++) {
        if (posMap[i] === undefined || posMap[i] < 0) {
          crossesBoundary = true;
          break;
        }
      }

      if (!overlaps && !crossesBoundary) {
        const from = posMap[startIdx];
        const to = posMap[endIdx - 1] + 1;
        if (from >= 0 && to > from) {
          usedRanges.push({ start: startIdx, end: endIdx });
          mapped.push({
            ...issue,
            id: `g-${idx}-${from}-${to}`,
            from,
            to,
          });
          break;
        }
      }

      searchFrom = startIdx + 1;
    }
  }

  return mapped;
}

function buildDecorations(doc: ProseMirrorNode, issues: MappedGrammarIssue[]): DecorationSet {
  if (!issues.length) return DecorationSet.empty;
  const maxPos = doc.content.size;
  const decos: Decoration[] = [];
  for (const issue of issues) {
    if (issue.from >= 0 && issue.to <= maxPos && issue.to > issue.from) {
      decos.push(
        Decoration.inline(issue.from, issue.to, {
          class: `grammar-underline grammar-underline-${issue.type}`,
          "data-grammar-id": issue.id,
        }),
      );
    }
  }
  return DecorationSet.create(doc, decos);
}

export interface GrammarExtensionOptions {
  onIssueClick?: (issue: MappedGrammarIssue, rect: DOMRect) => void;
}

export const GrammarExtension = Extension.create<GrammarExtensionOptions>({
  name: "grammarChecker",

  addOptions() {
    return {
      onIssueClick: undefined,
    };
  },

  addProseMirrorPlugins() {
    const extensionOptions = this.options;

    return [
      new Plugin<GrammarPluginState>({
        key: grammarPluginKey,
        state: {
          init: () => ({
            decorations: DecorationSet.empty,
            issues: [],
          }),
          apply(tr, value, _oldState, newState) {
            const meta = tr.getMeta(grammarPluginKey) as GrammarMetaAction | undefined;
            if (meta) {
              if (meta.type === "clear") {
                return { decorations: DecorationSet.empty, issues: [] };
              }
              if (meta.type === "set") {
                return {
                  issues: meta.issues,
                  decorations: buildDecorations(newState.doc, meta.issues),
                };
              }
            }

            if (tr.docChanged && value.issues.length > 0) {
              const remappedIssues = value.issues
                .map((issue) => ({
                  ...issue,
                  from: tr.mapping.map(issue.from, 1),
                  to: tr.mapping.map(issue.to, -1),
                }))
                .filter((issue) => issue.to > issue.from);
              return {
                issues: remappedIssues,
                decorations: value.decorations.map(tr.mapping, tr.doc),
              };
            }

            return value;
          },
        },
        props: {
          decorations(state) {
            return grammarPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
          handleClick(view, _pos, event) {
            const target = event.target as HTMLElement | null;
            const span = target?.closest?.("[data-grammar-id]") as HTMLElement | null;
            if (!span) return false;

            const issueId = span.getAttribute("data-grammar-id");
            if (!issueId) return false;

            const pluginState = grammarPluginKey.getState(view.state);
            const issue = pluginState?.issues.find((i) => i.id === issueId);
            if (!issue) return false;

            extensionOptions.onIssueClick?.(issue, span.getBoundingClientRect());
            return true;
          },
        },
      }),
    ];
  },
});
