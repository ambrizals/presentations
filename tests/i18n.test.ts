import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Berkas ini memakai modul Node, jadi sengaja di luar src/ (tidak ikut diperiksa tipe oleh vue-tsc).
const ROOT = process.cwd();
const LOCALES = join(ROOT, "src/i18n/locales");

type Tree = { [k: string]: string | Tree };

const readLocale = (code: string): Tree => {
  const out: Tree = {};
  for (const f of readdirSync(join(LOCALES, code)).filter((n) => n.endsWith(".json")).sort()) {
    out[f.replace(/\.json$/, "")] = JSON.parse(readFileSync(join(LOCALES, code, f), "utf8"));
  }
  return out;
};

const flatten = (t: Tree, prefix = ""): Record<string, string> =>
  Object.entries(t).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});

const codes = readdirSync(LOCALES).filter((n) => statSync(join(LOCALES, n)).isDirectory()).sort();
const base = flatten(readLocale("en"));
const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

describe("locale files", () => {
  it("has the same area files in every language", () => {
    const areas = (c: string) => readdirSync(join(LOCALES, c)).filter((n) => n.endsWith(".json")).sort();
    for (const c of codes) expect(areas(c)).toEqual(areas("en"));
  });

  for (const code of codes.filter((c) => c !== "en")) {
    describe(`${code} vs en`, () => {
      const other = flatten(readLocale(code));

      it("has exactly the same keys", () => {
        expect(Object.keys(other).filter((k) => !(k in base))).toEqual([]); // kunci kelebihan
        expect(Object.keys(base).filter((k) => !(k in other))).toEqual([]); // kunci belum diterjemahkan
      });

      it("uses the same {placeholders} in every message", () => {
        const bad = Object.keys(base).filter((k) => k in other && placeholders(base[k]).join() !== placeholders(other[k]).join());
        expect(bad).toEqual([]);
      });
    });
  }

  it("never has empty messages", () => {
    for (const c of codes) expect(Object.entries(flatten(readLocale(c))).filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([]);
  });

  it("does not use vue-i18n special characters unescaped (@ links, stray braces)", () => {
    for (const c of codes) {
      const offenders = Object.entries(flatten(readLocale(c))).filter(([, v]) => /@/.test(v.replace(/\{'@'\}/g, "")) || /\{(?!\w+\})/.test(v) || /(?<!\{\w{0,40})\}/.test(v.replace(/\{\w+\}/g, "")));
      expect(offenders.map(([k]) => `${c}:${k}`)).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------- kunci yang dipakai di kode
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "locales" ? [] : sources(p);
    return /\.(vue|ts)$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
  });
}

const used = new Map<string, string>(); // kunci -> berkas pertama yang memakainya
const prefixes = new Map<string, string>(); // awalan kunci dinamis, mis. "fonts." untuk t(`fonts.${id}`)
for (const file of sources(join(ROOT, "src"))) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/(?<![\w.$])\$?t\(\s*(['"`])([A-Za-z0-9_.]+)\1/g)) used.set(m[2], file);
  for (const m of text.matchAll(/keypath="([A-Za-z0-9_.]+)"/g)) used.set(m[1], file);
  for (const m of text.matchAll(/(?<![\w.$])\$?t\(\s*`([A-Za-z0-9_.]+\.)\$\{/g)) prefixes.set(m[1], file);
  for (const m of text.matchAll(/(?<![\w.$])\$?t\(\s*(['"])([A-Za-z0-9_.]+\.)\1\s*\+/g)) prefixes.set(m[2], file);
}

// Dinyalakan setelah seluruh teks UI selesai diekstrak (selama migrasi, kunci baru belum dipakai kode).
const ENFORCE_ORPHANS = true;

describe("keys used in source", () => {
  it("all exist in the English (source) messages", () => {
    const missing = [...used].filter(([k]) => !(k in base)).map(([k, f]) => `${k}  (${f.replace(ROOT + "/", "")})`);
    expect(missing).toEqual([]);
  });

  it("dynamic key prefixes point at real groups", () => {
    const bad = [...prefixes].filter(([p]) => !Object.keys(base).some((k) => k.startsWith(p))).map(([p, f]) => `${p}  (${f.replace(ROOT + "/", "")})`);
    expect(bad).toEqual([]);
  });

  it.skipIf(!ENFORCE_ORPHANS)("has no orphan keys (defined but never used)", () => {
    // `errors.*` dipicu oleh kode galat dari Rust (dicek terpisah), jadi dikecualikan.
    const orphans = Object.keys(base).filter(
      (k) => !k.startsWith("errors.") && !used.has(k) && ![...prefixes.keys()].some((p) => k.startsWith(p)),
    );
    expect(orphans).toEqual([]);
  });
});
