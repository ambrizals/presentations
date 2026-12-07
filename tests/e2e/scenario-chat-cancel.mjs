// Skenario e2e: batalkan prompt (kembali ke textbox) dan kirim ulang. `pnpm test:e2e chat-cancel`
import { launch, MOCK } from "./cdp.mjs";
import { dir, api } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const q = (sel) => c.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
const count = (sel) => c.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const calls = (cmd) => c.eval(`JSON.stringify(window.__calls.filter(x => x.cmd === ${JSON.stringify(cmd)}))`).then(JSON.parse);
const area = () => c.eval(`document.querySelector('.composer textarea').value`);
const hold = (v) => c.eval(`window.__mock.hold = ${v}; 0`);
const type = async (t) => {
  await c.eval(`(() => { const ta=document.querySelector('.composer textarea'); ta.value=${JSON.stringify(t)}; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await c.sleep(100);
};
const press = async (sel, wait = 800) => { await c.eval(`document.querySelector(${JSON.stringify(sel)}).click(); 0`); await c.sleep(wait); };
const resendBtn = `document.querySelector('.msg .acts button[aria-label="Kirim ulang"]')`;
try {
  await api("__reset");
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(1200); await c.eval(`localStorage.clear()`); await c.send("Page.reload"); await c.sleep(3500);

  // 1. Batal saat permintaan berjalan: prompt kembali ke textbox
  await hold(true);
  await type("Buat judul lebih besar");
  await press('.composer button[aria-label="Kirim"]', 400);
  ok("saat berjalan tombol Hentikan muncul", await q('.composer button[aria-label="Hentikan"]'));
  ok("saat berjalan tidak ada tombol Kirim ulang", !(await c.eval(`!!${resendBtn}`)));
  ok("bubble prompt yang berjalan punya ikon batal dengan tooltip", await c.eval(`(() => { const b = document.querySelector('.msg.user .acts button[aria-label="Batalkan prompt"]'); return !!b && b.title.length > 10 && !b.innerText.trim(); })()`));
  ok("tombol Hentikan di composer punya tooltip penjelasan", await c.eval(`document.querySelector('.composer button[aria-label="Hentikan"]').title.includes('kembalikan')`));
  await c.shot(dir + "/chat-cancel-busy.png");
  await press('.composer button[aria-label="Hentikan"]');
  ok("ai_cancel dipanggil sekali", (await calls("ai_cancel")).length === 1, JSON.stringify(await calls("ai_cancel")));
  ok("prompt kembali ke textbox", (await area()) === "Buat judul lebih besar", await area());
  ok("bubble prompt dibuang dari chat", (await count(".msg.user")) === 0, await count(".msg.user"));
  ok("tidak ada balasan galat", (await count(".msg.err")) === 0 && (await count(".msg.assistant:not(.live)")) === 0);
  ok("textbox difokuskan", await c.eval(`document.activeElement === document.querySelector('.composer textarea')`));
  await c.shot(dir + "/chat-cancel-1.png");

  // 2. Ubah isi lalu kirim lagi
  await hold(false);
  await type("Buat judul lebih besar dan tebal");
  await press('.composer button[aria-label="Kirim"]', 1300);
  const g1 = await calls("ai_generate");
  ok("prompt yang sudah diubah terkirim", g1.at(-1).args.prompt === "Buat judul lebih besar dan tebal", g1.at(-1)?.args.prompt);
  ok("satu prompt + satu balasan", (await count(".msg.user")) === 1 && (await count(".msg.assistant:not(.live)")) === 1);
  ok("textbox kosong setelah kirim", (await area()) === "");

  await c.shot(dir + "/chat-resend-icon.png");
  // 3. Kirim ulang: langsung terkirim tanpa diubah, balasan lama diganti
  ok("tombol Kirim ulang berupa ikon (tanpa teks) dengan tooltip", await c.eval(`(() => { const b = ${resendBtn}; return !!b && !b.innerText.trim() && !!b.title && !!b.querySelector("svg"); })()`));
  await c.eval(`${resendBtn}.click(); 0`); await c.sleep(1300);
  const g2 = await calls("ai_generate");
  ok("ai_generate dipanggil lagi dengan prompt yang sama", g2.length === g1.length + 1 && g2.at(-1).args.prompt === "Buat judul lebih besar dan tebal", `${g1.length} -> ${g2.length}`);
  ok("riwayat yang dikirim tidak memuat balasan lama", g2.at(-1).args.history.length === 0, JSON.stringify(g2.at(-1).args.history));
  ok("tidak ada bubble ganda setelah kirim ulang", (await count(".msg.user")) === 1 && (await count(".msg.assistant:not(.live)")) === 1, `${await count(".msg.user")}/${await count(".msg.assistant:not(.live)")}`);
  ok("kirim ulang tidak mengisi textbox", (await area()) === "");

  // 4. Dua giliran: kirim ulang hanya prompt terakhir dan mempertahankan giliran sebelumnya
  await type("Tambah slide penutup");
  await press('.composer button[aria-label="Kirim"]', 1300);
  await c.eval(`${resendBtn}.click(); 0`); await c.sleep(1300);
  const g3 = (await calls("ai_generate")).at(-1).args;
  ok("giliran sebelumnya tetap ada di riwayat", g3.prompt === "Tambah slide penutup" && g3.history.length === 2, JSON.stringify(g3.history));
  ok("tetap 2 prompt dan 2 balasan", (await count(".msg.user")) === 2 && (await count(".msg.assistant:not(.live)")) === 2);

  ok("setiap bubble punya timestamp (jam, tooltip tanggal lengkap)", await c.eval(`(() => { const ts = [...document.querySelectorAll('.msg time.ts')]; const msgs = document.querySelectorAll('.msg:not(.live)').length; return ts.length === msgs && ts.every(t => /\\d{1,2}[.:]\\d{2}/.test(t.innerText) && t.title.length > 10 && !isNaN(Date.parse(t.getAttribute('datetime')))); })()`));
  // 4b. Fork: salin prompt lama (bukan yang terakhir) ke textbox; riwayat tetap, varian dikirim sebagai giliran baru
  const forkBtn = (n) => `document.querySelectorAll('.msg.user .acts button[aria-label="Fork prompt"]')[${n}]`;
  ok("setiap prompt user punya ikon fork dengan tooltip", (await c.eval(`document.querySelectorAll('.msg.user .acts button[aria-label="Fork prompt"]').length`)) === 2 && await c.eval(`(() => { const b = ${forkBtn(0)}; return !!b.title && !b.innerText.trim() && !!b.querySelector('svg'); })()`));
  await type("teks yang akan ditimpa");
  await c.eval(`${forkBtn(0)}.click(); 0`); await c.sleep(300);
  ok("fork menyalin prompt lama ke textbox (menimpa isinya)", (await area()) === "Buat judul lebih besar dan tebal", await area());
  ok("fork tidak mengubah riwayat", (await count(".msg.user")) === 2 && (await count(".msg.assistant:not(.live)")) === 2);
  ok("textbox difokuskan setelah fork", await c.eval(`document.activeElement === document.querySelector('.composer textarea')`));
  await type("Buat judul lebih besar dan berwarna merah");
  await press('.composer button[aria-label="Kirim"]', 1300);
  const gf = (await calls("ai_generate")).at(-1).args;
  ok("varian dikirim sebagai giliran baru dengan seluruh riwayat", gf.prompt.endsWith("berwarna merah") && gf.history.length === 4, `${gf.history.length}`);
  ok("tiga prompt dan tiga balasan", (await count(".msg.user")) === 3 && (await count(".msg.assistant:not(.live)")) === 3);

  // 5. Batal pada giliran kedua tidak menyentuh giliran pertama
  await hold(true);
  await type("Prompt yang akan dibatalkan");
  await press('.composer button[aria-label="Kirim"]', 400);
  ok("tombol Kirim ulang disembunyikan saat sibuk", !(await c.eval(`!!${resendBtn}`)));
  await press('.msg.user .acts button[aria-label="Batalkan prompt"]');
  ok("giliran lama utuh setelah batal", (await count(".msg.user")) === 3 && (await area()) === "Prompt yang akan dibatalkan");
  await hold(false);

  ok("tanpa galat konsol", c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).length === 0, c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).slice(0, 2).join("|"));
} catch (e) { res.push("ERROR " + String(e).slice(0, 300)); } finally { console.log(res.join("\n")); c.close(); }
