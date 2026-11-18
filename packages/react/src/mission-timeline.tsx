"use client";

import { useState } from "react";
import { eventLabel, eventTime, type TimelineEntry } from "./mission-events";

export function MissionTimeline({ events }: { events: TimelineEntry[] }) {
  const [filter, setFilter] = useState("all");
  const items = events.filter(e => filter === "all" || e.role === filter);
  return <div className="mission-timeline"><label>Show events <select value={filter} onChange={e => setFilter(e.target.value)}>
    <option value="all">All stages</option><option value="executor">Researcher</option>
    <option value="verifier">Verifier</option></select></label>
    <ol>{items.map(e => <li key={e.id}><time dateTime={e.at}>{eventTime(e.at)}</time>
      <span>{eventLabel(e.kind)}</span><small>{e.role ?? "Mission Control"}</small></li>)}</ol></div>;
}
