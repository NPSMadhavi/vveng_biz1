import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  DEFAULT_ASSISTANT,
  matchAssistantWake,
  phoneticVariantsForName,
  setAssistantIdentity,
  wakeTerms,
} from "../assistant-identity.ts";

describe("configurable wake word & phonetic misrecognitions", () => {
  beforeEach(() => {
    setAssistantIdentity(DEFAULT_ASSISTANT);
  });

  it("matches default AI Agent wake and longer-sentence variants", () => {
    assert.equal(matchAssistantWake("AI Agent").hit, true);
    assert.equal(matchAssistantWake("hey ai agent open invoices").hit, true);
    assert.equal(matchAssistantWake("hey ai agent open invoices").followOn, "open invoices");

    const sentence = matchAssistantWake("please ask the AI agent to check total income");
    assert.equal(sentence.hit, true);
    assert.ok(sentence.followOn?.includes("check total income"));

    const phonetic = matchAssistantWake("eye agent show dashboard");
    assert.equal(phonetic.hit, true);
    assert.equal(phonetic.followOn, "show dashboard");

    const spaced = matchAssistantWake("a i agent search customers");
    assert.equal(spaced.hit, true);
    assert.equal(spaced.followOn, "search customers");
  });

  it("supports configurable assistant names, aliases, and phonetic STT variants", () => {
    const id = setAssistantIdentity({
      agentName: "Maya",
      aliases: ["myer", "mayer"],
    });
    assert.ok(wakeTerms(id).includes("maia"));
    assert.ok(wakeTerms(id).includes("mya"));
    assert.ok(wakeTerms(id).includes("myer"));

    assert.equal(matchAssistantWake("Maia open projects", id).hit, true);
    assert.equal(matchAssistantWake("Mya read the fields", id).followOn, "read the fields");
    assert.equal(matchAssistantWake("could you ask Mayer to open IR8A", id).hit, true);
  });

  it("generates automatic phonetic variants for custom names", () => {
    const variants = phoneticVariantsForName("Veda");
    assert.ok(variants.includes("veeda"));
    assert.ok(variants.includes("vida"));
    assert.ok(variants.includes("weda"));

    const id = setAssistantIdentity({ agentName: "Sophia", aliases: ["sofia"] });
    const sophia = phoneticVariantsForName("Sophia");
    assert.ok(sophia.includes("sofia") || wakeTerms(id).includes("sofia"));
  });

  it("does not trigger on unrelated business chatter without wake term", () => {
    setAssistantIdentity({ agentName: "Praveen", aliases: ["pravin"] });
    assert.equal(matchAssistantWake("open invoice number forty two").hit, false);
    assert.equal(matchAssistantWake("change status to on hold").hit, false);
  });
});
