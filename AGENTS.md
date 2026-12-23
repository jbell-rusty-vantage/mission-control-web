# Mission Control web

Use [private BellLabs GitHub Issues](https://github.com/jbell-rusty-vantage/belllabs-design/issues) for internal work. Search by `platform/mission-control-web` or use a known issue number in `jbell-rusty-vantage/belllabs-design`. Keep private issue text out of public repositories.

[Client sprint entry](../../belllabs-design/platform/sprints/units/W01.md) · [Unit index](../../belllabs-design/platform/sprints/UNITS.md). Reuse the same chat inside running workflows. Compose edits one draft in the reply, side panel and full screen. Use the [shared goals](../../belllabs-design/platform/sprints/README.md) to resolve reversible gaps. Reserve real deep missions for F01–02.

Build one operator experience across browser and desktop. See the [workflow and feed review](../../belllabs-design/platform/mission-control/BUILD.md). Label scripted previews explicitly.

- Read installed Next.js guidance in node_modules/next/dist/docs before framework edits.
- MC lifecycle, contracts and provider adaptation stay in ../agentic-mission-control. Deep Agents remains principal.
- Reusable presentation belongs in packages/react; keep it independent of Next.js, API side effects and application-specific schema.
- Never invent successful mission data, auth or operations. Health means web-process health only.
- Do not repurpose agents_dashboard or import its credentials.
- Run pnpm check and inspect served routes after changes.
- Secrets stay server-side and outside source; no credential in NEXT_PUBLIC variables.
