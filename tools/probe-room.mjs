import { lookup } from "node:dns/promises";
import tls from "node:tls";

const host = process.argv[2] ?? "soaked-duel.shadow-king.workers.dev";
const addresses = await lookup(host, { all: true }).catch(error => {
  console.error("DNS failed", error.code);
  process.exit(1);
});
console.log("DNS", addresses);
let tcp = false;
await new Promise((resolve, reject) => {
  const socket = tls.connect({ host, port: 443, servername: host }, () => {
    console.log("TLS", socket.getProtocol());
    socket.end();
    resolve();
  });
  socket.once("connect", () => { tcp = true; console.log("TCP connected"); });
  socket.setTimeout(7000, () => socket.destroy(new Error("timeout")));
  socket.once("error", reject);
}).catch(error => {
  console.error(tcp ? "TLS failed" : "TCP failed", error.code ?? error.message);
  process.exit(2);
});
const url = new URL(`https://${host}/room/create`);
try {
  const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
  console.log("HTTPS", res.status, await res.text().then(s => s.slice(0, 160)));
} catch (error) {
  console.error("HTTPS failed", error.cause?.code ?? error.message);
}
await new Promise((resolve, reject) => {
  const socket = new WebSocket(`wss://${host}/room/create`);
  const timeout = setTimeout(() => { socket.close(); reject(Error("handshake or welcome timeout")); }, 8000);
  socket.onopen = () => {
    console.log("WebSocket upgrade OK");
    socket.send(JSON.stringify({type:"hello",nickname:"线路诊断",token:""}));
  };
  socket.onmessage = ({data}) => {
    if (JSON.parse(data).type !== "welcome") return;
    console.log("Worker room welcome OK");
    clearTimeout(timeout);
    socket.close();
    resolve();
  };
  socket.onclose = event => { clearTimeout(timeout); reject(Error(`close ${event.code} ${event.reason}`)); };
  socket.onerror = event => { clearTimeout(timeout); reject(Error(event.message || "WebSocket connection failed")); };
}).catch(error => {
  console.error("WebSocket/Worker failed", error.message);
  process.exitCode = 3;
});
