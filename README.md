# Mission Control web

The home page links to a workflow workspace, a run monitor and a public replay of selected events from the reviewed TruDiagnostic capture.

## Local development

Use Node 24+ and the pinned pnpm version. Run `pnpm install --frozen-lockfile`, then `pnpm dev` or `pnpm check` followed by `pnpm start`. The app listens at http://127.0.0.1:3101. The health route reports web-process health only.

## Workflow workspace

Open `/workspace`. By default the service is unavailable. The opt-in loopback lab supplies two fixture projects under one disposable identity. Use it on a private workstation only. Anyone able to connect locally could read this test account. The lab host reads an expiring server-side profile. Never provide real credentials, expose the listener or commit a profile.

Select a project and inspect the checked workflow, warnings, approval hashes and stage settings. Draft edits stay local. Changing a setting makes the displayed approval stale for that draft. The service owns validation, signing and execution. Select an earlier event while work continues, then follow the latest event. Reopen the accepted map and compare the child revision and digest with the report. An absent report, a scope refusal and an interrupted connection require different action.

The independent client in `packages/transport` takes an authenticated `Host` and a `Store`. Supply an opaque attachment ID, a scoped read function and optionally a socket factory. Isolate checkpoints by attachment and run. Persist a page before acknowledging it. The candidate `mc.subscription/1` service is required. The compatibility monitor has its own cursors. Run these checks after installing the locked workspace.

```powershell
node --test packages/transport/test/recovery.test.mjs packages/transport/test/workspace.test.mjs
pnpm check
```

### Windows host requirements

Use a provisioned Windows build environment with WebView2, MSVC C++ build tools, Windows SDK, Rust MSVC, Cargo and the project's chosen Tauri CLI and locked dependencies. Check `rustc -Vv`, `cargo -V`, `cargo tauri --version` and the MSVC developer prompt before attempting a build. There is no native target here yet. Keep service supervision separate. A future native adapter should keep credentials in OS custody and expose only scoped attachment, observation and cancellation to this client. Test restart, wrong attachment, replay and revocation on both hosts before claiming parity.

## Observing a run

Open `/stream` behind an authenticated same-origin gateway and supply a run UUID. This connects to the root Socket.IO namespace using the run feed contract. The gateway must authenticate the upgrade. A plain web server cannot supply that login. A disconnected session clears its visible window. Reconnect for a new snapshot. Never put an access token in a URL.

### Legacy monitor

Expand **Legacy monitor · /missions** for an older backend. The instructions below describe that separate operator session.

Serve the configured backend using `mission_control.bootstrap.realtime:create_asgi_app`. For the local showcase, its port is 8018 and its Socket.IO origin allowlist includes `http://127.0.0.1:3101`. On Windows use `--loop mission_control.bootstrap.api:api_loop_factory`. Set `MISSION_SOCKET_ORIGIN` to the trusted backend origin when starting the web app when the default differs. A deployed monitor requires an HTTPS origin.

Open `/stream` and enter the application, run ID and scoped runtime bearer. The browser uses it for the socket handshake and keeps it in memory during the operator session. Connect before the mission starts to follow provider frames from the beginning. Reconnects resume the journal and execution cursors within the session. The map holds up to 200 events in delivery order. **Follow activity** can follow the entire mission, one execution generation or one observed child. Select a room or use the event slider to inspect an earlier event. **Follow newest** resumes following arrivals. Provider frames carry the execution, workflow unit, generation and child reference when reported. The child listing distinguishes lifecycle-only and partial visibility.

**Read workspace captures** lists the attempt boundaries the runtime has recorded. Choose a capture to inspect its roots, file paths, sizes, digests and body custody. The web server forwards the operator bearer only to the configured Mission Control origin through the scoped `closures` and `points/{point}/closure` GET routes. Summary reads require `workflow_run.read`. The detailed file inventory also requires `workflow_run.read_checkpoint_summary`. Responses use private, non-cacheable headers. A capture reflects the recorded attempt boundary and reports any file or byte limits that applied.

From this repo, run `node scripts/record-run.mjs <api-origin> <application> <run-id> <token-file> <new-jsonl-file>`. Use private paths for the credential and recording. Subscribe before starting the submitted run. Mask or exclude raw event payloads from a public export. A gap or detached subscription needs inspection before describing a recording as complete.

## TruDiagnostic showcase

`/showcases/trudiagnostic` reads `public/research/trudiagnostic/capture.json`, the report and the source-linked assertions. The captured workflow was an AI Engineer Goal Loop in a dedicated Temporal namespace. Firecrawl acquired the sources before launch. Terra synthesized the frozen excerpts and Luna checked the outputs. The full source snapshots, manifest, runtime receipts and file digests are retained separately in the local evidence bundle. Public assets use selected event metadata, source URLs and content hashes. The capture’s run outcome comes from the runtime inspection.

Open `/showcases/trudiagnostic#mission-map` for a credential-free replay. Each room represents the activity associated with a recorded event. Play advances one selected event every 1.5 seconds. The timestamps preserve the actual intervals in UTC.

## Viewing the same computer as the agent

On this Windows workstation, open a second PowerShell in the Mission Control web repository and run the following command. It opens one visible browser for 20 seconds on MDN’s WebXR Device API documentation. Mission Control's actual Deep Agents page tool drives that window, using its reviewed CLI pin, isolated profile and single-host grant. The operator launcher invokes the tool directly. Add `--capture` to save an image from this tab to a new local folder under `.scratch`. [Local operator launcher](scripts/watch-research-page.py) · [MDN WebXR Device API](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API)

```powershell
..\mission-control\.venv\Scripts\python.exe scripts/watch-research-page.py
```

The Deep Agents state backend stores files in graph state. Mission Control’s current browser tool opens a fresh worker-side browser profile per page and returns the final URL, title and a text excerpt. An interactive desktop needs a graphical session that the agent actually uses. [Deep Agents backends](https://docs.langchain.com/oss/python/deepagents/backends) · [Mission Control browser tool](../mission-control/src/mission_control/adapters/deep_agents/browser_tool.py)

For a first browser pilot, pin a persistent browser to one mission execution and scope the observer to the same application, tenant, execution and generation. The provider adapter would supply a short-lived viewing capability. Close it at execution end. For human input, the operator would acquire an explicit handoff, the agent would pause, and handing control back would release that lease. Prove the binding by observing a page change in both views, verifying a second run cannot see it and confirming that access expires. LangChain documents thread-scoped persistent browsers, and Browserbase demonstrates retrieving the viewer for the specific browser session that Stagehand drives. [Deep Agents browser use](https://docs.langchain.com/oss/python/deepagents/browser-use) · [Browserbase research session and viewer](https://docs.browserbase.com/integrations/vercel/quickstart)

For a whole desktop, a graphical sandbox must host the agent’s GUI applications and expose that same display. Daytona documents this arrangement with its sandbox desktop viewer. BellLabs’ Deep Agents adapter currently defines factories for state, Docker and LangSmith. A Daytona factory and viewer binding would be additional integration work. [Daytona sandbox desktop](https://www.daytona.io/docs/en/vnc-access/) · [BellLabs Deep Agents adapter](../mission-control/src/mission_control/adapters/deep_agents/AGENTS.md)

Reusable presentation lives in `packages/react`. The runtime remains responsible for authorization, event contracts and workflow outcomes.
