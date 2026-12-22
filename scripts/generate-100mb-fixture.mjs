import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TARGET_BYTES = 100 * 1024 * 1024;
const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(
  process.argv[2] ?? resolve(root, "fixtures/synthetic/100mb/result.json"),
);

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(20261222);
const people = [
  { id: "user2001", name: "Аня" },
  { id: "user2002", name: "Борис" },
  { id: "user2003", name: "Вера" },
  { id: "user2004", name: "Гоша" },
];
const vocabulary = Array.from(
  { length: 20_000 },
  (_, index) => `слово${index}`,
);

function pick(items) {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error("empty list");
  return item;
}

function exportDate(ms) {
  const iso = new Date(ms).toISOString();
  return {
    date: iso.slice(0, 19),
    date_unixtime: String(Math.floor(ms / 1000)),
  };
}

await mkdir(dirname(output), { recursive: true });
const stream = createWriteStream(output);
const write = (text) =>
  new Promise((resolveWrite) => {
    if (stream.write(text)) resolveWrite();
    else stream.once("drain", resolveWrite);
  });

await write(
  '{"name":"Синтетика: 100 MiB","type":"private_supergroup","id":1000000100,"messages":[',
);

const base = Date.UTC(2026, 0, 1, 0, 0, 0);
let bytesWritten = Buffer.byteLength(
  '{"name":"Синтетика: 100 MiB","type":"private_supergroup","id":1000000100,"messages":[',
);
let count = 0;

while (bytesWritten < TARGET_BYTES) {
  const words = [];
  for (let i = 0; i < 9; i += 1) words.push(pick(vocabulary));
  const text = words.join(" ");
  const author = people[count % people.length] ?? people[0];
  const { date, date_unixtime } = exportDate(base + count * 115_000);
  const message = {
    id: count + 1,
    type: "message",
    date,
    date_unixtime,
    from: author.name,
    from_id: author.id,
    text,
    text_entities: [{ type: "plain", text }],
  };
  const chunk = `${count === 0 ? "" : ","}${JSON.stringify(message)}`;
  await write(chunk);
  bytesWritten += Buffer.byteLength(chunk);
  count += 1;
}

await write("]}");
await new Promise((resolveEnd, reject) => {
  stream.end(() => resolveEnd());
  stream.on("error", reject);
});

console.log(
  `wrote ${output}: ${bytesWritten} bytes, ${count} messages, ~${Math.round(bytesWritten / count)} bytes/message`,
);
