import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import sirv from "sirv";
import { attachRooms } from "./rooms.mjs";

if (!existsSync("dist/index.html")) throw new Error("请先运行 npm run build");
const assets = sirv("dist", {etag: true, setHeaders(res, pathname) {
  res.setHeader("Cache-Control", pathname.startsWith("/assets/") ? "public,max-age=31536000,immutable" : "no-cache");
}});
const server = createServer(assets);
attachRooms(server);
const port = Number(process.env.PORT || 3000);
server.on("upgrade", (request, socket) => {
  if (request.url !== "/room") socket.destroy();
});
server.listen(port, "0.0.0.0", () => {
  console.log(`本机游戏地址  http://localhost:${port}/`);
  for (const addresses of Object.values(networkInterfaces()))
    for (const address of addresses ?? [])
      if (!address.internal && address.family === "IPv4")
        console.log(`同一热点上的设备可尝试  http://${address.address}:${port}/`);
});
