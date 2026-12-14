import {
  binding, StreamError, type Listing, type MapEvidence, type Overview, type Report, type WorkspaceHost,
} from "@belllabs/mission-control-transport";

async function read<T>(body: unknown, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/workspace/fixture", {
    method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (response.status === 404) throw new StreamError("unavailable");
  if (response.status >= 500) throw new StreamError("offline");
  const data = await response.json();
  if (!response.ok) throw new StreamError(data.problem || "unavailable");
  return data;
}

export const browserHost: WorkspaceHost = {
  list: signal => read<Listing[]>({ action: "list" }, signal),
  bind(item) {
    const target = binding(item);
    return {
      attachment: target.attachment,
      read: (query, signal) => read<unknown>({ action: "timeline", target, query }, signal),
      inspect: signal => read<Overview>({ action: "inspect", target }, signal),
      report: signal => read<Report>({ action: "report", target }, signal),
      members: signal => read<MapEvidence>({ action: "members", target }, signal),
    };
  },
};
