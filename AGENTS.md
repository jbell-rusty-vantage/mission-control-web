# Mission Control web

Read ../../AGENTS.md and ../AGENTS.md. Fresh project authorized 2026-11-05; current scope is app setup, not a course prototype or runtime qualification.

- Read installed Next.js guidance in node_modules/next/dist/docs before framework edits.
- MC lifecycle, contracts and provider adaptation stay in ../mission-control. Deep Agents remains principal.
- Reusable presentation belongs in packages/react; keep it independent of Next.js, API side effects and application-specific schema.
- Never invent successful mission data, auth or operations. Health means web-process health only.
- Do not repurpose agents_dashboard or import its credentials.
- Run pnpm check and inspect served routes after changes.
- Secrets stay server-side and outside source; no credential in NEXT_PUBLIC variables.
