import { mkdtemp, readFile, rm } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { Miniflare } from "miniflare";
import { build, preview } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = await mkdtemp(join(tmpdir(), "soaked-lan-"));
let worker, game, closing;
const sockets = new Set();
function close() {
  return closing ??= (async () => {
    if (game) {
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => game.httpServer.close(resolve));
    }
    await worker?.dispose();
    await rm(output, { recursive: true, force: true });
  })();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
  void close().finally(() => process.exit());
});

try {
  const config = JSON.parse(await readFile(join(root, "wrangler.jsonc"), "utf8"));
  const built = await bundle({
    absWorkingDir: root, entryPoints: [config.main], bundle: true, format: "esm",
    external: ["cloudflare:workers"], write: false,
  });
  worker = new Miniflare({
    host: "127.0.0.1", port: 0, modules: true, script: built.outputFiles[0].text,
    compatibilityDate: config.compatibility_date,
    durableObjects: Object.fromEntries(config.durable_objects.bindings.map(({ name, class_name }) =>
      [name, { className: class_name, useSQLite: true }])),
  });
  const service = await worker.ready;
  const options = { root, mode: "lan", base: "/", build: { outDir: output, emptyOutDir: true } };
  console.log("正在准备 SOAKED! 局域网版…");
  await build(options);
  game = await preview({
    ...options,
    preview: { host: "0.0.0.0", port: 4173,
      proxy: { "^/room/": { target: service.origin, ws: true, changeOrigin: true } },
    },
  });
  game.httpServer.on("connection", socket => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  const { port } = game.httpServer.address();
  const local = `http://127.0.0.1:${port}/`;
  console.log(`\n房主打开 ${local}`);
  const addresses = Object.values(networkInterfaces()).flatMap(interfaces => interfaces ?? [])
    .filter(i => i.family === "IPv4" && !i.internal)
    .map(i => i.address);
  const lan = [...new Set(addresses)].filter(ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip));
  for (const ip of lan.length ? lan : new Set(addresses)) console.log(`发给好友 http://${ip}:${port}/`);
  if (!addresses.length) console.log("尚未检测到局域网 IPv4 地址，请连接 Wi-Fi 后重新启动。");
  console.log("同一局域网的好友打开地址后，使用「好友联机」和六位房间码加入。请保持此窗口打开。");
} catch (error) {
  console.error("局域网启动失败", error);
  await close();
  process.exitCode = 1;
}
