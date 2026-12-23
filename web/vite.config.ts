import { defineConfig } from "vite";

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
  oxc: {
    jsx: {
      runtime: "automatic",
      importSource: "preact",
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
