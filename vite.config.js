import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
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
