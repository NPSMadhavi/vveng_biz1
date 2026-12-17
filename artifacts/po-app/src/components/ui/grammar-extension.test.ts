import test from "node:test";
import assert from "node:assert/strict";
import { Schema } from "@tiptap/pm/model";
import {
  extractDocumentTextWithPosMap,
  makeGrammarDismissKey,
  mapIssuesToRanges,
  type RawGrammarIssue,
} from "./grammar-extension";

const testSchema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    hardBreak: { inline: true, group: "inline", selectable: false },
    text: { group: "inline" },
  },
  marks: {
    bold: {},
  },
});

test("extracts text with exact ProseMirror position map across formatted spans and blocks", () => {
  const doc = testSchema.node("doc", null, [
    testSchema.node("paragraph", null, [
      testSchema.text("Hello "),
      testSchema.text("world", [testSchema.marks.bold.create()]),
    ]),
    testSchema.node("paragraph", null, [testSchema.text("Next line")]),
  ]);

  const { text, posMap } = extractDocumentTextWithPosMap(doc);
  assert.equal(text, "Hello world\nNext line");
  assert.equal(posMap.length, text.length);
  assert.equal(posMap[11], -1);
  assert.equal(posMap[0], 1);
  const nextIdx = text.indexOf("Next");
  assert.ok(posMap[nextIdx] > 12);
});

test("maps issues to non-overlapping ranges and skips dismissed or cross-boundary spans", () => {
  const doc = testSchema.node("doc", null, [
    testSchema.node("paragraph", null, [testSchema.text("This is is fine.")]),
    testSchema.node("paragraph", null, [testSchema.text("Another line.")]),
  ]);
  const { text, posMap } = extractDocumentTextWithPosMap(doc);

  const issues: RawGrammarIssue[] = [
    { original: "is is", suggestion: "is", reason: "Duplicate word", type: "grammar" },
    { original: "fine.\nAnother", suggestion: "fine. Another", reason: "Cross block", type: "clarity" },
    { original: "line", suggestion: "lines", reason: "Dismissed", type: "grammar" },
  ];
  const dismissed = new Set<string>([makeGrammarDismissKey("line", "lines")]);

  const mapped = mapIssuesToRanges(issues, text, posMap, dismissed);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].original, "is is");
  assert.equal(doc.textBetween(mapped[0].from, mapped[0].to), "is is");
});

test("maps duplicate occurrences of the same phrase to separate non-overlapping ranges", () => {
  const doc = testSchema.node("doc", null, [
    testSchema.node("paragraph", null, [testSchema.text("It include A and also include B.")]),
  ]);
  const { text, posMap } = extractDocumentTextWithPosMap(doc);

  const issues: RawGrammarIssue[] = [
    { original: "include", suggestion: "includes", reason: "Subject-verb agreement", type: "grammar" },
    { original: "include", suggestion: "includes", reason: "Subject-verb agreement", type: "grammar" },
  ];

  const mapped = mapIssuesToRanges(issues, text, posMap);
  assert.equal(mapped.length, 2);
  assert.notEqual(mapped[0].from, mapped[1].from);
  assert.equal(doc.textBetween(mapped[0].from, mapped[0].to), "include");
  assert.equal(doc.textBetween(mapped[1].from, mapped[1].to), "include");
});
