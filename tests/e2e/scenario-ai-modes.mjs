// Skenario e2e: mode AI (Ask, Edit, custom) dengan izin, diatur di modal pengaturan. `pnpm test:e2e ai-modes`
import { launch, MOCK } from "./cdp.mjs";
import { dir, api } from "./helpers.mjs";
const c = await launch({ width: 1440, height: 860 });
const res = [];
const ok = (n, cond, x = "") => res.push((cond ? "PASS " : "FAIL ") + n + (cond ? "" : " :: " + x));
const q = (sel) => c.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
const count = (sel) => c.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const calls = (cmd) => c.eval(`JSON.stringify(window.__calls.filter(x => x.cmd === ${JSON.stringify(cmd)}))`).then(JSON.parse);
const text = (sel) => c.eval(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`);
const type = async (t) => {
  await c.eval(`(() => { const ta=document.querySelector('.composer textarea'); ta.value=${JSON.stringify(t)}; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await c.sleep(100);
};
const setField = (sel, v) => c.eval(`(() => { const el=document.querySelector(${JSON.stringify(sel)}); el.value=${JSON.stringify(v)}; el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
const clickText = (scope, label) => c.eval(`[...document.querySelectorAll(${JSON.stringify(scope)})].find(b => b.innerText.trim() === ${JSON.stringify(label)})?.click(); 0`);
const openModes = async () => {
  await c.eval(`document.querySelector('.titlebar button[aria-label="Pengaturan"]').click(); 0`); await c.sleep(700);
  await clickText(".settings .rail button", "Mode AI"); await c.sleep(600);
};
try {
  await api("__reset"); await api("__reset_prefs"); await api("app_set_language", { language: "id" });
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK });
  await c.send("Page.navigate", { url: "http://localhost:1420/#/studio/belajar-variabel" });
  await c.sleep(1200); await c.eval(`localStorage.clear()`); await c.send("Page.reload"); await c.sleep(3500);

  // 1. Tab Mode AI memuat mode bawaan (hanya baca)
  await openModes();
  ok("tab Mode AI ada dan terbuka", (await text(".settings .rail button.on")) === "Mode AI");
  ok("mode bawaan Tanya dan Ubah tampil", (await count(".settings .mode")) === 2 && (await text(".settings .modes")).includes("Tanya") && (await text(".settings .modes")).includes("Ubah"));
  ok("mode bawaan tidak punya tombol hapus", (await count(".settings .mode button")) === 0);

  // 2. Buat mode custom dengan izin hanya file aset
  await clickText(".settings button", "Mode baru"); await c.sleep(300);
  ok("form mode baru terbuka", await q(".settings .form"));
  ok("Simpan nonaktif tanpa nama", await c.eval(`document.querySelector('.settings .form button[type=submit]').disabled`));
  await setField('.settings .form input[type="text"]', "Hanya CSS"); await c.sleep(100);
  await c.eval(`document.querySelectorAll('.settings .form fieldset input')[0].click(); 0`); // matikan "Ubah slide"
  await c.sleep(100);
  await c.eval(`document.querySelectorAll('.settings .form fieldset input')[3].click(); 0`); // nyalakan "Tinjau sebelum diterapkan"
  await c.sleep(100);
  await setField(".settings .form textarea", "Selalu pakai warna biru.");
  await c.shot(dir + "/ai-modes-form.png");
  await c.eval(`document.querySelector('.settings .form button[type=submit]').click(); 0`); await c.sleep(600);
  const saved = await calls("ai_modes_set");
  const m = saved.at(-1)?.args.custom?.[0];
  ok("ai_modes_set dipanggil dengan izin yang dipilih", !!m && m.name === "Hanya CSS" && m.permissions.edit_slides === false && m.permissions.write_assets === true && m.permissions.review_first === true && m.instructions === "Selalu pakai warna biru.", JSON.stringify(saved.at(-1)));
  ok("form tertutup dan mode custom tampil di daftar", !(await q(".settings .form")) && (await text(".settings .modes")).includes("Hanya CSS"));
  ok("ringkasan izin tampil", (await text(".settings .modes")).includes("File aset") && (await text(".settings .modes")).includes("Tinjau dulu"));

  // 3. Mode custom tampil di pemilih chat dan dikirim sebagai id
  await c.key("Escape"); await c.sleep(300);
  await c.eval(`document.querySelector('.composer .actions button').click(); 0`); await c.sleep(300);
  const options = await c.eval(`[...document.querySelectorAll('[role=option], .menu button, [role=menuitem]')].map(o => o.innerText).join('|')`);
  ok("pemilih mode memuat mode custom", options.includes("Hanya CSS"), options);
  await c.eval(`[...document.querySelectorAll('[role=option], .menu button, [role=menuitem]')].find(o => o.innerText.includes('Hanya CSS'))?.click(); 0`); await c.sleep(300);
  await c.eval(`window.__mock.done = { html: '<html><body><section class="slide">x</section></body></html>', assets: ['assets/tema.css'], applied: false }; 0`);
  await type("Buat tema biru");
  await c.eval(`document.querySelector('.composer button[aria-label="Kirim"]').click(); 0`); await c.sleep(1300);
  const g = await calls("ai_generate");
  ok("ai_generate membawa id mode custom", g.at(-1)?.args.mode === m.id, `${g.at(-1)?.args.mode} vs ${m?.id}`);

  // 4. Balasan ditahan: kartu tinjauan dengan Terapkan/Tolak
  ok("kartu tinjauan tampil", await q(".msg .pending"), "pending");
  const card = await text(".msg .pending");
  ok("kartu menjelaskan apa yang akan berubah", card.includes("slide") && card.includes("assets/tema.css"), card);
  ok("ada tombol Terapkan dan Tolak", (await text(".msg .pendacts")).includes("Terapkan") && (await text(".msg .pendacts")).includes("Tolak"));
  await c.shot(dir + "/ai-modes-pending.png");
  await clickText(".msg .pendacts button", "Tolak"); await c.sleep(500);
  ok("Tolak memanggil ai_discard_pending dan tidak menerapkan", (await calls("ai_discard_pending")).length === 1 && (await calls("ai_apply_pending")).length === 0);
  ok("status Ditolak tampil dan tombol hilang", (await text(".msg .pending")).includes("Ditolak") && !(await q(".msg .pendacts")));

  await type("Coba lagi");
  await c.eval(`document.querySelector('.composer button[aria-label="Kirim"]').click(); 0`); await c.sleep(1300);
  await clickText(".msg:last-of-type .pendacts button, .msg .pendacts button", "Terapkan"); await c.sleep(600);
  ok("Terapkan memanggil ai_apply_pending", (await calls("ai_apply_pending")).length === 1);
  ok("status Sudah diterapkan tampil", (await c.eval(`[...document.querySelectorAll('.msg .pending')].at(-1).innerText`)).includes("Sudah diterapkan"));

  // 5. Mode yang dihapus: pilihan kembali ke Ubah
  await c.eval(`window.__mock.done = null; 0`);
  await openModes();
  await clickText(".settings .mode button", "Hapus"); await c.sleep(600);
  ok("hapus mode meminta konfirmasi lalu menyimpan daftar kosong", (await calls("ai_modes_set")).at(-1)?.args.custom.length === 0);
  ok("mode custom hilang dari daftar", !(await text(".settings .modes")).includes("Hanya CSS"));
  await c.key("Escape"); await c.sleep(300);
  ok("pilihan chat jatuh ke Ubah", (await text(".composer .actions button")).includes("Ubah"), await text(".composer .actions button"));

  const errs = c.logs.filter((l) => l.startsWith("[exception]") || l.includes("Vue warn"));
  ok("tanpa galat konsol", errs.length === 0, errs.slice(0, 2).join("|"));
} catch (e) { res.push('ERROR ' + String(e).slice(0, 300)); } finally { console.log(res.join("\n")); c.close(); }
