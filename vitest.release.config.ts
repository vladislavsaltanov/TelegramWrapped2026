import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["web/release-tests/**/*.test.ts"],
    environment: "node",
  },
});
