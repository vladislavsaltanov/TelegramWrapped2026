import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const LIMIT_BYTES = 150 * 1024;
const distDir = new URL("../web/dist/", import.meta.url);

let html;
try {
  html = await readFile(new URL("index.html", distDir), "utf8");
} catch {
  console.error("web/dist/index.html not found; run `pnpm build` first");
  process.exit(1);
}

const files = new Set();
for (const match of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
  const tag = match[0];
  const isEntryScript = tag.startsWith("<script") && /type="module"/.test(tag);
  const isModulePreload =
    tag.startsWith("<link") && /rel="modulepreload"/.test(tag);
  if (!isEntryScript && !isModulePreload) continue;
  const url =
    tag.match(/\bsrc="([^"]+\.js)"/)?.[1] ??
    tag.match(/\bhref="([^"]+\.js)"/)?.[1];
  if (url) {
    files.add(url.replace(/^\//, ""));
  }
}

if (files.size === 0) {
  console.error("No initial JS assets found in web/dist/index.html");
  process.exit(1);
}

let total = 0;
for (const file of files) {
  const bytes = await readFile(new URL(file, distDir));
  const gzipBytes = gzipSync(bytes, { level: 9 }).length;
  total += gzipBytes;
  console.log(
    `${file}: ${(bytes.length / 1024).toFixed(1)} KB raw, ${(gzipBytes / 1024).toFixed(1)} KB gzip`,
  );
}
console.log(
  `Initial JS: ${(total / 1024).toFixed(1)} KB gzip (limit ${LIMIT_BYTES / 1024} KB)`,
);
if (total > LIMIT_BYTES) {
  console.error("Initial JS budget exceeded");
  process.exit(1);
}
