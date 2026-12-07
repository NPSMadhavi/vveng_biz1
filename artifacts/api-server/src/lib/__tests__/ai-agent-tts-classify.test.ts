import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyTtsStatus,
  countsTowardTtsBreaker,
  noteTtsFailure,
  noteTtsSuccess,
  parseTtsDetail,
  resetTtsBreakerForTests,
  getTtsBreakerState,
  VedaSpeakError,
} from "../ai-agent-gateway.ts";

describe("parseTtsDetail", () => {
  it("parses list detail (422)", () => {
    const raw = JSON.stringify({
      detail: [{ type: "value_error", loc: ["body", "text"], msg: "text must contain at least one letter or digit" }],
    });
    const p = parseTtsDetail(raw);
    assert.match(p.message, /letter or digit/i);
    assert.equal(p.code, "validation_error");
  });

  it("parses string detail (400)", () => {
    const p = parseTtsDetail(JSON.stringify({ detail: "Input text produced no audio" }));
    assert.match(p.message, /no audio/i);
  });

  it("parses object detail (500)", () => {
    const p = parseTtsDetail(JSON.stringify({
      detail: { code: "synthesis_failed", message: "Piper crashed", requestId: "abc", retryable: true },
    }));
    assert.equal(p.code, "synthesis_failed");
    assert.equal(p.requestId, "abc");
    assert.match(p.message, /Piper crashed/i);
    assert.equal(p.retryable, true);
  });
});

describe("classifyTtsStatus", () => {
  it("maps status codes to reasons", () => {
    assert.equal(classifyTtsStatus(422), "bad_input");
    assert.equal(classifyTtsStatus(400), "bad_input");
    assert.equal(classifyTtsStatus(401), "gateway_auth");
    assert.equal(classifyTtsStatus(403), "gateway_auth");
    assert.equal(classifyTtsStatus(500), "upstream_5xx");
    assert.equal(classifyTtsStatus(502), "upstream_5xx");
  });
});

describe("circuit breaker", () => {
  it("4xx never opens the breaker", () => {
    resetTtsBreakerForTests();
    for (let i = 0; i < 10; i++) {
      const err = new VedaSpeakError("INVALID_TEXT", "bad", {
        reason: "bad_input",
        upstreamStatus: 422,
        retryable: false,
      });
      assert.equal(countsTowardTtsBreaker(err), false);
      noteTtsFailure("bad_input");
    }
    assert.equal(getTtsBreakerState(), "closed");
  });

  it("5 consecutive 5xx within window opens the breaker", () => {
    resetTtsBreakerForTests();
    for (let i = 0; i < 5; i++) {
      noteTtsFailure("upstream_5xx");
    }
    assert.equal(getTtsBreakerState(), "open");
  });

  it("success closes the breaker", () => {
    resetTtsBreakerForTests();
    for (let i = 0; i < 5; i++) noteTtsFailure("timeout");
    assert.equal(getTtsBreakerState(), "open");
    noteTtsSuccess("upstream_200");
    assert.equal(getTtsBreakerState(), "closed");
  });
});
