// Pelari e2e: menyalakan `pnpm dev` (bila belum jalan) dan server tiruan, menjalankan semua skenario satu per satu,
// lalu merangkum hasilnya. Butuh Google Chrome (atau CHROME_PATH). Keluar dengan kode 1 bila ada FAIL/ERROR.
//
//   pnpm test:e2e                 # semua skenario
//   pnpm test:e2e threads editor  # hanya skenario yang namanya cocok
//   E2E_OUT=./shots pnpm test:e2e # simpan tangkapan layar
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "../..");
const APP = "http://localhost:1420/";
const API = `http://localhost:${process.env.E2E_API_PORT ?? 8099}/__api/get_library_path`;

const up = async (url, init) => {
  try {
    return (await fetch(url, init)).ok;
  } catch {
    return false;
  }
};
const waitFor = async (fn, what, ms = 30_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timeout menunggu ${what}`);
};

const children = [];
const stop = () => children.forEach((c) => c.kill());
process.on("exit", stop);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));

if (!(await up(APP))) {
  children.push(spawn("pnpm", ["dev"], { cwd: ROOT, stdio: "ignore", shell: process.platform === "win32" }));
  await waitFor(() => up(APP), "dev server Vite (port 1420)");
}
if (!(await up(API, { method: "POST", body: "{}" }))) {
  children.push(spawn("node", [path.join(HERE, "server.mjs")], { stdio: "ignore" }));
  await waitFor(() => up(API, { method: "POST", body: "{}" }), "server tiruan");
}

const filter = process.argv.slice(2);
const scenarios = fs
  .readdirSync(HERE)
  .filter((f) => /^scenario-.*\.mjs$/.test(f) && (!filter.length || filter.some((x) => f.includes(x))))
  .sort();

let failed = 0;
for (const file of scenarios) {
  const out = await new Promise((resolve) => {
    let text = "";
    const p = spawn("node", [path.join(HERE, file)], { env: process.env });
    p.stdout.on("data", (d) => (text += d));
    p.stderr.on("data", (d) => (text += d));
    p.on("close", () => resolve(text));
  });
  const lines = out.split("\n");
  const pass = lines.filter((l) => l.startsWith("PASS")).length;
  const bad = lines.filter((l) => l.startsWith("FAIL") || l.startsWith("ERROR"));
  failed += bad.length || (pass ? 0 : 1);
  console.log(`${bad.length || !pass ? "✗" : "✓"} ${file}: ${pass} lulus${bad.length ? `, ${bad.length} gagal` : ""}`);
  for (const l of bad) console.log("    " + l);
  if (!pass && !bad.length) console.log("    (tidak ada keluaran skenario)\n" + out.slice(0, 400));
}
console.log(failed ? `\n${failed} masalah` : "\nSemua skenario lulus");
process.exit(failed ? 1 : 0);
