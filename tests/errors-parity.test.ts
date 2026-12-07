import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Setiap kode galat yang dibuat Rust (`AppError::new("...")`) harus punya terjemahan di kedua bahasa,
// dan sebaliknya tidak boleh ada terjemahan yatim. Berkas ini di luar src/ karena memakai modul Node.
const ROOT = process.cwd();
const RUST = join(ROOT, "src-tauri/src");

const codes = new Set<string>();
const rustFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? rustFiles(join(dir, e.name)) : e.name.endsWith(".rs") ? [join(dir, e.name)] : []));
for (const f of rustFiles(RUST)) {
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(/(?:AppError|Self)::new\(\s*"([a-z_.0-9]+)"\s*\)/g)) codes.add(m[1]);
  // Kode yang dipilih lewat if/else, mis. new(if index { "a" } else { "b" })
  for (const m of text.matchAll(/AppError::new\(\s*if [^{]+\{\s*"([a-z_.0-9]+)"\s*\}\s*else\s*\{\s*"([a-z_.0-9]+)"\s*\}/g)) {
    codes.add(m[1]);
    codes.add(m[2]);
  }
  // Kode yang dipetakan dari status HTTP: let code = match status { ... => "ai.http_x", ... }
  for (const m of text.matchAll(/=>\s*"(ai\.http_[a-z_]+)"/g)) codes.add(m[1]);
}

type Tree = { [k: string]: string | Tree };
const lookup = (lang: string): Tree => JSON.parse(readFileSync(join(ROOT, `src/i18n/locales/${lang}/errors.json`), "utf8"));
const has = (tree: Tree, dotted: string) => {
  let cur: string | Tree | undefined = tree;
  for (const part of dotted.split(".")) cur = typeof cur === "object" ? cur[part] : undefined;
  return typeof cur === "string";
};
const flatten = (t: Tree, p = ""): string[] => Object.entries(t).flatMap(([k, v]) => (typeof v === "string" ? [p ? `${p}.${k}` : k] : flatten(v, p ? `${p}.${k}` : k)));

// Galat yang bukan dari Rust (frontend): lib/styleProps, lib/deckSource, composable.
const FRONTEND_ONLY = /^(source|style|attr|editor|unknown)(\.|$)/;

describe("Rust error codes <-> translations", () => {
  it("finds the codes in the Rust sources", () => {
    expect(codes.size).toBeGreaterThan(40);
    expect(codes.has("deck.not_found") && codes.has("ai.http_auth") && codes.has("thread.index_too_large")).toBe(true);
  });

  for (const lang of ["en", "id"]) {
    it(`${lang}: every Rust code has a translation`, () => {
      const missing = [...codes].filter((c) => !has(lookup(lang), c));
      expect(missing).toEqual([]);
    });

    it(`${lang}: no orphan translations for Rust codes`, () => {
      const orphans = flatten(lookup(lang)).filter((k) => !FRONTEND_ONLY.test(k) && !codes.has(k));
      expect(orphans).toEqual([]);
    });
  }
});
