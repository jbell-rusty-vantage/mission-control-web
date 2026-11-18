import StreamMonitor from "./monitor";
import { missionOrigin } from "../../lib/mission-origin";

export const dynamic = "force-dynamic";
export default function Stream() {
  return <><header><a href="/">Mission Control</a><a href="/showcases/trudiagnostic#mission-map">Recorded mission ↗</a></header>
    <main><h1>Mission observation</h1><StreamMonitor endpoint={missionOrigin()} /></main></>;
}
