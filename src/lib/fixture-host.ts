// Server-side adapter for disposable map fixtures only. Do not provision real
// identities here. Every local client on the loopback origin shares the lab user.
import { createHash, randomUUID } from "node:crypto";
import {
  binding, ensure, isObject, pageOf, projection, protocol, resolveBinding, StreamError, workspaceQuery,
  type Listing, type Overview, type Report, type Seal,
} from "../../packages/transport/src/index.ts";

type Capture = Listing & { workflowId: string; seal: Seal };
type Operation = "run_subscription" | "run_show" | "run_output" | "run_output_body";
export type ReadMember = (operation: Operation, payload: unknown) => Promise<unknown>;

function field(v: unknown, pattern = /^[\w .:@/-]{1,128}$/) {
  ensure(typeof v === "string" && pattern.test(v));
  return v;
}
function count(v: unknown) {
  ensure(typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
  return v;
}
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const hash = /^sha256:[a-f0-9]{64}$/;

export function capture(record: unknown): Capture {
  ensure(isObject(record) && isObject(record.seal));
  const { seal } = record;
  const findings = seal.findings;
  ensure(isObject(findings) && Array.isArray(findings.warnings) && findings.warnings.length <= 32);
  ensure(Array.isArray(seal.stages) && seal.stages.length <= 16);
  return {
    project: field(record.project), attachment: field(record.attachment, uuid),
    title: field(record.title), run: field(record.run, uuid), workflow: field(record.workflow),
    workflowId: field(record.workflowId, uuid),
    seal: {
      plan: field(seal.plan, hash), configuration: field(seal.configuration, hash),
      validation: field(seal.validation), approval: field(seal.approval), decision: field(seal.decision),
      findings: { refusals: count(findings.refusals), open: count(findings.open),
        warnings: findings.warnings.map(v => field(v, /^[A-Z0-9_]{1,96}$/)) },
      stages: seal.stages.map(stage => {
        ensure(isObject(stage));
        return {
          address: field(stage.address), kind: field(stage.kind),
          provider: stage.provider === null ? null : field(stage.provider),
          model: stage.model === null ? null : field(stage.model),
        };
      }),
    },
  };
}

export function service(profile: unknown, signal: AbortSignal): { items: Capture[]; read: ReadMember } {
  ensure(isObject(profile) && profile.mode === "disposable-map-v1" &&
    count(profile.expires) > Date.now() && Number(profile.expires) <= Date.now() + 180_000, "unavailable");
  const origin = field(profile.origin, /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/);
  const token = field(profile.token, /^[A-Za-z0-9._-]{32,8192}$/);
  ensure(Array.isArray(profile.items) && profile.items.length > 0 && profile.items.length <= 2);
  const items = profile.items.map(capture);
  for (const item of items) resolveBinding(items, binding(item));
  return {
    items,
    async read(operation, payload) {
      const response = await fetch(origin + "/v1/reads/" + operation, {
        method: "POST", cache: "no-store", redirect: "error",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json",
          "MC-Request-Id": randomUUID().replaceAll("-", "") },
        signal, body: JSON.stringify(payload),
      });
      if (!response.ok) throw new StreamError(response.status >= 500 ? "offline" : "unavailable");
      const envelope: unknown = await response.json();
      ensure(isObject(envelope) && isObject(envelope.reply));
      return envelope.reply;
    },
  };
}

async function show(item: Capture, read: ReadMember): Promise<Overview> {
  const raw = await read("run_show", { run_id: item.run });
  ensure(isObject(raw) && raw.run_id === item.run && raw.workflow_id === item.workflowId, "scope");
  ensure(typeof raw.accepted === "boolean" || raw.accepted === null);
  return { ...item, status: field(raw.status), position: count(raw.position), accepted: raw.accepted };
}

async function report(item: Capture, read: ReadMember): Promise<Report> {
  const view = await show(item, read);
  ensure(view.accepted && view.status === "ended", "unavailable");
  const query = { run_id: item.run, address: "read", output: "out", revision: 1, attempt: 1 };
  const metadata = await read("run_output", query);
  ensure(isObject(metadata) && metadata.state === "available" && isObject(metadata.revision), "unavailable");
  const r = metadata.revision;
  const submitted = count(r.submission_position);
  const accepted = count(r.acceptance_position);
  const bytes = count(r.size);
  ensure(r.availability === "present" && r.media_type === "text/plain" && r.revision === 1 &&
    accepted > submitted && accepted <= view.position && bytes <= 65536, "stale");
  const revision = field(r.revision_id, uuid);
  const body = await read("run_output_body", { ...query, offset: 0, limit: 65536 });
  ensure(isObject(body) && body.state === "available" && body.availability === "present" &&
    body.revision_ref === revision && body.hash === r.hash && body.offset === 0 &&
    body.returned_bytes === bytes && body.total_bytes === bytes && body.next_offset === null &&
    typeof body.data_base64 === "string", "stale");
  const data = Buffer.from(body.data_base64, "base64");
  const digest = "sha256:" + createHash("sha256").update(data).digest("hex");
  ensure(data.toString("base64") === body.data_base64 && data.length === bytes && digest === r.hash, "digest");
  return { hash: digest, revision, text: new TextDecoder("utf-8", { fatal: true }).decode(data),
    bytes, submitted, accepted };
}

export async function dispatch(request: unknown, items: Capture[], read: ReadMember) {
  ensure(isObject(request), "scope");
  if (request.action === "list") {
    ensure(Object.keys(request).length === 1, "scope");
    const views = await Promise.all(items.map(item => show(item, read)));
    return views.map(item => ({ ...binding(item), title: item.title, workflow: item.workflow }));
  }
  const selected = resolveBinding(items, request.target);
  ensure(Object.keys(request).length === (request.action === "timeline" ? 3 : 2), "scope");
  if (request.action === "inspect") return show(selected, read);
  if (request.action === "report") return report(selected, read);
  ensure(request.action === "timeline", "scope");
  const reply = await read("run_subscription", workspaceQuery(selected, request.query));
  ensure(isObject(reply) && isObject(reply.receipt));
  const page = reply.receipt;
  if (page.state === "gap") return { state: "gap" };
  if (page.state === "narrow_prefix") {
    ensure(page.protocol === protocol && page.projection === projection, "unsupported");
    return { state: page.state, protocol, projection, cut_cursor: field(page.cut_cursor) };
  }
  ensure(!("subscription" in page || "generation" in page || "delivery" in page));
  return pageOf(page, { run_id: selected.run, limit: 100 });
}
