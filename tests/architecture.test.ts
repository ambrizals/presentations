import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Aturan arah impor (lihat src/components/README.md dan src/composables/README.md).
const ROOT = resolve(__dirname, "..");

function files(dir: string, ext: RegExp): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(n) ? [p] : [];
  });
}

/** Jalur (relatif ke ROOT) yang diimpor sebuah berkas; hanya impor lokal (`@/...` atau relatif). */
function importsOf(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const out: string[] = [];
  for (const m of src.matchAll(/(?:from|import|vi\.mock)\s*\(?\s*["']([^"']+)["']/g)) {
    const spec = m[1];
    if (spec.startsWith("@/")) out.push("src/" + spec.slice(2));
    else if (spec.startsWith(".")) out.push(relative(ROOT, resolve(dirname(file), spec)).split("\\").join("/"));
  }
  return out;
}
const rel = (f: string) => relative(ROOT, f).split("\\").join("/");

function violations(dir: string, ext: RegExp, forbidden: (importerRel: string, targetRel: string) => boolean) {
  const bad: string[] = [];
  for (const f of files(join(ROOT, dir), ext)) {
    for (const t of importsOf(f)) if (forbidden(rel(f), t)) bad.push(`${rel(f)} -> ${t}`);
  }
  return bad;
}

describe("components follow Atomic Design", () => {
  const level = (p: string) => /^src\/components\/(atoms|molecules|organisms)\//.exec(p)?.[1];

  it("atoms import no molecule or organism", () => {
    expect(violations("src/components/atoms", /\.vue$/, (_f, t) => ["molecules", "organisms"].includes(level(t) ?? ""))).toEqual([]);
  });
  it("molecules import atoms only (no organism)", () => {
    expect(violations("src/components/molecules", /\.vue$/, (_f, t) => level(t) === "organisms")).toEqual([]);
  });
  it("no component imports a view", () => {
    expect(violations("src/components", /\.vue$/, (_f, t) => t.startsWith("src/views/"))).toEqual([]);
  });
  it("every component lives in one of the three levels", () => {
    const loose = files(join(ROOT, "src/components"), /\.vue$/).map(rel).filter((f) => !level(f));
    expect(loose).toEqual([]);
  });
});

describe("composables are grouped by page and domain", () => {
  /** `composables/studio/ai/useX.ts` -> { page: "studio", domain: "ai" }; `composables/shared/useX.ts` -> { page: "shared" }. */
  const where = (p: string) => {
    const m = /^src\/composables\/([^/]+)\/(?:([^/]+)\/)?[^/]+$/.exec(p);
    return m ? { page: m[1], domain: m[1] === "shared" ? undefined : m[2] } : undefined;
  };

  it("no composable sits loose at the root of src/composables", () => {
    const loose = readdirSync(join(ROOT, "src/composables")).filter((n) => n.endsWith(".ts"));
    expect(loose).toEqual([]);
  });
  it("shared/ imports no page folder", () => {
    expect(violations("src/composables/shared", /\.ts$/, (_f, t) => { const w = where(t); return !!w && w.page !== "shared"; })).toEqual([]);
  });
  it("a page folder never imports another page folder", () => {
    expect(violations("src/composables", /\.ts$/, (f, t) => {
      const a = where(f), b = where(t);
      return !!a && !!b && a.page !== "shared" && b.page !== "shared" && a.page !== b.page;
    })).toEqual([]);
  });
  it("domains inside a page do not import each other", () => {
    expect(violations("src/composables", /\.ts$/, (f, t) => {
      const a = where(f), b = where(t);
      return !!a && !!b && a.page !== "shared" && a.page === b.page && a.domain !== b.domain;
    })).toEqual([]);
  });
});

describe("Rust bounded contexts keep their layers apart", () => {
  const RUST = "src-tauri/src";
  const contexts = readdirSync(join(ROOT, RUST)).filter((n) => statSync(join(ROOT, RUST, n)).isDirectory() && n !== "shared");
  const rustFiles = (ctx: string, layer: string) => [
    ...files(join(ROOT, RUST, ctx, layer), /\.rs$/),
    ...files(join(ROOT, RUST, ctx), /\.rs$/).filter((f) => f === join(ROOT, RUST, ctx, `${layer}.rs`)),
  ];
  /** Kode tanpa komentar, supaya penjelasan di komentar tidak dianggap pelanggaran. */
  const code = (f: string) => readFileSync(f, "utf8").replace(/\/\/.*$/gm, "");

  it("has the contexts we expect", () => {
    expect(contexts.sort()).toEqual(["ai", "deck", "library", "preview", "settings", "threads", "viewer_state", "watcher"]);
  });

  it("domain code is pure: no Tauri, HTTP, keychain, file system or watcher, and no outer layer", () => {
    const forbidden = /\b(tauri|tauri_plugin_\w+|reqwest|keyring|notify)::|std::fs|std::io::|\b(infrastructure|interface)::/;
    const bad = contexts.flatMap((c) => rustFiles(c, "domain").filter((f) => forbidden.test(code(f))).map(rel));
    expect(bad).toEqual([]);
  });

  it("application code never reaches into the interface layer", () => {
    const bad = contexts.flatMap((c) => rustFiles(c, "application").filter((f) => /\binterface::/.test(code(f))).map(rel));
    expect(bad).toEqual([]);
  });

  it("only interface.rs declares #[tauri::command]", () => {
    const bad = files(join(ROOT, RUST), /\.rs$/).filter((f) => /#\[tauri::command\]/.test(code(f)) && !/\/interface\.rs$/.test(f)).map(rel);
    expect(bad).toEqual([]);
  });
});
