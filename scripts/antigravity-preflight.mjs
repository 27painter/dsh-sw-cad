import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(here, "..", "bin", "dsh-sw-cad.mjs");

function sameFile(a, b) {
  const norm = (p) => {
    let resolved = path.resolve(p);
    try {
      resolved = fs.realpathSync(resolved);
    } catch {}
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

export function formatPreflightResult(res) {
  if (res.error) {
    return {
      ok: false,
      summary: `[dsh-sw-cad] preflight check could not run: ${res.error.message}`,
    };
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

  const hasProblemLine =
    stderrLines.some((line) => /^\[dsh-sw-cad\]\s+(WARN|MISSING)\b/.test(line)) ||
    stdoutLines.some(
      (line) => /^\[(MISSING|WARN)\b/.test(line) || line.startsWith("Would fix:"),
    );

  if (res.status === 0 && !hasProblemLine) {
    return { ok: true, summary: "" };
  }

  const combined = [...stderrLines, ...stdoutLines];
  if (combined.length > 0) {
    if (!combined.some((line) => line.includes("preflight found missing pieces"))) {
      combined.push(
        "[dsh-sw-cad] preflight found missing pieces; the first CAD request will install them.",
      );
    }
    return { ok: false, summary: combined.join("\n") };
  }

  const fallback = `${res.stderr || ""}\n${res.stdout || ""}`.trim();
  return {
    ok: false,
    summary: fallback || `[dsh-sw-cad] preflight failed (exit ${res.status ?? 1}).`,
  };
}

export function buildHookPayload(res) {
  const { ok, summary } = formatPreflightResult(res);
  if (ok) {
    return { injectSteps: [] };
  }
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: summary,
        },
      },
    ],
  };
}

function runPreflight() {
  return spawnSync(process.execPath, [cli, "doctor", "--plugin", "--host", "antigravity"], {
    encoding: "utf8",
    timeout: 50000,
    env: { ...process.env, DSH_SW_CAD_HOST: "antigravity" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

if (process.argv[1] && sameFile(process.argv[1], fileURLToPath(import.meta.url))) {
  let payload;
  try {
    payload = buildHookPayload(runPreflight());
  } catch (err) {
    payload = {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: `[dsh-sw-cad] preflight error: ${err instanceof Error ? err.message : String(err)}`,
          },
        },
      ],
    };
  }
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exit(0);
}
