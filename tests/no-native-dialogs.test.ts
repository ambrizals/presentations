import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Berkas ini sengaja di luar src/ (memakai modul Node), sehingga tidak ikut diperiksa tipe oleh vue-tsc.
describe("regression: no native browser dialogs", () => {
  // Plugin dialog Tauri mengganti window.confirm menjadi async (Promise = selalu truthy),
  // sehingga `if (!confirm(...))` tidak pernah menunggu pengguna. Selalu pakai confirmAction.
  const BANNED = /(^|[^.\w$])(?:window\.)?(confirm|alert|prompt)\s*\(/;

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return sources(p);
      return /\.(vue|ts)$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
    });
  }

  it("src/ does not call confirm(), alert() or prompt()", () => {
    const offenders: string[] = [];
    for (const file of sources(join(process.cwd(), "src"))) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        const t = line.trim();
        if (t.startsWith("*") || t.startsWith("//") || t.startsWith("/*")) return; // komentar
        if (BANNED.test(line)) offenders.push(`${file.replace(process.cwd() + "/", "")}:${i + 1}: ${t}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
