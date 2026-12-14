import {
  entryKinds, entryTypes, heads, journalKinds, maxBytes, projection, protocol,
  type Head, type Kind, type RunFact,
} from "./generated.ts";

export type Selection = {
  run_id: string;
  path?: string[];
  kinds?: Kind[];
  heads?: Head[];
  depth?: number;
  limit?: number;
  detail?: "activity" | "status";
  max_bytes?: number;
};

export type Query = Selection & {
  protocol: typeof protocol;
  projection: typeof projection;
} & (
  | { start: "current" }
  | { start: "history"; through?: string }
  | { start: "resume"; cursor: string; through?: string }
);

export type Cut = { run_id: string; scope: string; cursor: string; to: number };
export type Page = Cut & {
  protocol: typeof protocol;
  projection: typeof projection;
  state: "snapshot" | "changes";
  heads: Head[];
  detail: "activity" | "status";
  from: number;
  high_water: number;
  more: boolean;
  cut_cursor: string;
  history_cursor: string;
  items: RunFact[];
};

export type Session = { subscription: string; generation: string };
export type Ack = Session & { delivery: number; cursor: string };
export type Frame = Page & Ack;
export type Problem =
  | "unavailable" | "unsupported" | "scope" | "schema" | "gap" | "stale" | "behind"
  | "conflict" | "digest" | "offline" | "superseded" | "narrow_prefix" | "busy";

export class StreamError extends Error {
  readonly code: Problem;
  constructor(code: Problem) {
    super(code);
    this.code = code;
  }
}

export function ensure(value: unknown, code: Problem = "schema"): asserts value {
  if (!value) throw new StreamError(code);
}

export function isObject(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

const known = new Set<string>([...entryKinds, ...journalKinds]);
const allowedTypes = new Set<string>(entryTypes);
const commands = new Set(["pause", "resume", "stop", "tell", "interrupt", "relay", "add_context", "raise_budget"]);
const abandoned = new Set(["worker_lost", "interrupted", "session_failed", "stopped", "superseded"]);
const common = ["address", "attempt", "generation"];
const entryFields = new Set([...common, "entry", "type", "session", "state", "reopened",
  "abandoned", "filled_in", "usage", "output"]);
const journalFields = new Set([...common, "exchange", "revision", "parent", "command"]);
const token = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);
const number = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
const decimal = (value: unknown) => typeof value === "string" && /^\d{1,24}(?:\.\d{1,6})?$/.test(value);

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (!isObject(value)) return JSON.stringify(value);
  return "{" + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}

export async function sha(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(value));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

function encodeSegment(part: string): string {
  ensure(part.length > 0 && !/[\u0000-\u001f\u007f]/.test(part));
  if (!part.startsWith("item:")) {
    ensure(!part.includes("/") && !part.includes("%"));
    return part;
  }
  ensure(part.length > 5);
  return "item:" + Array.from(new TextEncoder().encode(part.slice(5)), n => {
    const ch = String.fromCharCode(n);
    return /[a-zA-Z0-9_-]/.test(ch) ? ch : "%" + n.toString(16).toUpperCase().padStart(2, "0");
  }).join("");
}

function validatePayload(fact: RunFact, target: Selection) {
  const p = fact.payload;
  ensure(isObject(p) && number(p.attempt));
  const path = (target.path ?? []).map(encodeSegment).join("/");
  ensure(typeof p.address === "string" && p.address.length <= 1200);
  ensure(!p.address || /^[A-Za-z0-9_%:./-]+$/.test(p.address));
  ensure(!path || p.address === path || p.address.startsWith(path + "/"), "scope");
  const depth = p.address ? p.address.split("/").length : 0;
  ensure(depth - (target.path?.length ?? 0) <= (target.depth ?? 1200), "scope");
  if ("generation" in p) ensure(number(p.generation));
  if (fact.kind === "entry.closed" || fact.kind === "entry.opened") {
    ensure(target.detail !== "status" && "entry" in p && Object.keys(p).every(k => entryFields.has(k)));
    ensure(token(p.entry) && allowedTypes.has(p.type) && number(p.session) && p.session > 0 && p.attempt > 0);
    ensure(number(p.reopened) && number(p.generation) && p.generation === p.session);
    ensure(fact.kind === "entry.opened" ? p.state === "open" : ["closed", "abandoned"].includes(p.state));
    if ("filled_in" in p) ensure(typeof p.filled_in === "boolean" && p.state === "open");
    if (p.state === "abandoned") ensure(p.abandoned && abandoned.has(p.abandoned));
    else ensure(!("abandoned" in p));
    if ("usage" in p) {
      const usage = p.usage;
      ensure(p.state === "closed" && isObject(usage) && Object.keys(usage).length === 2);
      ensure(decimal(usage.quantity) && decimal(usage.usd));
    }
    if ("output" in p) {
      const output = p.output;
      ensure(p.type === "output_submitted" && p.state === "closed");
      ensure(isObject(output) && Object.keys(output).length === 3 && token(output.name));
      ensure(output.id === p.entry && number(output.revision) && output.revision > 0);
    }
  } else {
    ensure(!("entry" in p) && Object.keys(p).every(k => journalFields.has(k)));
    if ("exchange" in p) ensure(number(p.exchange));
    if ("command" in p) {
      ensure(["command.accepted", "command.applied", "command.refused"].includes(fact.kind));
      ensure(p.command && commands.has(p.command));
    }
    for (const key of ["parent", "revision"] as const) {
      if (key in p) ensure(fact.kind === "output.edited" && token(p[key]));
    }
  }
}

