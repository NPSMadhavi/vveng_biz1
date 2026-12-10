import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chunkForSpeech,
  decimalStringToEnglish,
  detectScriptLanguage,
  hasLetterOrDigit,
  isSpeakableText,
  mapLanguageCode,
  normalizeForSpeech,
  numberToEnglish,
  ordinalToEnglish,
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

describe("comprehensive 55+ TTS number, decimal, ordinal, currency, and date cases", () => {
  const cases: Array<[string, RegExp]> = [
    ["3056", /^three thousand fifty-six$/],
    ["1,05,000", /^one hundred five thousand$/],
    ["2850.00", /^two thousand eight hundred fifty$/],
    ["487,841.50", /^four hundred eighty-seven thousand eight hundred forty-one point five zero$/],
    ["0", /^zero$/],
    ["1", /^one$/],
    ["13", /^thirteen$/],
    ["20", /^twenty$/],
    ["42", /^forty-two$/],
    ["99", /^ninety-nine$/],
    ["100", /^one hundred$/],
    ["105", /^one hundred five$/],
    ["999", /^nine hundred ninety-nine$/],
    ["1000", /^one thousand$/],
    ["1234", /^one thousand two hundred thirty-four$/],
    ["10000", /^ten thousand$/],
    ["1000000", /^one million$/],
    ["2,500,000", /^two million five hundred thousand$/],
    ["12.05", /^twelve point zero five$/],
    ["0.75", /^zero point seven five$/],
    ["-125", /^minus one hundred twenty-five$/],
    ["-3,450.25", /^minus three thousand four hundred fifty point two five$/],
    ["1st", /^first$/],
    ["2nd", /^second$/],
    ["3rd", /^third$/],
    ["4th", /^fourth$/],
    ["5th", /^fifth$/],
    ["8th", /^eighth$/],
    ["9th", /^ninth$/],
    ["12th", /^twelfth$/],
    ["13th", /^thirteenth$/],
    ["20th", /^twentieth$/],
    ["21st", /^twenty-first$/],
    ["32nd", /^thirty-second$/],
    ["43rd", /^forty-third$/],
    ["100th", /^one hundredth$/],
    ["SGD 1", /^one Singapore dollar$/],
    ["SGD 3056", /^three thousand fifty-six Singapore dollars$/],
    ["SGD 487,841.50", /^four hundred eighty-seven thousand eight hundred forty-one Singapore dollars and fifty cents$/],
    ["S$2850.00", /^two thousand eight hundred fifty Singapore dollars$/],
    ["USD 1,250.75", /^one thousand two hundred fifty dollars and seventy-five cents$/],
    ["$99.01", /^ninety-nine dollars and one cent$/],
    ["EUR 500", /^five hundred euros$/],
    ["£19.99", /^nineteen pounds and ninety-nine cents$/],
    ["INR 1,05,000", /^one hundred five thousand rupees$/],
    ["₹2850.50", /^two thousand eight hundred fifty rupees and fifty paise$/],
    ["2026-12-09", /December nine, two thousand twenty-six/],
    ["01-01-2025", /January one, two thousand twenty-five/],
    ["15/08/2024", /August fifteen, two thousand twenty-four/],
    ["Employee code 37 changed to 43", /three.*thirty-seven.*forty-three|thirty-seven.*forty-three/],
    ["Asset tag FA-0011 untouched", /FA-0011/],
    ["Invoice INV-0042 untouched", /INV-0042/],
    ["Purchase order PO26 untouched", /PO26/],
    ["Discount 15%", /15 percent/],
    ["The 3rd item costs SGD 12.50", /third item costs twelve Singapore dollars and fifty cents/],
    ["Asset #11 updated", /Asset number eleven updated/],
    ["Project code 3056", /Project code three zero five six/],
    ["Ref #3056", /Ref three zero five six/],
    ["Item #3056", /Item number three zero five six/],
    ["Call 91234567", /Call nine one two three four five six seven/],
  ];

  it(`verifies all ${cases.length} cases`, () => {
    assert.ok(cases.length >= 50);
    for (const [input, expected] of cases) {
      const actual = normalizeForSpeech(input);
      assert.match(actual, expected, `Input "${input}" normalized to "${actual}"`);
    }
    assert.equal(decimalStringToEnglish("2850.00"), "two thousand eight hundred fifty");
    assert.equal(ordinalToEnglish(21), "twenty-first");
  });
});
