import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Mencegah dokumentasi menyimpang diam-diam: command terdokumentasi, setiap folder sumber punya README yang
// menyebut semua berkasnya, tautan relatif valid, dan skill punya front matter yang benar.
const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ---------------------------------------------------------------- command Tauri
function registeredCommands(): string[] {
  const src = read("src-tauri/src/lib.rs");
  const block = /generate_handler!\[([\s\S]*?)\]/.exec(src)?.[1] ?? "";
  // Perintah didaftarkan dengan path penuh (`ai::interface::ai_generate`); yang dibandingkan nama terakhirnya.
  return block.split(",").map((s) => s.trim().split("::").pop() as string).filter(Boolean);
}

describe("docs/ipc-commands.md", () => {
  const doc = read("docs/ipc-commands.md");
  const documented = new Set([...doc.matchAll(/^\|\s*`([a-z_]+)`\s*\|/gm)].map((m) => m[1]));
  const registered = registeredCommands();

  it("finds the registered commands", () => {
    expect(registered.length).toBeGreaterThan(30);
    expect(registered).toContain("ai_generate");
  });

  it("documents every registered command", () => {
    expect(registered.filter((c) => !documented.has(c))).toEqual([]);
  });

  it("does not document commands that no longer exist", () => {
    expect([...documented].filter((c) => !registered.includes(c))).toEqual([]);
  });
});

// ---------------------------------------------------------------- README per folder
// Folder -> berkas yang harus disebut di README-nya. `ignore` = berkas yang tidak perlu disebut.
const FOLDERS: { dir: string; match: RegExp; ignore?: string[] }[] = [
  { dir: "src", match: /\.(vue|ts|css)$/ },
  { dir: "src/views", match: /\.vue$/ },
  { dir: "src/components", match: /\.vue$/ },
  { dir: "src/components/atoms", match: /\.vue$/ },
  { dir: "src/components/molecules", match: /\.vue$/ },
  { dir: "src/components/organisms", match: /\.vue$/ },
  { dir: "src/composables", match: /\.ts$/ },
  { dir: "src/composables/studio", match: /\.ts$/ },
  { dir: "src/composables/studio/deck", match: /\.ts$/ },
  { dir: "src/composables/studio/editor", match: /\.ts$/ },
  { dir: "src/composables/studio/ai", match: /\.ts$/ },
  { dir: "src/composables/studio/layout", match: /\.ts$/ },
  { dir: "src/composables/shared", match: /\.ts$/ },
  { dir: "src/lib", match: /\.ts$/ },
  { dir: "src/i18n", match: /\.ts$/ },
  { dir: "src-tauri", match: /\.(toml|json)$/, ignore: ["Cargo.lock"] },
  { dir: "src-tauri/src", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/shared", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/deck", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/deck/domain", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/deck/application", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/deck/infrastructure", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/library", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/library/domain", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/library/application", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/library/infrastructure", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/viewer_state", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/threads", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/settings", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/watcher", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/preview", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/preview/assets", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/preview/domain", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/preview/infrastructure", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/ai", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/ai/domain", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/ai/application", match: /\.(rs|js)$/ },
  { dir: "src-tauri/src/ai/infrastructure", match: /\.(rs|js)$/ },
  { dir: "template", match: /\.(html|json|md)$/, ignore: ["README.md"] },
  { dir: "examples", match: /^$/ },
  { dir: "tests", match: /\.test\.ts$/ },
  { dir: "tests/e2e", match: /\.mjs$/ },
];

describe("module READMEs", () => {
  for (const f of FOLDERS) {
    describe(f.dir, () => {
      it("has a README.md", () => {
        expect(existsSync(join(ROOT, f.dir, "README.md"))).toBe(true);
      });

      it("mentions every file in the folder", () => {
        const readme = read(`${f.dir}/README.md`);
        // Tes unit berdampingan dengan kode tidak perlu disebut; di folder `tests/` setiap tes harus disebut.
        const files = readdirSync(join(ROOT, f.dir)).filter(
          (n) =>
            statSync(join(ROOT, f.dir, n)).isFile() &&
            f.match.test(n) &&
            n !== "README.md" &&
            !(f.ignore ?? []).includes(n) &&
            !(n.endsWith(".test.ts") && f.dir !== "tests"),
        );
        const unmentioned = files.filter((n) => !readme.includes(n));
        expect(unmentioned).toEqual([]);
      });
    });
  }

  it("the examples README lists every example folder", () => {
    const readme = read("examples/README.md");
    const folders = readdirSync(join(ROOT, "examples")).filter((n) => statSync(join(ROOT, "examples", n)).isDirectory());
    expect(folders.filter((n) => !readme.includes(`${n}/`))).toEqual([]);
  });
});

// ---------------------------------------------------------------- tautan relatif
function markdownFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      if (["node_modules", "target", "dist", ".git", "gen"].includes(name)) continue;
      const rel = join(dir, name);
      const st = statSync(join(ROOT, rel));
      if (st.isDirectory()) walk(rel);
      else if (name.endsWith(".md") && !rel.startsWith("examples")) out.push(rel);
    }
  };
  walk(".");
  return out;
}

describe("Markdown links", () => {
  it("every relative link points to something that exists", () => {
    const broken: string[] = [];
    for (const file of markdownFiles()) {
      const text = read(file).replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
      for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = m[1].split("#")[0];
        if (!target || /^(https?:|mailto:)/.test(target)) continue;
        const resolved = resolve(dirname(join(ROOT, file)), target);
        if (!existsSync(resolved)) broken.push(`${file}: ${m[1]} -> ${relative(ROOT, resolved)}`);
      }
    }
    expect(broken).toEqual([]);
  });
});

// ---------------------------------------------------------------- AI tooling files
describe("AI guidance files", () => {
  it("AGENTS.md and CLAUDE.md exist; CLAUDE.md imports AGENTS.md", () => {
    expect(existsSync(join(ROOT, "AGENTS.md"))).toBe(true);
    expect(read("CLAUDE.md")).toContain("@AGENTS.md");
  });

  const skillsDir = join(ROOT, ".claude/skills");
  const skills = existsSync(skillsDir) ? readdirSync(skillsDir).filter((n) => statSync(join(skillsDir, n)).isDirectory()) : [];

  it("has the project skills", () => {
    expect(skills.sort()).toEqual(["ai-providers", "authoring-decks", "i18n", "studio-architecture", "tauri-ipc", "testing-and-verification"]);
  });

  for (const name of skills) {
    it(`skill ${name} has valid front matter`, () => {
      const text = read(`.claude/skills/${name}/SKILL.md`);
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
      expect(/^name:\s*(.+)$/m.exec(fm)?.[1].trim()).toBe(name);
      const description = /^description:\s*(.+)$/m.exec(fm)?.[1].trim() ?? "";
      expect(description.length).toBeGreaterThan(40);
      expect(description.length).toBeLessThanOrEqual(1024);
    });

    it(`skill ${name} only references files that exist`, () => {
      const text = read(`.claude/skills/${name}/SKILL.md`);
      const missing = [...text.matchAll(/`((?:src|src-tauri|docs|template|tests|examples)\/[A-Za-z0-9_./-]+\.[a-z]{1,4})`/g)]
        .map((m) => m[1].replace(/#.*$/, ""))
        .filter((p) => !p.includes("*") && !p.includes("<") && !existsSync(join(ROOT, p)));
      expect(missing).toEqual([]);
    });
  }
});
