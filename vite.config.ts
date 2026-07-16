import { defineConfig } from "vitest/config";

const crossOriginIsolationHeaders = {
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Opener-Policy": "same-origin",
} as const;

export default defineConfig({
  server: { headers: crossOriginIsolationHeaders },
  preview: { headers: crossOriginIsolationHeaders },
  // The ROM harnesses are intentionally CPU-bound. Capping file workers keeps
  // their wall-clock timeout behavior stable on machines with many logical
  // cores without changing any emulated-instruction limit or pass condition.
  test: { maxWorkers: 4 },
});
