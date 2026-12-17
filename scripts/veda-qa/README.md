# Veda QA

Use Node 24 and npm ci at the workspace root. The runner uses the repository's tsx and a separate jsdom 26 test installation. Set VEDA_JSDOM to a directory containing node_modules/jsdom or install it under the OS temporary directory in veda-dom-check. A missing DOM dependency blocks the run.

- `npm run qa:veda` runs synthetic form, UI, export, import, permission and voice regressions. Existing captured CSV labels are replayed when present. The command returns nonzero for a failed or skipped check. An incomplete release verdict is expected for this subset.
- `npm run qa:veda -- --database --services` also checks rollback-only PostgreSQL fixtures, synthetic speech and three live decisions with simulated tools. The gateway uses artifacts/api-server/.env and may incur usage. The database check uses VEDA_QA_DATABASE_URL or the local DATABASE_URL. It creates transaction-local tables from migrations and never seeds business tables.
- `npm run qa:veda:plan` writes a fresh local route inventory without replacing an existing file. Each build fingerprint covers source, lockfile, schema and test code. Reconcile the plan after a build change. Keep the same deployment and test plan for all three runs.
- `npm run certify:veda` adds the browser scenarios and enforces the release verdict. It returns nonzero on FAIL, INCOMPLETE or PENDING. A release needs 100% route coverage, all mandatory evidence groups, all critical scenarios, at least 99% overall workflow success, and three consecutive eligible runs. Run sequentially. GitHub Actions runs the regression subset on pushes and pull requests. It does not deploy or certify a release.

Open reports/veda-qa/index.html locally. Each timestamped directory includes the same dashboard, PDF, Excel, JSON, check logs, synthetic payload and any failure screenshots. History is local, unsigned engineering evidence. Restrict access to artifacts and use synthetic data only.

## Browser plan

Use only a disposable, loopback application built from this checkout. Provide a QA user with the appropriate tenant selected, a clean database with synthetic fixtures, disabled external jobs, an isolated SMTP sink and no real payment or printer integration. The browser uses a fresh profile, restricts network requests to the app origin and intercepts window.print in the test page. Backend integrations must be sandboxed separately. The runner never resets an existing deployment. Restore fixtures before each run.

Configure VEDA_QA_USER, VEDA_QA_PASSWORD and VEDA_QA_DATABASE_URL in the process environment. Use a loopback database ending in _qa and a read-only role for verification. Set VEDA_QA_MAILPIT to a loopback Mailpit HTTP origin. Set VEDA_QA_AUDIO to a test WAV with a wake phrase, distinct requests at least once a minute for over 60 minutes and a final standalone stop after minute 61. Chromium uses a fake audio device. Recognition must be supported by the test browser. The check requires final speech events, no early standby, and idle within one second of stop recognition. This does not qualify physical microphone hardware.

Use plan.veda-qa.local.json or set VEDA_QA_PLAN to another path. Set origin to the isolated server, verify build, and set disposable and mailSandbox true only after isolation. The build value is an operator assertion. For each parameterized path, supply a concrete fixture URL. Provide ready as a visible CSS selector and tasks as a sequence of independent records. Example for an existing synthetic asset with id 7 and a different starting cost:

```json
{
  "path": "/assets/register/7/edit",
  "ready": "#asset-form",
  "tasks": [
    {
      "action": "edit",
      "turns": ["Change purchase cost to 2200", "Save the changes"],
      "controls": ["Save"],
      "db": {"table": "assets", "id": 7, "expected": {"cost": "2200"}}
    }
  ]
}
```

The task runner types the turns into the real assistant. It checks declared control clicks against observed labels and blocks pages with uncovered labels. Identical labels are grouped, so add record-specific outcome assertions for repeated row buttons. CSS selectors and test data belong in the plan. A missing plan or untested page cannot earn a pass.

- create, edit and import require a database expectation. Use conversation for at least three turns and a verified change. The SQL verifier compares all non-target rows in the specified small fixture table. Use one-row imports. For denied writes set denied true and specify an existing protected row. A refusal and unchanged data are required.
- view, search and new-page require new visible text via visible. For new-page use a previously unfamiliar fixture and include its unique unseen token in visible.
- excel requires visible text in the workbook. pdf checks the downloaded file header and trailer. print and bulk-print require documents with one or multiple expected identifiers in the captured print job. email requires an exact subject and a .invalid recipient in Mailpit with an attachment.
- Optional reply is a regular expression for the final response. Checks are critical by default. Use critical false only for nonessential checks. Data writes and email are always critical.
- For a real redirect set boundary true with redirect equal to the expected final path. For an access screen use boundary true with a blockedSelector identifying that screen. A boundary is not a way to skip an unsupported business workflow.

The gate measures configured cases. It cannot infer business intent for every button, validate physical delivery or guarantee that unrelated tables never change.
