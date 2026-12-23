import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      { find: /^react$/, replacement: "preact/compat" },
      { find: /^react-dom$/, replacement: "preact/compat" },
      { find: /^react-dom\/client$/, replacement: "preact/compat/client" },
      {
        find: /^react\/jsx-runtime$/,
        replacement: "preact/compat/jsx-runtime",
      },
    ],
  },
  test: {
    include: [
      "contracts/test/**/*.test.ts",
      "fixtures/test/**/*.test.ts",
      "web/test/**/*.test.ts",
    ],
    environment: "node",
  },
});
