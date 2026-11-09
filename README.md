# Mission Control web

The home page links to the TruDiagnostic research showcase and an authenticated, read-only run monitor. The showcase serves a reviewed export from disk. The monitor connects directly to Mission Control’s Socket.IO `/missions` namespace. A visitor to the showcase does not need a runtime credential.

## Local development

Use Node 24+ and the pinned pnpm version. Run `pnpm install --frozen-lockfile`, then `pnpm dev` or `pnpm check` followed by `pnpm start`. The app listens at http://127.0.0.1:3101. The health route reports web-process health only.

## Observing a run

Serve the configured backend using `mission_control.bootstrap.realtime:create_asgi_app`. For the local showcase, its port is 8018 and its Socket.IO origin allowlist includes `http://127.0.0.1:3101`. On Windows use `--loop mission_control.bootstrap.api:api_loop_factory`. Set `MISSION_SOCKET_ORIGIN` to the trusted backend origin when starting the web app when the default differs. A deployed monitor requires an HTTPS origin.

Open `/stream` and enter the application, run ID and your scoped runtime bearer. The browser sends it to the configured backend through the namespace authentication handshake. It is held in memory while connected. Reconnects resume the journal and execution cursors during that connection. The monitor displays up to 200 recent entries. Use the file recorder for a full capture.

From this repo, run `node scripts/record-run.mjs <api-origin> <application> <run-id> <token-file> <new-jsonl-file>`. Use private paths for the credential and recording. Subscribe before starting the submitted run. Mask or exclude raw event payloads from a public export. A gap or detached subscription needs inspection before describing a recording as complete.

## TruDiagnostic showcase

`/showcases/trudiagnostic` reads `public/research/trudiagnostic/capture.json`, the report and the source-linked assertions. The captured workflow was an AI Engineer Goal Loop in a dedicated Temporal namespace. Firecrawl acquired the sources before launch. Terra synthesized the frozen excerpts and Luna checked the outputs. The full source snapshots, manifest, runtime receipts and file digests are retained separately in the local evidence bundle. Public assets use selected event metadata, source URLs and content hashes. The capture’s run outcome comes from the runtime inspection.

Reusable presentation lives in `packages/react`. The runtime remains responsible for authorization, event contracts and workflow outcomes.
