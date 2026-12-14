import type { Cut } from "./wire.ts";
import { StreamError } from "./wire.ts";
import { project, type Projection, type View } from "./projection.ts";

export type Saved = { projection: Projection; views: View[]; writer: string };
export interface Store {
  take(slot: string, writer: string): Promise<Saved | undefined>;
  commit(slot: string, writer: string, next: Projection): Promise<void>;
  clear(slot: string, writer: string): Promise<void>;
}

export function checkpoint(state: Cut): Cut {
  const { run_id, cursor, scope, to } = state;
  return { run_id, cursor, scope, to };
}

export function indexedStore(database = "mc-run-projections-1"): Store {
  let opening: Promise<IDBDatabase> | undefined;
  function open() {
    return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("projection");
      let failed = false;
      request.onerror = () => { failed = true; opening = undefined; reject(new StreamError("offline")); };
      request.onblocked = () => { failed = true; opening = undefined; reject(new StreamError("busy")); };
      request.onsuccess = () => {
        const db = request.result;
        if (failed) { db.close(); return; }
        db.onversionchange = () => { db.close(); opening = undefined; };
        resolve(db);
      };
    });
  }
  type Row = { writer: string; data?: Saved };
  async function change(slot: string, apply: (stored?: Row) => Row) {
    const db = await open();
    return new Promise<Saved | undefined>((resolve, reject) => {
      const transaction = db.transaction("projection", "readwrite", { durability: "strict" });
      const object = transaction.objectStore("projection");
      const request = object.get(slot);
      let result: Row;
      let failure: unknown;
      transaction.oncomplete = () => resolve(result.data);
      transaction.onabort = () => reject(failure ?? new StreamError("offline"));
      request.onsuccess = () => {
        try {
          result = apply(request.result);
          object.put(result, slot);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
    });
  }
  return {
    take: (slot, writer) => change(slot, old => ({ writer, data: old?.data })),
    async commit(slot, writer, next) {
      const views = project(next);
      await change(slot, old => {
        if (old?.writer !== writer) throw new StreamError("superseded");
        return { writer, data: { writer, projection: next, views } };
      });
    },
    async clear(slot, writer) {
      await change(slot, old => old?.writer === writer ? { writer } : old ?? { writer });
    },
  };
}
