export function GET() {
  return Response.json({ service: "mission-control-web", status: "ok", scope: "web-process",
    runtimeHealth: "not-probed", streamProtocol: "socket.io" });
}
