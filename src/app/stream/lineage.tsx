type Child = {
  ref: {
    kind: string; parent_execution_ref: string; generation: number | null;
    native_child_ref: string | null; spawn_correlation: string | null; visibility: string;
  };
  lifecycle: string; frame_count: number;
};

export type LineageNotice = {
  full: boolean; coverage: "partial" | "complete"; truncated: boolean; subordinates: Child[];
};

export type Lineage = { children: Map<string, Child>; partial: boolean };

export function mergeLineage(previous: Lineage | null, notice: LineageNotice): Lineage {
  const children = new Map(notice.full ? [] : previous?.children);
  let partial = notice.coverage === "partial" || notice.truncated || (!notice.full && !!previous?.partial);
  for (const child of notice.subordinates) {
    const ref = child.ref;
    const key = JSON.stringify([ref.kind, ref.parent_execution_ref, ref.generation, ref.native_child_ref ?? ref.spawn_correlation]);
    if (children.has(key) || children.size < 1024) children.set(key, child);
    else partial = true;
  }
  return { children, partial };
}

export function LineageList({ value }: { value: Lineage }) {
  return <details><summary>Child agents and linked missions ({value.children.size})</summary>
    {value.partial && <p>The runtime or display limit covers part of this lineage.</p>}
    {value.children.size === 0 ? <p>No child references in the current listing.</p> :
      <ul>{[...value.children].map(([key, child]) => <li key={key}>
        <strong>{child.ref.native_child_ref ?? child.ref.spawn_correlation ?? child.ref.kind}</strong>
        <br/>{child.ref.kind} · {child.lifecycle} · {child.ref.visibility} · {child.frame_count} observed frames
        <br/>Parent · {child.ref.parent_execution_ref}
      </li>)}</ul>}
  </details>;
}
