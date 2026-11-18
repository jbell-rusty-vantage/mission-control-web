export function missionOrigin(): string {
  const url = new URL(process.env.MISSION_SOCKET_ORIGIN ?? "http://127.0.0.1:8018");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || !(url.protocol === "https:" || local && url.protocol === "http:")) {
    throw new Error("Mission Control requires HTTPS or a loopback HTTP origin.");
  }
  return url.origin;
}
