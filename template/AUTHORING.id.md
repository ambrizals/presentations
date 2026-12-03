# Panduan membuat presentasi (untuk AI & manual)

Setiap presentasi adalah **satu folder** di dalam folder library yang dipilih di aplikasi:

```
nama-presentasi/
  index.html   # wajib
  meta.json    # opsional (judul, deskripsi, dll.)
  cover.png    # opsional, thumbnail
  assets/      # gambar, font, css, js lokal
```

## Aturan wajib
1. Mulai dari `template/index.html`. Pertahankan blok `ENGINE` (canvas 1920×1080, navigasi keyboard, progress).
2. Satu slide = satu `<section class="slide">` langsung di dalam `<div id="stage">`. Jangan buat slide di luar `#stage`.
3. Ukuran desain tetap **1920×1080 px**; semua ukuran dalam px, jangan pakai `vw/vh`.
4. **Harus bisa jalan offline**: tanpa CDN, tanpa Google Fonts. Simpan aset di folder yang sama dan rujuk dengan path relatif (`assets/foto.png`).
5. Warna & font diubah lewat CSS variables di `:root` (`--bg`, `--fg`, `--muted`, `--accent`, `--font`).
6. Isi `<title>` dengan judul presentasi. Jangan menangkap tombol `Escape` (dipakai aplikasi untuk keluar).
7. Jangan memakai `localStorage`, `fetch` ke jaringan, `window.open`, atau link eksternal; presentasi berjalan di iframe ber-sandbox. Untuk menyimpan data gunakan `Deck.state` (lihat di bawah).

## Agar bisa diedit visual di Studio
Pengguna mengubah presentasi dengan klik elemen (tanpa kode). Itu hanya bekerja untuk elemen yang **ada di HTML sumber**, jadi:
- Tulis teks langsung di elemen daun (`h1`, `h2`, `p`, `li`, `button`), jangan membangunnya lewat JavaScript. Elemen yang dibuat skrip (mis. hasil kuis) tetap jalan, tetapi tidak bisa diedit visual.
- Satu slide = `<section class="slide">` langsung di `#stage`. Beri `id` pada slide yang dituju `data-goto`.
- Studio visual memungkinkan orang menggeser, mengubah ukuran, dan memutar elemen dengan tangan. Hasilnya tersimpan sebagai `style` inline `position: relative; left/top`, `width/height`, `rotate`, dan `z-index` pada elemen. **Pertahankan deklarasi inline ini saat mengedit deck**, dan jangan memakai `transform` inline pada elemen ber-`data-anim` (animasi memakai `transform`; pakai `rotate`).
- Atur tampilan lewat CSS variable di `:root` (`--bg`, `--fg`, `--accent`, `--font`, ...) dan kelas; Studio mengubah variabel itu lewat pemilih tema. Pakai atribut `style` inline hanya untuk penyesuaian kecil.
- Media memakai `src` relatif ke `assets/` (`<img src="assets/foto.png">`, `<video src="assets/klip.mp4" controls>`).
- Hindari markup bertingkat yang tidak perlu; satu blok teks = satu elemen.
- Flowchart: pakai `<div data-flow style="position: relative; width: 1640px; height: 620px">` berisi satu `<svg data-flow-edges ...></svg>` dan elemen node `<div data-node="n1" data-shape="terminal|process|decision|end" style="position: absolute; left: Npx; top: Npx; width: Npx; height: Npx">Label</div>`. Gambar panah di dalam svg sebagai `<g data-from="n1" data-to="n2" data-stroke="#1f2937"><path d="..." fill="none" stroke="#1f2937" stroke-width="3"/><polygon points="..." fill="#1f2937"/></g>` (tanpa `marker`/`url()`, tanpa skrip). Id node harus unik (`n1`, `n2`, ...); Studio menghitung ulang panah saat node digeser.

## Interaktivitas (sudah ada di engine template)
| Kebutuhan | Cara |
|---|---|
| Lompat slide / menu bercabang | Beri `id` pada slide (`<section class="slide" id="kuis">`), lalu `<button class="btn" data-goto="kuis">`. Nomor juga bisa: `data-goto="3"`. |
| Elemen klik sendiri | `button`, `a`, `input`, `select`, `label`, `video`, `audio`, atau elemen ber-atribut `data-interactive` **tidak** memajukan slide saat diklik. Pasang `addEventListener('click', …)` seperti biasa. |
| Animasi masuk | `data-anim="fade\|fade-up\|zoom\|slide-left"`, jeda dengan `style="--delay:.3s"`. Animasi diulang tiap slide ditampilkan. |
| Video/audio lokal | `<video src="assets/clip.mp4" controls>`; tambah `data-autoplay` agar otomatis diputar saat slide tampil. Otomatis dihentikan saat slide ditinggalkan. |
| Hook kode sendiri | `Deck.on(function (d) { /* d.index, d.id, d.slide */ })` atau event `slidechange` / `deckready` pada `document`. API lain: `Deck.next()`, `Deck.prev()`, `Deck.goto(idOrNumber)`, `Deck.current`. |

### Menyimpan data (skor kuis, pilihan user)
```js
Deck.state.get('kuis1');          // baca (sinkron; nilai awal undefined)
Deck.state.set('kuis1', '42');    // simpan (nilai harus JSON-serializable)
Deck.state.ready.then(render);   // data tersimpan baru tersedia setelah promise ini selesai
```
- Data disimpan per presentasi oleh aplikasi dan bertahan antar sesi. Tombol **Reset data** di layar presentasi menghapusnya.
- **Baca state hanya di dalam `Deck.state.ready.then(...)`**, bukan saat script pertama kali dijalankan. (Jangan andalkan event `deckready`: bisa terlewat bila script Anda terpasang setelah engine.)
- Batas total ±1 MB per presentasi. Jangan simpan data besar (gambar/base64).
- Di browser biasa (tanpa aplikasi) state hanya disimpan di memori, jadi file tetap bisa dites di browser.
- Lihat contoh lengkap di `examples/interaktif/index.html`.

## meta.json (semua field opsional)
```json
{ "title": "…", "description": "…", "author": "…", "date": "YYYY-MM-DD", "thumbnail": "cover.png" }
```
Tanpa `title`, aplikasi memakai `<title>` di HTML, lalu nama folder.

## Navigasi saat tampil
`→ ↓ Space Enter PageDown` maju · `← ↑ Backspace PageUp` mundur · `Home/End` awal/akhir · klik layar (sepertiga kiri = mundur) · `Esc` kembali ke daftar.

## Prompt contoh untuk AI
> Buat presentasi tentang "<topik>" sebanyak <N> slide dengan bahasa <bahasa>. Ikuti `AUTHORING.md` dan mulai dari `template/index.html`. Gunakan `data-goto` dan `Deck.state` bila perlu interaksi. Keluarkan file `index.html` dan `meta.json` (tanpa dependensi eksternal).
