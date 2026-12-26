import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5178,
    proxy: {
      "/config": "http://127.0.0.1:3060",
      "/health": "http://127.0.0.1:3060",
      "/auth": "http://127.0.0.1:3060",
      "/uploads": "http://127.0.0.1:3060",
      "/jobs": "http://127.0.0.1:3060",
      "/batch-jobs": "http://127.0.0.1:3060",
      "/projects": "http://127.0.0.1:3060",
      "/store-templates": "http://127.0.0.1:3060",
      "/insights": "http://127.0.0.1:3060",
      "/worker": "http://127.0.0.1:3060"
    }
  }
});
