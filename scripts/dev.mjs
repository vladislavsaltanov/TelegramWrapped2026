import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed
      .slice(index + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = value;
  }
}

const port = process.env.PORT ?? "8000";
const children = [
  spawn("pnpm --filter @tgwrapped/web dev", { stdio: "inherit", shell: true }),
  spawn(
    `uv run uvicorn app.main:app --reload --host 127.0.0.1 --port ${port}`,
    {
      cwd: "server",
      stdio: "inherit",
      shell: true,
    },
  ),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    child.kill();
  }
  process.exitCode = code;
}

for (const child of children) {
  child.on("exit", (code) => {
    if (code !== null && code !== 0) {
      stop(code);
    }
  });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
