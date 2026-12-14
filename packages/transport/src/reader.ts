import { projection, protocol } from "./generated.ts";
import { append, compareSnapshot, empty, remember, type Projection } from "./projection.ts";
import { type Store } from "./store.ts";
import {
  ensure, isObject, pageOf, sha, StreamError, validateFact, verifyFrame,
  type Ack, type Cut, type Page, type Query, type Selection, type Session,
} from "./wire.ts";

export type Read = (query: Query, signal: AbortSignal) => Promise<unknown>;

async function resumeCache(state: Projection, target: Selection) {
  ensure(state.run_id === target.run_id && state.to === state.rows.length, "scope");
  ensure(state.seen === null || (Number.isSafeInteger(state.seen) && state.seen >= 0 && state.seen <= state.to));
  const ids = new Set<string>();
  for (let offset = 0; offset < state.to; offset += 100) {
    const batch = state.rows.slice(offset, offset + 100);
    await Promise.all(batch.map(async (item, index) => {
      ensure(item.seq === offset + index + 1 && !ids.has(item.id), "conflict");
      ids.add(item.id);
      await validateFact(item, target);
    }));
  }
}

export async function rebuild(
  read: Read, target: Selection, signal: AbortSignal, stored?: Projection,
): Promise<Projection> {
  const ask = { ...target, protocol, projection } as const;
  const current = await read({ ...ask, start: "current" }, signal);
  const narrow = isObject(current) && current.state === "narrow_prefix" &&
    current.protocol === protocol && current.projection === projection;
  const snap = narrow ? undefined : await pageOf(current, target);
  if (snap) ensure(snap.state === "snapshot");
  const through = snap?.cut_cursor ?? (narrow ? current.cut_cursor : undefined);
  ensure(typeof through === "string");
  let state: Projection | undefined;
  if (snap && stored?.scope === snap.scope && stored.to <= snap.to) {
    try {
      await resumeCache(stored, target);
      state = stored;
    } catch {
      // The disposable cache failed validation. Rebuild only from authorized history.
    }
  }
  let mark = state?.cursor ?? snap?.history_cursor;
  while (true) {
    signal.throwIfAborted();
    const query: Query = mark ? { ...ask, start: "resume", cursor: mark, through }
      : { ...ask, start: "history", through };
    const raw = await read(query, signal);
    if (mark === stored?.cursor && state && isObject(raw) && raw.state === "gap") {
      state = undefined;
      mark = undefined;
      continue;
    }
    const page = await pageOf(raw, target);
    ensure(page.cut_cursor === through && page.state === "changes", "scope");
    if (snap) ensure(snap.scope === page.scope && snap.to === page.high_water, "scope");
    state ??= empty(page);
    ensure(page.from === state.to, "gap");
    state = append(state, page);
    if (!page.more) break;
    ensure(mark !== page.cursor, "gap");
    mark = page.cursor;
  }
  ensure(state.cursor === through, "gap");
  if (snap) compareSnapshot(snap, state);
  return state;
}

export class Reader {
  readonly writer = crypto.randomUUID();
  readonly target: Selection;
  readonly slot: string;
  readonly store: Store;
  private state?: Projection;
  private session?: Session;
  private delivery = 0;
  private pending = false;
  private closed = false;

  constructor(slot: string, target: Selection, store: Store) {
    this.slot = slot;
    this.target = structuredClone(target);
    this.store = store;
  }

  get current() { return this.state; }

  async open(read: Read, signal: AbortSignal) {
    signal.throwIfAborted();
    ensure(!this.closed && !this.state && !this.pending, "stale");
    const stored = await this.store.take(this.slot, this.writer);
    try {
      const state = await rebuild(read, this.target, signal, stored?.projection);
      signal.throwIfAborted();
      ensure(!this.closed, "superseded");
      await this.store.commit(this.slot, this.writer, state);
      signal.throwIfAborted();
      ensure(!this.closed, "superseded");
      this.state = state;
      return state;
    } catch (error) {
      if (error instanceof StreamError && !["offline", "busy"].includes(error.code)) {
        await this.revoke();
      }
      throw error;
    }
  }

  query(): Query {
    ensure(this.state && !this.closed, "stale");
    return { ...this.target, protocol, projection, start: "resume", cursor: this.state.cursor };
  }

  bind(raw: unknown) {
    ensure(this.state && !this.closed && !this.pending, "stale");
    ensure(isObject(raw));
    if (raw.state === "busy") throw new StreamError("busy");
    if (raw.state === "unavailable") throw new StreamError("unavailable");
    ensure(raw.state === "subscribed" && raw.protocol === protocol && raw.projection === projection, "unsupported");
    ensure(typeof raw.generation === "string" && raw.generation.length > 0);
    ensure(typeof raw.subscription === "string" && raw.subscription.length > 0);
    this.session = { generation: raw.generation, subscription: raw.subscription };
    this.delivery = 0;
  }

  matches(raw: unknown) {
    return !this.closed && !!this.session && isObject(raw) && raw.protocol === protocol &&
      this.session.generation === raw.generation && this.session.subscription === raw.subscription;
  }

  async accept(raw: unknown): Promise<Ack> {
    const session = this.session;
    ensure(session && this.state && !this.closed && !this.pending, "stale");
    this.pending = true;
    try {
      verifyFrame(raw, session, this.delivery + 1, this.target);
      const page: Page = await pageOf(raw, this.target);
      ensure(!this.closed && this.session === session, "superseded");
      const next = append(this.state, page);
      if (this.state !== next) await this.store.commit(this.slot, this.writer, next);
      ensure(!this.closed && this.session === session, "superseded");
      this.state = next;
      return { ...session, cursor: page.cursor, delivery: ++this.delivery };
    } finally {
      this.pending = false;
    }
  }

  async markSeen(expected: Cut) {
    ensure(this.state && !this.closed && !this.pending, "stale");
    this.pending = true;
    try {
      const next = remember(this.state, expected);
      await this.store.commit(this.slot, this.writer, next);
      ensure(!this.closed, "superseded");
      this.state = next;
    } finally {
      this.pending = false;
    }
  }

  disconnect() {
    this.closed = true;
    this.session = undefined;
    this.state = undefined;
  }

  async revoke() {
    this.disconnect();
    await this.store.clear(this.slot, this.writer);
  }
}

// The host supplies an opaque, server-issued attachment for the authenticated person.
export async function slotFor(attachment: string, selection: Selection) {
  ensure(attachment.length > 0, "scope");
  const { limit, max_bytes, ...view } = selection;
  return sha({ attachment, protocol, projection, view });
}
