import { ensure, isObject } from "./wire.ts";

// Local editor state only. No local transition issues an act or creates an approval.
export type Note = { instruction: string; requestedModel: string };
export type Thread = { id: string; title: string; messages: Record<string, string> };
export type Desk = {
  selected: string;
  threads: Thread[];
  stage: string;
  revision: number;
  notes: Record<string, Note>;
};
export type Edit =
  | { kind: "new"; id: string }
  | { kind: "thread"; id: string }
  | { kind: "rename"; title: string }
  | { kind: "focus"; stage: string }
  | { kind: "type"; text: string }
  | { kind: "propose"; base: number; stage: string; note: Note }
  | { kind: "discard"; base: number; stage: string };

export function blankDesk(): Desk {
  return {
    selected: "main", threads: [{ id: "main", title: "Workflow review", messages: {} }],
    stage: "chat", revision: 0, notes: {},
  };
}

const id = (s: unknown) => typeof s === "string" && /^[a-z0-9-]{1,48}$/.test(s);
const text = (s: unknown, limit = 2000) => typeof s === "string" && s.length <= limit;
const stageId = (s: string) => /^[A-Za-z0-9][\w:/%.-]{0,255}$/.test(s) &&
  !Object.hasOwn(Object.prototype, s);
function checkNote(v: unknown) {
  ensure(isObject(v) && text(v.instruction) && text(v.requestedModel, 100));
}

export function restoreDesk(raw: unknown): Desk {
  ensure(isObject(raw) && id(raw.selected) && typeof raw.stage === "string" && stageId(raw.stage));
  ensure(typeof raw.revision === "number" && Number.isSafeInteger(raw.revision) && raw.revision >= 0);
  ensure(Array.isArray(raw.threads) && raw.threads.length <= 24 && isObject(raw.notes));
  const ids = new Set();
  for (const thread of raw.threads) {
    ensure(isObject(thread) && id(thread.id) && !ids.has(thread.id));
    ensure(text(thread.title, 64) && isObject(thread.messages));
    ids.add(thread.id);
    for (const [key, value] of Object.entries(thread.messages)) ensure(stageId(key) && text(value));
  }
  ensure(ids.has(raw.selected));
  for (const [key, note] of Object.entries(raw.notes)) {
    ensure(stageId(key) && key !== "chat");
    checkNote(note);
  }
  return raw as Desk;
}

export function editDesk(desk: Desk, edit: Edit): Desk {
  switch (edit.kind) {
    case "new":
      ensure(id(edit.id) && !desk.threads.some(t => t.id === edit.id) && desk.threads.length < 24);
      return { ...desk, selected: edit.id, stage: "chat",
        threads: [...desk.threads, { id: edit.id, title: "Thread " + (desk.threads.length + 1), messages: {} }] };
    case "thread":
      ensure(desk.threads.some(t => t.id === edit.id), "scope");
      return { ...desk, selected: edit.id, stage: "chat" };
    case "rename":
      ensure(text(edit.title, 64) && edit.title.trim());
      return { ...desk, threads: desk.threads.map(t => t.id === desk.selected ?
        { ...t, title: edit.title.trim() } : t) };
    case "focus":
      ensure(stageId(edit.stage), "scope");
      return { ...desk, stage: edit.stage };
    case "type":
      ensure(text(edit.text));
      return { ...desk, threads: desk.threads.map(t => t.id === desk.selected ?
        { ...t, messages: { ...t.messages, [desk.stage]: edit.text } } : t) };
    case "propose":
    case "discard": {
      ensure(edit.base === desk.revision, "stale");
      ensure(stageId(edit.stage) && edit.stage !== "chat", "scope");
      const notes = { ...desk.notes };
      if (edit.kind === "discard") delete notes[edit.stage];
      else {
        checkNote(edit.note);
        notes[edit.stage] = { ...edit.note };
      }
      return { ...desk, revision: desk.revision + 1, notes };
    }
  }
}
