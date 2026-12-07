# Veda B1 / B3 eval

## Honesty

| Mode | What it tests | Calls live model? |
|------|---------------|-------------------|
| **mock** (default) | Registry resolution only — entity/action/path detection from fixtures. Does **not** call agent service or Qwen. | **No** |
| **live** | Posts each fixture utterance to the real agent chat API (same path as the UI). Pass = tool/answer matches expect. | **Yes** |

## Run

```bash
# Mock registry resolver (offline)
node --experimental-strip-types src/lib/__tests__/ai-agent-b1-eval/run-eval.mjs

# Live against running api-server (needs VEDA_EVAL_COOKIE + agent up)
node --experimental-strip-types src/lib/__tests__/ai-agent-b1-eval/run-eval-live.mjs

# Holdout (your private questions — folder is gitignored)
# Drop .txt files into holdout/ (one utterance per line or one file = one question)
node --experimental-strip-types src/lib/__tests__/ai-agent-b1-eval/run-holdout.mjs
```

Env for live/holdout:

- `VEDA_EVAL_BASE` — default `http://127.0.0.1:3001`
- `VEDA_EVAL_COOKIE` — session cookie from a logged-in browser
- `VEDA_EVAL_COMPANY_ID` — selected company id
