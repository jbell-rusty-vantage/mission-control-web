# Run reader

This package has no dependency on Next.js, React, a desktop shell or an authentication scheme.
The host authenticates a single person and supplies an opaque attachment ID, a read function
and optionally a fresh, disconnected Socket.IO client with built-in reconnection disabled.
Keep the service origin and attachment selection outside the renderer. A native bridge should
expose only the scoped read, subscription, acknowledgment and cancel operations. It should
never accept a URL, shell command or arbitrary file name from the view.

Call `follow(host, selection, store, signal, onObservation)` once per active attachment.
Abort it when leaving the project. Never show a saved view until a fresh read authorizes it.
An HTTP-only host shows polling. A live connection subscribes from the last committed boundary.
A scope change, gap or denial hides the current view. Reconnects repeat the authorized read,
retrying transport failures with jitter and stopping after a continuous 30 second outage.
The host must time out its own read requests and map authorization failures to
`StreamError("unavailable")`. A broken network is a different failure.

`indexedStore()` writes rows, bounded heads and the cursor in one strict IndexedDB transaction.
The host must isolate attachments by project and authenticated identity, invalidate them on
logout and never treat a browser cache as proof of authority or of an accepted output.
A replacement writer takes the slot. A late commit or clear by its predecessor cannot replace
the new state. New views compare against a fixed history cut. A narrower limit or credit can
change delivery pages without changing the scope. Controls release no credit.

`project()` and `continueView()` produce eight summaries from the current authorized history.
Missing receipts stay unavailable. These summaries do not fetch bodies or issue commands.
A wait reason, checklist contents, missing prices, publication outcome or verification decision
must be opened separately at its owner. History is retained locally for the selected run.
The current reducer rebuilds summaries from that history and has no long-run eviction policy.

## Local checks

From the web repository run `node --test packages/transport/test/recovery.test.mjs`.
With the Mission Control environment active in its checkout, run
`python tools/record/subscription_contract.py --typescript ../mission-control-web/packages/transport/src/generated.ts --check`.

The installed witnesses in `test/installed.mjs` and `test/grant.mjs` take ephemeral configuration
through stdin from an isolated loopback lab. They exercise SQLite restart before acknowledgment,
HTTP and Socket.IO replay, revocation and cache clearing. They require a development database
with the subscription contract. A released service without it must remain explicitly unsupported.
No browser, desktop, provider or release qualification follows from these tests.