export async function validateFact(fact: RunFact, target: Selection) {
  ensure(isObject(fact) && Object.keys(fact).length === 6);
  const { id, kind, at, payload } = fact;
  ensure(known.has(kind), "unsupported");
  ensure(!target.kinds?.length || target.kinds.includes(kind), "scope");
  ensure(token(id) && /^[a-f0-9]{64}$/.test(id) && number(fact.seq) && fact.seq > 0);
  ensure(typeof at === "string" && at.length <= 40 && Number.isFinite(Date.parse(at)));
  validatePayload(fact, target);
  ensure(fact.digest === await sha({ id, kind, at, payload }), "digest");
}

export async function pageOf(raw: unknown, target: Selection): Promise<Page> {
  ensure(isObject(raw));
  if (raw.state === "unavailable") throw new StreamError("unavailable");
  if (raw.state === "unsupported") throw new StreamError("unsupported");
  if (raw.state === "gap") throw new StreamError("gap");
  ensure(raw.protocol === protocol && raw.projection === projection, "unsupported");
  if (raw.state === "narrow_prefix") throw new StreamError("narrow_prefix");
  ensure(raw.state === "snapshot" || raw.state === "changes");
  const allowed = new Set(["protocol", "projection", "state", "scope", "run_id", "cursor", "history_cursor",
    "cut_cursor", "from", "to", "high_water", "more", "heads", "items", "detail",
    "subscription", "generation", "delivery"]);
  ensure(Object.keys(raw).every(key => allowed.has(key)));
  ensure(raw.run_id === target.run_id && token(raw.scope), "scope");
  ensure(token(raw.cursor) && token(raw.history_cursor) && token(raw.cut_cursor));
  ensure(number(raw.from) && number(raw.to) && number(raw.high_water));
  ensure(raw.from <= raw.to && raw.to <= raw.high_water && raw.more === (raw.to < raw.high_water));
  ensure(Array.isArray(raw.items) && raw.items.length <= (target.limit ?? 100) && raw.items.length <= 100);
  ensure(Array.isArray(raw.heads) && canonical(raw.heads) === canonical([...(target.heads?.length ? target.heads : heads)].sort()), "scope");
  ensure(raw.detail === (target.detail ?? "activity"), "scope");
  const page = raw as Page;
  if (page.state === "changes") {
    ensure(page.to === page.from + page.items.length && (!page.more || page.items.length > 0), "gap");
    ensure(page.more || page.cursor === page.cut_cursor, "gap");
  } else {
    ensure(!page.more && page.from === 0 && page.cursor === page.cut_cursor);
    ensure(page.items.every(row => row?.kind === "stage.admitted" || row?.kind === "entry.opened"));
  }
  await Promise.all(page.items.map(async (fact, index) => {
    await validateFact(fact, target);
    ensure(fact.seq <= page.to, "gap");
    if (page.state === "changes") ensure(fact.seq === page.from + index + 1, "gap");
    else if (index) ensure(fact.seq > page.items[index - 1].seq, "gap");
  }));
  return page;
}

export function verifyFrame(raw: unknown, session: Session, delivery: number, target: Selection) {
  ensure(isObject(raw) && raw.subscription === session.subscription && raw.generation === session.generation, "stale");
  ensure(raw.delivery === delivery && number(raw.delivery) && raw.delivery > 0, "stale");
  ensure(new TextEncoder().encode(JSON.stringify([raw.state, raw])).byteLength <= (target.max_bytes ?? maxBytes), "behind");
}
