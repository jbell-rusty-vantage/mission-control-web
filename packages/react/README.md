# Mission Control React

Reusable presentation owned by Mission Control web. The package exports a connection panel, a filterable mission timeline and an event-driven mission map. The map accepts events in display order. Its recorded mode starts at the first event and supports manual or timed replay. Its stream mode follows the latest event until the operator selects an earlier one.

Keep components independent of Next.js, environment variables, auth, HTTP side effects and product-specific database contracts. Future views accept typed state/actions through host adapters. Lifecycle and provider logic stay in the MC runtime.

MC consumes `workspace:*`; AI Engineer consumes the versioned local file package recorded in its lockfile. Refresh that dependency after changes and validate both apps. Before independent remote builds, publish a private version or supply the verified sibling source; do not copy the components. No package publication is part of setup.
