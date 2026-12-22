const { defineConfig } = require("@playwright/test");
const exe = process.env.CHROMIUM_PATH; /* facoltativo: un Chromium già installato */
module.exports = defineConfig({
  testDir: ".",
  timeout: 60000,
  workers: 2,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:8123/",
    viewport: { width: 1280, height: 850 },
    acceptDownloads: true,
    launchOptions: exe ? { executablePath: exe } : {}
  },
  webServer: {
    command: "python3 -m http.server 8123 --bind 127.0.0.1 --directory ..",
    url: "http://127.0.0.1:8123/index.html",
    reuseExistingServer: true,
    stderr: "ignore"
  }
});
