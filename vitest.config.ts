import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "contracts/test/**/*.test.ts",
      "fixtures/test/**/*.test.ts",
      "web/test/**/*.test.ts",
    ],
    environment: "node",
  },
});
