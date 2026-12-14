import { projection, protocol } from "./generated.ts";
import type { Read } from "./reader.ts";
import { ensure, isObject, type Query } from "./wire.ts";

// The host resolves a selection from its own allowlist on *every* call.
// These identifiers are not credentials. Neither a URL nor an operation name
// is part of the renderer-facing attachment.
export type Binding = { project: string; attachment: string; run: string };
export type Listing = Binding & { title: string; workflow: string };
export type Stage = { address: string; kind: string; provider: string | null; model: string | null };
export type Seal = {
  plan: string; configuration: string; validation: string;
  findings: { refusals: number; open: number; warnings: string[] };
  approval: string; decision: string; stages: Stage[];
};
export type Overview = Listing & {
  seal: Seal; workflowId: string; status: string; accepted: boolean | null; position: number;
};
export type Report = {
  hash: string; text: string; revision: string; bytes: number; submitted: number; accepted: number;
};
export type MapEvidence = {
  source: Omit<Report, "text">;
  members: (Report & { key: string; address: string })[];
};
export type WorkspaceHost = {
  list(signal: AbortSignal): Promise<Listing[]>;
  bind(target: Binding): {
    attachment: string;
    read: Read;
    inspect(signal: AbortSignal): Promise<Overview>;
    report(signal: AbortSignal): Promise<Report>;
    members(signal: AbortSignal): Promise<MapEvidence>;
  };
};

export function binding(target: Binding): Binding {
  return { project: target.project, attachment: target.attachment, run: target.run };
}

export function resolveBinding<T extends Binding>(available: T[], target: unknown): T {
  ensure(isObject(target) && Object.keys(target).length === 3, "scope");
  const matches = available.filter(row => row.project === target.project);
  const [item] = matches;
  ensure(matches.length === 1 && item.attachment === target.attachment && item.run === target.run &&
    available.filter(row => row.attachment === item.attachment || row.run === item.run).length === 1, "scope");
  return item;
}

// The workspace uses one bounded projection. Refuse widening or selector changes,
// including cursors sent as part of a "current" request.
export function workspaceQuery(target: Binding, value: unknown): Query {
  ensure(isObject(value) && value.run_id === target.run &&
    value.projection === projection && value.protocol === protocol && value.limit === 100, "scope");
  const fields = ["run_id", "projection", "protocol", "limit", "start"];
  const cursor = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 4096;
  if (value.start === "resume") {
    ensure(cursor(value.cursor), "scope");
    fields.push("cursor");
  }
  if (value.start === "resume" || value.start === "history") {
    ensure(cursor(value.through), "scope");
    fields.push("through");
  } else ensure(value.start === "current", "scope");
  ensure(Object.keys(value).every(k => fields.includes(k)), "scope");
  return value as Query;
}

export function draftKey(item: Overview) {
  return JSON.stringify(["mc.workspace.1", binding(item), item.seal.plan, item.seal.configuration]);
}
