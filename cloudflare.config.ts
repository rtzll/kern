import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "kern-christianrotzoll-com",
    compatibilityDate: "2026-12-24",
    domains: ["kern.christianrotzoll.com"],
    workersDev: false,
    previewUrls: false,
  },
});
