# Mission Control web

Fresh standalone app foundation approved 2026-11-05. MC-owned React parts are consumed by this app and AI Engineer. The existing runtime stays in `../mission-control`; this is not a second orchestration service.

## Local development

Node 24+, pnpm 11.15.1:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open http://127.0.0.1:3101. `pnpm check` typechecks and builds. `pnpm start` serves the production build. `/api/health` reports web-process health and explicitly marks the backend not connected.

Next.js 16.4.5 App Router, React 19.3.1 and TypeScript 5.9.3 are pinned in the package/lockfile. [Framework setup reference](https://nextjs.org/docs/app/getting-started/installation).

## Integration boundary

`packages/react` owns reusable MC UI, without app-specific auth, database or Next.js imports. It currently exports the disconnected panel used by both applications, proving package consumption only. Future mission/workflow/agent configuration components consume typed data and actions supplied through application adapters. Deep Agents remains the primary runtime provider; provider adaptation and lifecycle stay in Mission Control.

Next work: inspect and bind actual MC HTTP contracts, implement verified user sessions/application scope, then add real mission reads/configuration/actions. Do not infer authorization from a browser-provided application ID or duplicate lifecycle state here. MC acceptance/delivery/applied effects and W-gate qualification remain distinct.

No backend API, authentication, database, Temporal worker, paid provider call or remote deployment is configured by this setup. No sample missions or course content were generated. Schema acceptance does not mandate a prototype.
