import { MissionControlPanel } from "@belllabs/mission-control-react";

export default function Home() {
  return <><header><a href="/">Mission Control</a><span className="eyebrow">Workspace</span></header>
    <main><div className="eyebrow">Mission Control</div><h1>Your mission workspace.</h1>
      <p>Configure agents and workflows, direct execution, and review the results.</p>
      <MissionControlPanel />
    </main></>;
}
