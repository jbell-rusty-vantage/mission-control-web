# Mission Control React

Reusable presentation owned by Mission Control web. Standalone MC and AI Engineer import this package; currently it contains only an honest disconnected panel. No fake mission model is introduced.

Keep components independent of Next.js, environment variables, auth, HTTP side effects and product-specific database contracts. Future views accept typed state/actions through host adapters. Lifecycle and provider logic stay in the MC runtime.

MC consumes `workspace:*`; AI Engineer consumes the versioned local file package recorded in its lockfile. Refresh that dependency after changes and validate both apps. Before independent remote builds, publish a private version or supply the verified sibling source; do not copy the components. No package publication is part of setup.
