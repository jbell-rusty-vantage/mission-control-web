export default function Home() {
  return <><header><a href="/">Mission Control</a><span className="eyebrow">Workspace</span></header>
    <main><h1>Mission Control</h1>
      <section><h2>Workflow workspace</h2><a href="/workspace">Open the local workspace</a>
      <p>Inspect a sealed workflow, follow its timeline and reopen the output. Requires a disposable lab connection.</p></section>
      <section><h2>Research missions</h2><a href="/showcases/trudiagnostic">What does TruDiagnostic measure?</a>
      <p>Read the report, inspect its sources and follow the recorded Deep Agents workflow.</p>
      <a href="/showcases/trudiagnostic#mission-map">Replay the mission map</a></section>
      <section><h2>Live observation</h2><a href="/stream">Connect to a run</a>
      <p>Follow an authorized mission’s journal and provider events as they arrive.</p></section>
    </main></>;
}
