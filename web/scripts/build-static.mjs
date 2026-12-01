#!/usr/bin/env node
/**
 * Cross-platform `NEXT_EXPORT=1 next build`.
 *
 * The static export is driven entirely by the NEXT_EXPORT environment variable
 * (see next.config.mjs). Writing it as `NEXT_EXPORT=1 next build` only works in
 * a POSIX shell, so npm run build:static failed on Windows. This wrapper sets
 * the variable in the child environment and execs the project's own Next binary,
 * so the command behaves identically on Linux, macOS and Windows.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const child = spawn(process.execPath, [nextBin, "build"], {
  stdio: "inherit",
  env: { ...process.env, NEXT_EXPORT: "1" },
});

child.on("error", (err) => {
  console.error(`failed to start next build: ${err.message}`);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
