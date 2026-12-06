import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import {workbenchLink} from "./local/workbench-entry.mjs";

export default defineConfig(({mode}) => ({
  build: {
    outDir: "dist/client",
  },
  optimizeDeps: {
    include: ["react", "react-dom/client"],
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: ["terminal.local"],
    warmup: {
      clientFiles: ["./src/main.jsx"],
    },
  },
  plugins: [react(), {
    name: "managed-workbench-entry",
    apply: "serve",
    configureServer(server) {
      if (mode !== "prototype" && process.send) server.middlewares.use(workbenchLink(server.config.root));
    },
  }],
}));
