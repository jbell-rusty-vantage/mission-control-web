"use client";

import { useEffect, useState } from "react";
import { eventLabel, eventTime, type TimelineEntry } from "./mission-events";

export type MissionMapEvent = TimelineEntry & {
  stream?: "mission_events" | "provider_frames";
  execution?: string;
  generation?: number;
  unit?: string;
  lane?: string;
  child?: string;
};

const rooms = ["Workflow", "Agents", "Tools", "Outputs", "Human review"] as const;
type Room = typeof rooms[number];

function roomOf(event: MissionMapEvent): Room {
  if (event.kind.startsWith("human_task.") || event.kind.startsWith("approval_")) return "Human review";
  if (event.kind.startsWith("output.")) return "Outputs";
  if (event.kind.startsWith("tool_call_")) return "Tools";
  if (event.role || event.stream === "provider_frames") return "Agents";
  return "Workflow";
}

type MapProps = { events: MissionMapEvent[]; mode: "recorded" | "stream" };

export function MissionMap({ events, mode }: MapProps) {
  const [focus, setFocus] = useState<{ id: string; label: string } | null>(null);
  const groups = new Map<string, { label: string; events: MissionMapEvent[] }>();
  function group(id: string, label: string, event: MissionMapEvent) {
    const existing = groups.get(id);
    if (existing) existing.events.push(event);
    else groups.set(id, { label, events: [event] });
  }
  for (const event of events) {
    if (event.execution) {
      const execution = JSON.stringify([event.execution, event.generation]);
      const label = [event.unit, event.execution, event.generation != null && "generation " + event.generation].filter(Boolean).join(" · ");
      group(execution, label, event);
      if (event.child) group(JSON.stringify([execution, event.child]), "Child · " + event.child, event);
    } else if (event.role) {
      group("role:" + event.role, event.role, event);
    }
  }
  const filtered = focus ? groups.get(focus.id)?.events : events;
  return <>
    {(focus || groups.size > 0) && <label className="mc-map-focus">Follow activity
      <select value={focus?.id ?? ""} onChange={event => {
        const id = event.target.value;
        const match = groups.get(id);
        setFocus(match ? { id, label: match.label } : null);
      }}>
        <option value="">Entire mission</option>
        {focus && !groups.has(focus.id) && <option value={focus.id}>{focus.label}</option>}
        {[...groups].map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
      </select></label>}
    {filtered ? <EventRooms key={focus?.id ?? ""} events={filtered} mode={mode} />
      : <p>No retained events for this selection. New matching events will appear here.</p>}
  </>;
}

function EventRooms({ events, mode }: MapProps) {
  const [pinned, setPinned] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const streaming = mode === "stream";
  const pinnedIndex = pinned === null ? -1 : events.findIndex(event => event.id === pinned);
  const index = pinned === null && streaming ? events.length - 1 : Math.max(0, pinnedIndex);
  const current = events[index];
  const next = events[index + 1];

  useEffect(() => {
    if (!playing || !next) return;
    const timer = setTimeout(() => setPinned(next.id), 1500);
    return () => clearTimeout(timer);
  }, [playing, next]);

  if (!current) return <p className="mc-map-empty">Waiting for the first observed event.</p>;

  function select(id: string | null) {
    setPlaying(false);
    setPinned(id);
  }

  function play() {
    if (playing && next) {
      setPlaying(false);
    } else {
      if (!next) setPinned(events[0].id);
      setPlaying(true);
    }
  }

  const active = roomOf(current);
  return <div className="mc-map">
    <nav aria-label="Mission activity rooms" className="mc-map-rooms">
      {rooms.map(room => {
        const matches = (event: MissionMapEvent) => roomOf(event) === room;
        const target = events.slice(index + 1).find(matches) ?? events.find(matches);
        return <button type="button" key={room} disabled={!target}
          aria-current={room === active ? "step" : undefined}
          aria-label={"Jump to " + room + " activity"}
          onClick={() => target && select(target.id)}>
          <span aria-hidden="true" className="mc-map-room-mark" />{room}
        </button>;
      })}
    </nav>
    <div className="mc-map-detail" aria-label="Selected mission event">
      <div className="mc-map-event-heading"><strong>{eventLabel(current.kind)}</strong>
        <time dateTime={current.at}>{eventTime(current.at, true)}</time></div>
      <dl>
        {current.role && <><dt>Role</dt><dd>{current.role}</dd></>}
        {current.unit && <><dt>Workflow unit</dt><dd>{current.unit}</dd></>}
        {current.execution && <><dt>Execution</dt><dd>{current.execution}</dd></>}
        {current.generation != null && <><dt>Generation</dt><dd>{current.generation}</dd></>}
        {current.lane && <><dt>Lane</dt><dd>{current.lane}</dd></>}
        {current.child && <><dt>Child reference</dt><dd>{current.child}</dd></>}
        <dt>Event kind</dt><dd>{current.kind}</dd>
        <dt>Event ID</dt><dd>{current.id}</dd>
      </dl>
    </div>
    <label className="mc-map-scrub">{streaming ? "Stream event" : "Recorded event"} {index + 1} of {events.length}
      <input aria-label="Selected event" type="range" min={1} max={events.length}
        value={index + 1} onChange={e => select(events[Number(e.target.value) - 1].id)} />
    </label>
    <div className="mc-map-controls">
      <button type="button" disabled={!index} onClick={() => select(events[index - 1].id)}>Previous</button>
      <button type="button" disabled={!next} onClick={() => select(next.id)}>Next</button>
      {streaming ? <button type="button" disabled={pinned === null} onClick={() => select(null)}>
        {pinned === null ? "Following newest" : "Follow newest"}</button>
        : <button type="button" disabled={events.length < 2} onClick={play}>
          {playing && next ? "Pause replay" : "Play replay"}</button>}
    </div>
    {pinned !== null && pinnedIndex < 0 && <p>The selected event left the stream window. Showing the oldest retained event.</p>}
  </div>;
}
