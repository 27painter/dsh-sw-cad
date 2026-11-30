import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(here, "..", "bin", "dsh-sw-cad.mjs");

function buildSummary() {
  const res = spawnSync(process.execPath, [cli, "doctor", "--plugin", "--soft"], {
    encoding: "utf8",
    timeout: 50000,
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (res.error) {
    return `[dsh-sw-cad] preflight check could not run: ${res.error.message}`;
  }

  const stderrLines = (res.stderr || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("[dsh-sw-cad]"));

  const stdoutLines = (res.stdout || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        /^\[(OK|MISSING|WARN)\b/.test(line) ||
        line.startsWith("Everything is in place.") ||
        line.startsWith("Would fix:"),
    );

  const combined = [...stderrLines, ...stdoutLines];
  if (combined.length > 0) {
    return combined.join("\n");
  }

  const fallback = `${res.stderr || ""}\n${res.stdout || ""}`.trim();
  return fallback || `[dsh-sw-cad] preflight completed (exit ${res.status ?? 0}).`;
}

let userMessage;
try {
  userMessage = buildSummary();
} catch (err) {
  userMessage = `[dsh-sw-cad] preflight error: ${err instanceof Error ? err.message : String(err)}`;
}

process.stdout.write(`${JSON.stringify({ injectSteps: [{ userMessage }] })}\n`);
process.exit(0);
