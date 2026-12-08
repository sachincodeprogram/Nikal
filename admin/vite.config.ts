import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The backend's CORS allows only CLIENT_ORIGIN, which on Render is
  // http://localhost:19006 — so run the panel on that port.
  server: { port: 19006, strictPort: true },
});
