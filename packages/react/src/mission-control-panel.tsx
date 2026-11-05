import type { ReactNode } from "react";

export interface MissionControlPanelProps {
  title?: string;
  children?: ReactNode;
}

export function MissionControlPanel({ title = "Mission Control", children }: MissionControlPanelProps) {
  return <section className="mc-panel" aria-label={title}>
    <div className="mc-panel__heading"><h2>{title}</h2><span className="mc-panel__status">Not connected</span></div>
    {children ?? <p>Connect your workspace to manage missions, workflows and agents.</p>}
  </section>;
}
