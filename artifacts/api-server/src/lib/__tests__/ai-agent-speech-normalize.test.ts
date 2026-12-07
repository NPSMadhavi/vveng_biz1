import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chunkForSpeech,
  detectScriptLanguage,
  hasLetterOrDigit,
  isSpeakableText,
  mapLanguageCode,
  normalizeForSpeech,
  numberToEnglish,
  parseGroupedNumber,
  prepareSpeechChunks,
  unicodeDigitsToAscii,
} from "../ai-agent-speech-normalize.ts";

describe("normalizeForSpeech", () => {
  it("expands SGD and S$ amounts including zero", () => {
    const sgd = normalizeForSpeech("You have SGD 120,045.00 outstanding.");
    assert.match(sgd, /one hundred twenty thousand forty-five Singapore dollars/i);
    assert.doesNotMatch(sgd, /SGD/);
    assert.match(normalizeForSpeech("Balance S$788"), /seven hundred eighty-eight Singapore dollars/i);
    assert.match(normalizeForSpeech("SGD 0"), /zero Singapore dollars/i);
  });

  it("handles Indian lakh grouping 1,86,000.00", () => {
    assert.equal(parseGroupedNumber("1,86,000.00"), 186000);
    const out = normalizeForSpeech("Total 1,86,000.00");
    assert.match(out, /one hundred eighty-six thousand/i);
  });

  it("handles negatives and percentages", () => {
    assert.match(normalizeForSpeech("Change -42"), /minus forty-two/i);
    assert.match(normalizeForSpeech("Growth was 12.5%"), /12\.5 percent/i);
  });

  it("expands ISO and slash dates", () => {
    assert.match(normalizeForSpeech("Due 2024-03-15"), /March.*fifteen.*two thousand twenty-four/i);
    assert.match(normalizeForSpeech("On 15/03/2024"), /March.*fifteen/i);
  });

  it("converts Unicode and circled digits", () => {
    assert.equal(unicodeDigitsToAscii("١٢٣"), "123");
    assert.equal(unicodeDigitsToAscii("①②③"), "123");
    const out = normalizeForSpeech("Total ①②③ items");
    assert.match(out, /123|one hundred twenty-three|Total 123/i);
  });

  it("strips markdown and emoji", () => {
    const out = normalizeForSpeech("**Hello** 😀 world");
    assert.doesNotMatch(out, /\*\*/);
    assert.doesNotMatch(out, /😀/);
    assert.match(out, /Hello\s+world/i);
  });

  it("rejects punctuation-only / symbol-only", () => {
    assert.equal(isSpeakableText("."), false);
    assert.equal(isSpeakableText("..."), false);
    assert.equal(isSpeakableText("…"), false);
    assert.equal(isSpeakableText("😀😀"), false);
    assert.equal(isSpeakableText("Ready"), true);
  });
});

describe("chunkForSpeech", () => {
  it("drops punctuation-only chunks", () => {
    const chunks = chunkForSpeech("Hello. . ... Ready now.");
    assert.ok(chunks.every((c) => hasLetterOrDigit(c)));
    assert.ok(chunks.some((c) => /Hello/i.test(c)));
    assert.equal(chunkForSpeech(".").length, 0);
    assert.equal(chunkForSpeech("...").length, 0);
  });

  it("caps near 300 chars", () => {
    const long = "First sentence here. ".repeat(40) + "Last one.";
    const chunks = chunkForSpeech(long, 300);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= 320));
  });
});

describe("script + language mapping", () => {
  it("maps BCP-47 tags", () => {
    assert.equal(mapLanguageCode("en-US"), "en");
    assert.equal(mapLanguageCode("en-IN"), "en");
    assert.equal(mapLanguageCode("hi-IN"), "hi");
    assert.equal(mapLanguageCode("te-IN"), "te");
    assert.equal(mapLanguageCode("ta-IN"), "ta");
    assert.equal(mapLanguageCode("bn-BD"), "bn");
    assert.equal(mapLanguageCode("zh-CN"), "zh");
  });

  it("detects Indic and Han scripts", () => {
    assert.equal(detectScriptLanguage("नमस्ते दोस्त"), "hi");
    assert.equal(detectScriptLanguage("నమస్కారం"), "te");
    assert.equal(detectScriptLanguage("வணக்கம்"), "ta");
    assert.equal(detectScriptLanguage("হ্যালো"), "bn");
    assert.equal(detectScriptLanguage("你好"), "zh");
    assert.equal(detectScriptLanguage("Hello there"), "en");
  });

  it("prepareSpeechChunks sets hi/te for Indic text", () => {
    const hi = prepareSpeechChunks("नमस्ते", "en");
    assert.equal(hi.chunks[0]?.language, "hi");
    const te = prepareSpeechChunks("నమస్కారం", "en");
    assert.equal(te.chunks[0]?.language, "te");
    const silent = prepareSpeechChunks("...");
    assert.equal(silent.chunks.length, 0);
  });

  it("numberToEnglish covers thousands", () => {
    assert.ok(numberToEnglish(120045).includes("thousand"));
  });
});
