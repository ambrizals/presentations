// Skenario e2e. Jalankan lewat `pnpm test:e2e`, atau dengan server + `pnpm dev` aktif: node tests/e2e/scenario-threads.mjs
import { launch, MOCK } from "./cdp.mjs";
import { dir, api, deckFile } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const q = (sel) => c.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
const text = (sel) => c.eval(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`);
const count = (sel) => c.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const calls = (cmd) => c.eval(`JSON.stringify(window.__calls.filter(x => x.cmd === ${JSON.stringify(cmd)}))`).then(JSON.parse);
async function send(t) {
  await c.eval(`(() => { const ta=document.querySelector('.composer textarea'); ta.value=${JSON.stringify(t)}; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await c.sleep(100);
  await c.eval(`document.querySelector('.composer button[aria-label="Kirim"]').click()`);
  await c.sleep(1300);
}
const openMeter = async () => { await c.eval(`document.querySelector('.meter').click()`); await c.sleep(300); };
try {
  await api("__reset");
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(1200); await c.eval(`localStorage.clear()`); await c.send("Page.reload"); await c.sleep(3500);

  ok("thread pertama dibuat otomatis", (await text(".threadwrap .trigger")) === "Percakapan baru", await text(".threadwrap .trigger"));
  ok("gear dan Bersihkan tidak ada di header chat", !(await c.eval(`[...document.querySelectorAll('.chathead button')].some(b => b.innerText.includes('Bersihkan') || b.innerText.includes('⚙'))`)));
  ok("meter tersembunyi saat kosong", !(await q(".meter")));

  await send("Buat presentasi tentang tata surya");
  ok("judul thread dari pesan pertama", (await text(".threadwrap .trigger")).startsWith("Buat presentasi tentang tata surya"), await text(".threadwrap .trigger"));
  ok("pesan user + jawaban tampil", (await count(".msg.user")) === 1 && (await count(".msg.assistant:not(.live)")) === 1);
  ok("meter muncul setelah ada pesan", await q(".meter"));
  const g1 = (await calls("ai_generate"))[0].args;
  ok("giliran 1: riwayat kosong, tanpa ringkasan", g1.history.length === 0 && g1.summary === null, JSON.stringify(g1.history));

  for (const t of ["Tambah slide kuis", "Ganti warna jadi ceria", "Perbesar huruf judul"]) await send(t);
  const g4 = (await calls("ai_generate")).at(-1).args;
  ok("giliran 4: riwayat berisi 6 pesan sebelumnya", g4.history.length === 6, g4.history.length);
  await c.shot(dir + "/threads-1.png");

  // Compact manual
  await openMeter();
  const info = await text(".pop");
  ok("popover meter menampilkan token & tombol", info.toLowerCase().includes("konteks percakapan") && info.includes("Padatkan sekarang"), info.slice(0, 80));
  await c.eval(`[...document.querySelectorAll('.pop button')].find(b => b.innerText.includes('Padatkan')).click()`); await c.sleep(1200);
  ok("ai_compact dipanggil dengan pesan lama (8-4=4)", (await calls("ai_compact")).length === 1 && (await calls("ai_compact"))[0].args.messages.length === 4, JSON.stringify((await calls("ai_compact")).map((x) => x.args.messages?.length)));
  ok("pemisah 'Konteks dipadatkan' muncul", await q(".divider"));
  ok("4 pesan lama diberi tanda diringkas", (await count(".msg.summarized")) === 4, await count(".msg.summarized"));
  await c.eval(`document.querySelector('.divider summary').click()`); await c.sleep(200);
  ok("ringkasan bisa dibuka", (await text(".sumtext")).includes("ringkasan uji"));
  await c.shot(dir + "/threads-2.png");

  await send("Lanjutkan dengan slide penutup");
  const g5 = (await calls("ai_generate")).at(-1).args;
  ok("setelah compact: hanya 4 pesan terbaru + ringkasan terkirim", g5.history.length === 4 && /ringkasan uji/.test(g5.summary ?? ""), `${g5.history.length} / ${g5.summary}`);

  // Batalkan
  await c.eval(`document.querySelector('.divider details > button').click()`); await c.sleep(300);
  ok("Batalkan pemadatan menghapus pemisah", !(await q(".divider")) && (await count(".msg.summarized")) === 0);
  await send("Pesan setelah batal");
  const g6 = (await calls("ai_generate")).at(-1).args;
  ok("setelah batal: semua riwayat kembali & tanpa ringkasan", g6.history.length === 10 && g6.summary === null, `${g6.history.length} / ${g6.summary}`);

  // Thread: baru, pindah, rename, hapus
  await c.eval(`document.querySelector('.newchat').click()`); await c.sleep(600);
  ok("chat baru: kosong & judul default", (await count(".msg")) === 0 && (await text(".threadwrap .trigger")) === "Percakapan baru");
  await send("Pertanyaan di thread kedua");
  const g7 = (await calls("ai_generate")).at(-1).args;
  ok("thread kedua tidak membawa konteks thread pertama", g7.history.length === 0 && g7.summary === null);
  await c.eval(`document.querySelector('.threadwrap .trigger').click()`); await c.sleep(300);
  ok("daftar thread berisi 2 sesi", (await count(".pop li")) === 2, await count(".pop li"));
  await c.shot(dir + "/threads-3.png");
  await c.eval(`[...document.querySelectorAll('.pop li')].find(li => li.innerText.includes('tata surya')).click()`); await c.sleep(600);
  ok("pindah ke thread pertama memulihkan pesannya", (await count(".msg.user")) === 6, await count(".msg.user"));
  await c.eval(`document.querySelector('.threadwrap .trigger').click()`); await c.sleep(300);
  await c.eval(`[...document.querySelectorAll('.pop li')].find(li => li.innerText.includes('thread kedua')).querySelector('button[aria-label="Ganti nama"]').click()`); await c.sleep(200);
  await c.eval(`(() => { const i=document.querySelector('.pop input.rename'); i.value='Tema ceria'; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); })()`); await c.sleep(500);
  ok("rename thread tidak aktif tersimpan", (await text(".pop")).includes("Tema ceria"), await text(".pop"));
  await c.eval(`[...document.querySelectorAll('.pop li')].find(li => li.innerText.includes('Tema ceria')).querySelector('button[aria-label="Hapus percakapan"]').click()`); await c.sleep(800);
  await c.eval(`document.querySelector('.threadwrap .trigger').click()`); await c.sleep(300);
  ok("hapus thread (konfirmasi diterima) menyisakan 1", (await count(".pop li")) === 1, await count(".pop li"));
  await c.eval(`document.body.click()`);

  // Persist: muat ulang halaman
  await c.send("Page.reload"); await c.sleep(3500);
  ok("thread & pesan bertahan setelah reload", (await count(".msg.user")) === 6, await count(".msg.user"));

  // Compact otomatis
  await api("__set", { key: "failCompact", value: false });
  const before = (await calls("ai_compact")).length;
  const big = "kata ".repeat(18000); // ~90k karakter = ~22k token
  await send(big);
  await send("pesan berikutnya setelah panjang");
  const after = await calls("ai_compact");
  ok("pemadatan otomatis berjalan sebelum kirim bila melewati 90% anggaran", after.length === 1 || after.length > before, `compact calls total=${after.length}`);
  ok("ringkasan otomatis ditandai di thread", await q(".divider"));

  // Gagal compact: fallback
  await api("__set", { key: "failCompact", value: true });
  await c.eval(`document.querySelector('.divider details > button')?.click()`); await c.sleep(300);
  await send(big);
  await send("kirim lagi saat compact gagal");
  ok("compact gagal: muncul catatan, pengiriman tetap berjalan", (await q(".notice")) && (await calls("ai_generate")).at(-1).args.prompt.includes("compact gagal"), await text(".notice"));
  ok("tanpa galat konsol", c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).length === 0, c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn")).slice(0, 2).join("|"));
} catch (e) { res.push("ERROR " + String(e).slice(0, 300)); } finally { console.log(res.join("\n")); c.close(); }
