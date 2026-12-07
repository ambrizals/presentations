import { defineConfig } from "vitest/config";
// @ts-expect-error type error without @types/node package
import { fileURLToPath } from "node:url";

export default defineConfig({
  // Sama dengan vite.config.ts: `@/` = `src/`.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["src/**/*.test.ts", "tests/**/*.test.ts"] },
});
