# Create Employee — Conversational Form Intelligence

**Date:** 2026-12-05  
**Scope:** Active-field unlock via `classifyFormUtterance` before guided fill / FormSession apply.

## Root cause

`applyGuidedEmployeeAnswer` (and FormSession bare fill) treated every non-named utterance as the **active field** value. Meta speech (`undo`, `i mean`, `rename`) fell through to `normalizeValueForField(email|name)` → validation loops.

## Fix (general, not keyword hacks)

| Layer | File | Behaviour |
|-------|------|-----------|
| Classifier | `ai-agent-form-intent.ts` (po-app + api-server) | Intent categories; incomplete clarifiers; UPDATE/CORRECT/UNDO before ANSWER |
| Guided employee | `ai-agent-guided-employee.ts` | Classify first; editHistory undo; field-scoped validation; CANCEL/BACK/YIELD signals |
| Agent panel | `agent-panel.tsx` | Handle CANCEL_FORM / NAVIGATE_BACK / YIELD_TO_ORCHESTRATOR (text + voice) |
| Server session | `ai-agent-form-session.ts` + `agent.ts` | Same classifier; clarify short-circuit (no unrelated validation) |

## Automated results

### Intent unit (`ai-agent-form-intent.test.ts`) — **PASS**

### Form session (`ai-agent-form-session.test.ts`) — **PASS**  
Includes clarify / rename-meta / cross-field update while email pending.

### Acceptance matrix (`ai-agent-guided-employee-acceptance.test.ts`) — **16/16 PASS**

| # | Scenario | Result |
|---|----------|--------|
| 1 | Undo while name requested | **PASS** |
| 2 | "I mean…" incomplete clarifier | **PASS** |
| 3 | Change name while email pending | **PASS** |
| 4 | Rename employee ID while email pending | **PASS** |
| 5 | Correct email | **PASS** |
| 6 | Change phone while email pending | **PASS** |
| 7 | Explain a field | **PASS** |
| 8 | Navigate back | **PASS** |
| 9 | Cancel form | **PASS** |
| 10 | Resume after clarify | **PASS** |
| 11 | Save with missing required | **PASS** |
| 12 | Named multi-field style assignment | **PASS** |
| 13 | Change previously supplied field | **PASS** |
| 14 | Bare "rename" interrupt (not email) | **PASS** |
| 15 | Topic change → yield | **PASS** |
| 16 | Screenshot sequence (undo → i mean → rename ID → rename) | **PASS** |

## Real browser / voice

| Check | Result | Notes |
|-------|--------|-------|
| App reachable | **PASS** | `npm run dev` on localhost:5001 |
| Create Employee UI walkthrough | **PARTIAL** | Login wall; no automated authenticated session in this run |
| Live mic / TTS barge-in on form | **OPEN** | Requires signed-in session + mic; prior voice engine unit tests remain separate |

## Commands

```bash
node --import tsx artifacts/po-app/src/lib/__tests__/ai-agent-form-intent.test.ts
node --import tsx artifacts/po-app/src/lib/__tests__/ai-agent-guided-employee-acceptance.test.ts
DATABASE_URL=postgresql://localhost:5432/veda_test node --import tsx artifacts/api-server/src/lib/__tests__/ai-agent-form-session.test.ts
```
