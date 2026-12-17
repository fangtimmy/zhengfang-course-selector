import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiOrigin = process.env.JWXT_API_ORIGIN ?? "http://127.0.0.1:8765";

export default defineConfig({
  root: "frontend",
  publicDir: false,
  plugins: [tailwindcss(), react()],
  resolve: { alias: { "@": import.meta.dir + "/frontend/src" } },
  server: {
    port: Number(process.env.JWXT_FRONTEND_PORT ?? 5173),
    proxy: {
      "/docs": apiOrigin,
      "/openapi.json": apiOrigin,
      "/api": { target: apiOrigin, changeOrigin: true },
    },
  },
  build: { outDir: "../dist", emptyOutDir: true },
});
