import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backend = env.VITE_API_URL || "https://nikal-lapx.onrender.com";

  return {
    plugins: [react()],
    server: {
      port: 19006,
      // The backend's CORS allows only CLIENT_ORIGIN, so in dev the panel
      // calls its own origin and Vite forwards /admin and /auth to the
      // backend server-side. That lets the panel run on any local port.
      proxy: {
        "^/(admin|auth)(/|$)": { target: backend, changeOrigin: true, secure: true },
      },
    },
  };
});
