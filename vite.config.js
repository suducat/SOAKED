import { defineConfig } from "vite";
import { attachRooms } from "./server/rooms.mjs";

export default defineConfig(({ mode }) => ({
  plugins: [{
    name: "soaked-rooms",
    configureServer(server) {
      if (server.httpServer) attachRooms(server.httpServer);
    },
    configurePreviewServer(server) {
      if (server.httpServer) attachRooms(server.httpServer);
    },
  }],
  build: {
    rollupOptions: {
      output: {
        inlineDynamicImports: mode === "offline",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".webp"))
            ? "assets/comic/[name]-[hash][extname]"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
}));
