import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateFixtures, generateMillionWordsFixture } from "./generate.ts";

const root = fileURLToPath(new URL("../synthetic", import.meta.url));
const args = process.argv.slice(2);
const outDir = args.find((arg) => !arg.startsWith("--")) ?? root;
const includeMillion = args.includes("--million");

async function writeJson(relativePath, value) {
  const file = join(outDir, relativePath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value)}\n`, "utf8");
  console.log(`wrote ${relativePath}`);
}

const fixtures = generateFixtures();
const names = [
  "group",
  "dm",
  "solo",
  "channel",
  "topics",
  "spike",
  "night",
  "twoYears",
  "textArray",
];

for (const name of names) {
  await writeJson(`${name}/result.json`, fixtures[name]);
}
await writeJson("full/result.json", fixtures.full);
for (const file of fixtures.split) {
  await writeJson(`split/${file.name}`, file.chat);
}

if (includeMillion) {
  await writeJson("million/result.json", generateMillionWordsFixture());
}
