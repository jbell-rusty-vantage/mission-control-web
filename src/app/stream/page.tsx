import StreamMonitor from "./monitor";

export const dynamic = "force-dynamic";
export default function Stream() {
  const url = new URL(process.env.MISSION_SOCKET_ORIGIN ?? "http://127.0.0.1:8018");
  const local = ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if (url.username || url.password || !(url.protocol === "https:" || local && url.protocol === "http:")) {
    throw new Error("The mission socket requires HTTPS or a loopback HTTP origin.");
  }
  return <><header><a href="/">Mission Control</a></header><main><h1>Mission observation</h1>
    <StreamMonitor endpoint={url.origin} /></main></>;
}
