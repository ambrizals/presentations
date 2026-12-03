//! Operasi file untuk satu presentasi (folder di dalam library): baca, tulis atomik,
//! snapshot riwayat, aset dari AI, buat baru, hapus.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const TEMPLATE_HTML: &str = include_str!("../../template/index.html");
pub const TEMPLATE_META: &str = include_str!("../../template/meta.json");
/// Terjemahan teks placeholder template: `{ "<bahasa>": { "<teks Inggris di template>": "<teks terjemahan>" } }`.
pub const TEMPLATE_STRINGS: &str = include_str!("../../template/strings.json");

const HISTORY_DIR: &str = ".studio/history";
const HISTORY_KEEP: usize = 30;
/// Autosave manual beruntun dalam jendela ini tidak membuat snapshot baru.
const MANUAL_SNAPSHOT_GAP_MS: u128 = 30_000;
const MAX_HTML_BYTES: usize = 2_000_000;
const MAX_ASSET_BYTES: usize = 200_000;
const ASSET_EXTS: [&str; 5] = ["svg", "css", "js", "json", "txt"];

#[derive(Debug, Serialize)]
pub struct DeckData {
    pub html: String,
    pub meta: String,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Snapshot {
    pub name: String,
    pub source: String,
    pub ts: u64,
}

#[derive(Debug, Deserialize, PartialEq)]
pub struct AssetFile {
    pub path: String,
    pub content: String,
}

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

/// id harus satu komponen nama folder biasa (bukan tersembunyi, bukan path).
pub fn validate_id(id: &str) -> AppResult<()> {
    let mut comps = Path::new(id).components();
    let ok = matches!(comps.next(), Some(Component::Normal(_))) && comps.next().is_none();
    if !ok || id.starts_with('.') || id.contains(['/', '\\', '\0']) || id.len() > 255 {
        return Err(AppError::new("deck.invalid_id"));
    }
    Ok(())
}

/// Folder deck yang sudah dikanonikalkan dan dipastikan berada di dalam `root`.
pub fn deck_dir(root: &Path, id: &str) -> AppResult<PathBuf> {
    validate_id(id)?;
    let root = root.canonicalize().map_err(|_| AppError::new("library.missing"))?;
    let dir = root.join(id).canonicalize().map_err(|_| AppError::new("deck.not_found"))?;
    if !dir.starts_with(&root) || !dir.is_dir() {
        return Err(AppError::new("deck.not_found"));
    }
    Ok(dir)
}

pub fn slugify(title: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in title.trim().chars() {
        if c.is_alphanumeric() {
            out.extend(c.to_lowercase());
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let out = out.trim_matches('-').to_string();
    let out: String = out.chars().take(60).collect();
    if out.is_empty() { "presentasi".into() } else { out }
}

fn unique_id(root: &Path, title: &str) -> String {
    let base = slugify(title);
    if !root.join(&base).exists() {
        return base;
    }
    (2..)
        .map(|n| format!("{base}-{n}"))
        .find(|c| !root.join(c).exists())
        .unwrap()
}

fn atomic_write(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let tmp = path.with_extension("tmp-write");
    let res = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res.map_err(|e| AppError::new("io.write_failed").with("detail", e))
}

/// Pasangan (teks Inggris di template -> terjemahan) untuk `lang`. Bahasa Inggris/tak dikenal = kosong (tanpa penggantian).
fn placeholder_table(lang: &str) -> Vec<(String, String)> {
    let all: serde_json::Value = serde_json::from_str(TEMPLATE_STRINGS).unwrap_or_default();
    let mut list: Vec<(String, String)> = all
        .get(lang)
        .and_then(|m| m.as_object())
        .map(|m| m.iter().filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string()))).collect())
        .unwrap_or_default();
    list.sort_by(|a, b| b.0.len().cmp(&a.0.len())); // yang panjang dulu agar tidak saling menimpa
    list
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// Ganti placeholder di teks HTML template dengan terjemahan `lang` (hasil di-escape).
pub fn localize_html(html: &str, lang: &str) -> String {
    placeholder_table(lang).into_iter().fold(html.to_string(), |acc, (k, v)| acc.replace(&k, &escape_html(&v)))
}

fn localize_meta(lang: &str) -> serde_json::Value {
    let mut meta: serde_json::Value = serde_json::from_str(TEMPLATE_META).unwrap_or_else(|_| serde_json::json!({}));
    let table = placeholder_table(lang);
    if let Some(obj) = meta.as_object_mut() {
        for v in obj.values_mut() {
            if let Some(text) = v.as_str() {
                if let Some((_, tr)) = table.iter().find(|(k, _)| k == text) {
                    *v = serde_json::Value::String(tr.clone());
                }
            }
        }
    }
    meta
}

pub fn create(root: &Path, title: &str, lang: &str) -> AppResult<String> {
    let title = title.trim();
    if title.is_empty() || title.len() > 200 {
        return Err(AppError::new("deck.title_empty"));
    }
    if !root.is_dir() {
        return Err(AppError::new("library.missing"));
    }
    let id = unique_id(root, title);
    let dir = root.join(&id);
    fs::create_dir_all(dir.join("assets")).map_err(AppError::io)?;
    let escaped = title.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    let html = replace_title(&localize_html(TEMPLATE_HTML, lang), &escaped);
    atomic_write(&dir.join("index.html"), html.as_bytes())?;
    let mut meta = localize_meta(lang);
    meta["title"] = serde_json::Value::String(title.to_string());
    atomic_write(&dir.join("meta.json"), serde_json::to_string_pretty(&meta).unwrap().as_bytes())?;
    Ok(id)
}

fn replace_title(html: &str, title: &str) -> String {
    let lower = html.to_ascii_lowercase();
    if let (Some(s), Some(e)) = (lower.find("<title>"), lower.find("</title>")) {
        if s + 7 <= e {
            return format!("{}{}{}", &html[..s + 7], title, &html[e..]);
        }
    }
    html.to_string()
}

pub fn read(root: &Path, id: &str) -> AppResult<DeckData> {
    let dir = deck_dir(root, id)?;
    let html = fs::read_to_string(dir.join("index.html")).map_err(|_| AppError::new("deck.index_missing"))?;
    let meta = fs::read_to_string(dir.join("meta.json")).unwrap_or_else(|_| "{}".into());
    Ok(DeckData { html, meta })
}

fn parse_snapshot(name: &str) -> Option<Snapshot> {
    let stem = name.strip_suffix(".html")?;
    let (ts, source) = stem.split_once('-')?;
    Some(Snapshot { name: name.to_string(), source: source.to_string(), ts: ts.parse().ok()? })
}

/// Riwayat terbaru lebih dulu.
pub fn history(root: &Path, id: &str) -> AppResult<Vec<Snapshot>> {
    let dir = deck_dir(root, id)?.join(HISTORY_DIR);
    let mut list: Vec<Snapshot> = match fs::read_dir(&dir) {
        Ok(rd) => rd
            .filter_map(|e| e.ok())
            .filter_map(|e| parse_snapshot(&e.file_name().to_string_lossy()))
            .collect(),
        Err(_) => Vec::new(),
    };
    list.sort_by(|a, b| b.ts.cmp(&a.ts).then_with(|| b.name.cmp(&a.name)));
    Ok(list)
}

fn snapshot(dir: &Path, source: &str, current: &str) -> AppResult<()> {
    let hist = dir.join(HISTORY_DIR);
    fs::create_dir_all(&hist).map_err(AppError::io)?;
    let now = now_ms();
    if source == "manual" {
        let newest = history_in(&hist).into_iter().next();
        if newest.is_some_and(|s| now.saturating_sub(s.ts as u128) < MANUAL_SNAPSHOT_GAP_MS) {
            return Ok(());
        }
    }
    atomic_write(&hist.join(format!("{now}-{source}.html")), current.as_bytes())?;
    let all = history_in(&hist);
    for old in all.into_iter().skip(HISTORY_KEEP) {
        let _ = fs::remove_file(hist.join(old.name));
    }
    Ok(())
}

fn history_in(hist: &Path) -> Vec<Snapshot> {
    let mut list: Vec<Snapshot> = fs::read_dir(hist)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter_map(|e| parse_snapshot(&e.file_name().to_string_lossy()))
                .collect()
        })
        .unwrap_or_default();
    list.sort_by(|a, b| b.ts.cmp(&a.ts).then_with(|| b.name.cmp(&a.name)));
    list
}

fn clean_source(source: &str) -> AppResult<&str> {
    match source {
        "ai" | "manual" | "restore" => Ok(source),
        _ => Err(AppError::new("deck.invalid_source")),
    }
}

/// Tulis `index.html`. Isi sebelumnya disnapshot (kecuali tidak berubah).
pub fn write(root: &Path, id: &str, html: &str, source: &str) -> AppResult<()> {
    let source = clean_source(source)?;
    if html.len() > MAX_HTML_BYTES {
        return Err(AppError::new("deck.too_large"));
    }
    let dir = deck_dir(root, id)?;
    let index = dir.join("index.html");
    if let Ok(current) = fs::read_to_string(&index) {
        if current == html {
            return Ok(());
        }
        snapshot(&dir, source, &current)?;
    }
    atomic_write(&index, html.as_bytes())
}

pub fn restore(root: &Path, id: &str, name: &str) -> AppResult<String> {
    if parse_snapshot(name).is_none() || name.contains(['/', '\\']) {
        return Err(AppError::new("deck.snapshot_invalid"));
    }
    let dir = deck_dir(root, id)?;
    let html = fs::read_to_string(dir.join(HISTORY_DIR).join(name)).map_err(|_| AppError::new("deck.snapshot_missing"))?;
    write(root, id, &html, "restore")?;
    Ok(html)
}

pub fn update_meta(root: &Path, id: &str, meta: &str) -> AppResult<()> {
    serde_json::from_str::<serde_json::Value>(meta).map_err(|e| AppError::new("deck.meta_invalid").with("detail", e))?;
    let dir = deck_dir(root, id)?;
    atomic_write(&dir.join("meta.json"), meta.as_bytes())
}

/// Simpan aset dari AI. Hanya `assets/<...>` dengan ekstensi allowlist dan ukuran terbatas.
pub fn write_assets(root: &Path, id: &str, files: &[AssetFile]) -> AppResult<Vec<String>> {
    let dir = deck_dir(root, id)?;
    let mut written = Vec::new();
    for f in files {
        let rel = Path::new(&f.path);
        let comps: Vec<_> = rel.components().collect();
        let normal = !comps.is_empty() && comps.iter().all(|c| matches!(c, Component::Normal(_)));
        let in_assets = comps.first().is_some_and(|c| c.as_os_str() == "assets") && comps.len() >= 2;
        let ext_ok = rel
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| ASSET_EXTS.contains(&e.to_ascii_lowercase().as_str()));
        if !normal || !in_assets || !ext_ok || f.path.contains(['\\', '\0']) {
            return Err(AppError::new("deck.asset_rejected").with("path", &f.path));
        }
        if f.content.len() > MAX_ASSET_BYTES {
            return Err(AppError::new("deck.asset_too_large").with("path", &f.path));
        }
        let target = dir.join(rel);
        let parent = target.parent().ok_or_else(|| AppError::new("deck.asset_invalid"))?;
        fs::create_dir_all(parent).map_err(AppError::io)?;
        let parent_real = parent.canonicalize().map_err(AppError::io)?;
        if !parent_real.starts_with(&dir) {
            return Err(AppError::new("deck.asset_rejected").with("path", &f.path));
        }
        let target = parent_real.join(target.file_name().ok_or_else(|| AppError::new("deck.asset_invalid"))?);
        if target.is_symlink() {
            return Err(AppError::new("deck.asset_rejected").with("path", &f.path));
        }
        atomic_write(&target, f.content.as_bytes())?;
        written.push(f.path.clone());
    }
    Ok(written)
}

const MEDIA_EXTS: [&str; 12] = ["png", "jpg", "jpeg", "gif", "webp", "svg", "mp4", "webm", "mp3", "wav", "ogg", "m4a"];
const MAX_MEDIA_BYTES: u64 = 50_000_000;

fn sanitize_stem(stem: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in stem.chars() {
        if c.is_ascii_alphanumeric() || c == '_' {
            out.push(c.to_ascii_lowercase());
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let out: String = out.trim_matches('-').chars().take(40).collect();
    if out.is_empty() { "media".into() } else { out }
}

/// Salin berkas media pilihan pengguna ke `assets/` presentasi. Mengembalikan path relatif (`assets/<nama>`).
pub fn import_asset(root: &Path, id: &str, source: &Path) -> AppResult<String> {
    import_asset_limited(root, id, source, MAX_MEDIA_BYTES)
}

fn import_asset_limited(root: &Path, id: &str, source: &Path, limit: u64) -> AppResult<String> {
    let dir = deck_dir(root, id)?;
    let meta = fs::symlink_metadata(source).map_err(|_| AppError::new("media.not_found"))?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(AppError::new("media.not_regular"));
    }
    if meta.len() > limit {
        return Err(AppError::new("media.too_large").with("max_mb", limit / 1_000_000));
    }
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .filter(|e| MEDIA_EXTS.contains(&e.as_str()))
        .ok_or_else(|| AppError::new("media.unsupported").with("allowed", MEDIA_EXTS.join(", ")))?;

    let assets = dir.join("assets");
    fs::create_dir_all(&assets).map_err(AppError::io)?;
    let assets_real = assets.canonicalize().map_err(AppError::io)?;
    if !assets_real.starts_with(&dir) {
        return Err(AppError::new("media.assets_invalid"));
    }
    let stem = sanitize_stem(&source.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
    let mut name = format!("{stem}.{ext}");
    let mut n = 2;
    while assets_real.join(&name).exists() {
        name = format!("{stem}-{n}.{ext}");
        n += 1;
    }
    let target = assets_real.join(&name);
    let tmp = assets_real.join(format!(".{name}.tmp-write"));
    let res = fs::copy(source, &tmp).and_then(|_| fs::rename(&tmp, &target));
    if let Err(e) = res {
        let _ = fs::remove_file(&tmp);
        return Err(AppError::new("media.copy_failed").with("detail", e));
    }
    Ok(format!("assets/{name}"))
}

const CHAT_FILE: &str = ".studio/chat.json";
const THREADS_DIR: &str = ".studio/threads";
const MAX_THREAD_BYTES: usize = 1_000_000;

/// Chat lama (satu berkas per deck). Hanya dibaca untuk migrasi ke thread; `None` bila tidak ada/kosong.
pub fn chat_load(root: &Path, id: &str) -> AppResult<Option<String>> {
    let dir = deck_dir(root, id)?;
    let text = fs::read_to_string(dir.join(CHAT_FILE)).ok();
    Ok(text.filter(|t| t.trim().len() > 2))
}

/// Pensiunkan chat lama setelah berhasil dimigrasikan (diganti nama, tidak dihapus).
pub fn chat_retire_legacy(root: &Path, id: &str) -> AppResult<()> {
    let dir = deck_dir(root, id)?;
    let from = dir.join(CHAT_FILE);
    if from.is_file() {
        fs::rename(&from, dir.join(".studio/chat.json.migrated")).map_err(AppError::io)?;
    }
    Ok(())
}

pub fn valid_thread_id(t: &str) -> bool {
    !t.is_empty() && t.len() <= 64 && t.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_'))
}

/// Folder thread di dalam deck. Menolak jika `.studio/threads` ternyata symlink keluar deck.
fn threads_dir(root: &Path, id: &str, create: bool) -> AppResult<PathBuf> {
    let dir = deck_dir(root, id)?;
    let td = dir.join(THREADS_DIR);
    if create {
        fs::create_dir_all(&td).map_err(AppError::io)?;
    }
    match td.canonicalize() {
        Ok(real) if real.starts_with(&dir) => Ok(real),
        Ok(_) => Err(AppError::new("thread.folder_invalid")),
        Err(_) => Ok(td), // belum ada: pembacaan akan mengembalikan kosong
    }
}

/// `index = true` untuk indeks thread, `false` untuk satu thread; hanya memengaruhi kode galatnya.
fn require_object(json: &str, index: bool) -> AppResult<()> {
    if json.len() > MAX_THREAD_BYTES {
        return Err(AppError::new(if index { "thread.index_too_large" } else { "thread.too_large" }));
    }
    match serde_json::from_str::<serde_json::Value>(json) {
        Ok(v) if v.is_object() => Ok(()),
        _ => Err(AppError::new(if index { "thread.index_invalid" } else { "thread.invalid" })),
    }
}

fn read_opt(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok()
}

pub fn thread_index_load(root: &Path, id: &str) -> AppResult<Option<String>> {
    Ok(read_opt(&threads_dir(root, id, false)?.join("index.json")))
}

pub fn thread_index_save(root: &Path, id: &str, json: &str) -> AppResult<()> {
    require_object(json, true)?;
    atomic_write(&threads_dir(root, id, true)?.join("index.json"), json.as_bytes())
}

pub fn thread_load(root: &Path, id: &str, tid: &str) -> AppResult<Option<String>> {
    if !valid_thread_id(tid) {
        return Err(AppError::new("thread.invalid_id"));
    }
    Ok(read_opt(&threads_dir(root, id, false)?.join(format!("{tid}.json"))))
}

pub fn thread_save(root: &Path, id: &str, tid: &str, json: &str) -> AppResult<()> {
    if !valid_thread_id(tid) {
        return Err(AppError::new("thread.invalid_id"));
    }
    require_object(json, false)?;
    atomic_write(&threads_dir(root, id, true)?.join(format!("{tid}.json")), json.as_bytes())
}

pub fn thread_delete(root: &Path, id: &str, tid: &str) -> AppResult<()> {
    if !valid_thread_id(tid) {
        return Err(AppError::new("thread.invalid_id"));
    }
    let file = threads_dir(root, id, false)?.join(format!("{tid}.json"));
    match fs::remove_file(file) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(AppError::new("io.delete_failed").with("detail", e)),
    }
}

pub fn delete(root: &Path, id: &str) -> AppResult<()> {
    let dir = deck_dir(root, id)?;
    // Hanya folder yang memang presentasi.
    if !dir.join("index.html").is_file() {
        return Err(AppError::new("deck.not_a_deck"));
    }
    fs::remove_dir_all(dir).map_err(|e| AppError::new("io.delete_failed").with("detail", e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn deck(root: &Path) -> String {
        create(root, "Tata Surya!", "en").unwrap()
    }

    #[test]
    fn id_validation_rejects_paths_and_hidden() {
        for bad in ["", "..", ".", "a/b", "../x", ".studio", "a\\b", "/abs"] {
            assert!(validate_id(bad).is_err(), "{bad}");
        }
        assert!(validate_id("tata-surya").is_ok());
    }

    #[test]
    fn slug_and_unique_ids() {
        assert_eq!(slugify("  Tata Surya & Planet! "), "tata-surya-planet");
        assert_eq!(slugify("!!!"), "presentasi");
        let root = tempdir().unwrap();
        assert_eq!(create(root.path(), "Halo", "en").unwrap(), "halo");
        assert_eq!(create(root.path(), "Halo", "en").unwrap(), "halo-2");
        assert_eq!(create(root.path(), "Halo", "en").unwrap(), "halo-3");
    }

    #[test]
    fn create_localizes_placeholders_and_falls_back_to_english() {
        let root = tempdir().unwrap();
        let id_deck = create(root.path(), "Halo", "id").unwrap();
        let d = read(root.path(), &id_deck).unwrap();
        assert!(d.html.contains("Poin Utama") && d.html.contains("Terima Kasih") && !d.html.contains("Key Points"));
        assert!(d.meta.contains("Nama Anda") && d.meta.contains("Halo"));
        let en = read(root.path(), &create(root.path(), "Hello", "en").unwrap()).unwrap();
        assert!(en.html.contains("Key Points") && en.meta.contains("Your name"));
        let fr = read(root.path(), &create(root.path(), "Salut", "fr").unwrap()).unwrap();
        assert!(fr.html.contains("Key Points"), "bahasa tak dikenal memakai Inggris");
    }

    #[test]
    fn every_translated_placeholder_exists_in_the_template() {
        let all: serde_json::Value = serde_json::from_str(TEMPLATE_STRINGS).unwrap();
        for (lang, table) in all.as_object().unwrap() {
            for key in table.as_object().unwrap().keys() {
                assert!(TEMPLATE_HTML.contains(key.as_str()) || TEMPLATE_META.contains(key.as_str()), "{lang}: placeholder hilang dari template: {key}");
            }
        }
    }

    #[test]
    fn localized_text_is_escaped_in_html() {
        let html = localize_html("<p>Questions?</p>", "id");
        assert_eq!(html, "<p>Pertanyaan?</p>");
        assert_eq!(escape_html("a<b>&c"), "a&lt;b&gt;&amp;c");
    }

    #[test]
    fn create_uses_template_with_title() {
        let root = tempdir().unwrap();
        let id = create(root.path(), "A <b> & B", "en").unwrap();
        let d = read(root.path(), &id).unwrap();
        assert!(d.html.contains("<title>A &lt;b&gt; &amp; B</title>"));
        assert!(d.html.contains("class=\"slide"));
        assert!(d.meta.contains("A <b> & B"));
        assert!(create(root.path(), "  ", "en").is_err());
    }

    #[test]
    fn write_snapshots_previous_and_skips_noop() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        let before = read(root.path(), &id).unwrap().html;
        write(root.path(), &id, &before, "ai").unwrap();
        assert!(history(root.path(), &id).unwrap().is_empty());
        write(root.path(), &id, "<html>v2</html>", "ai").unwrap();
        let h = history(root.path(), &id).unwrap();
        assert_eq!(h.len(), 1);
        assert_eq!(h[0].source, "ai");
        assert_eq!(read(root.path(), &id).unwrap().html, "<html>v2</html>");
        // restore mengembalikan isi lama dan menyimpan versi saat ini ke riwayat
        let html = restore(root.path(), &id, &h[0].name).unwrap();
        assert_eq!(html, before);
        assert_eq!(history(root.path(), &id).unwrap().len(), 2);
        assert!(write(root.path(), &id, "x", "evil").is_err());
    }

    #[test]
    fn manual_autosave_is_throttled_but_ai_is_not() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        write(root.path(), &id, "1", "manual").unwrap();
        write(root.path(), &id, "2", "manual").unwrap();
        write(root.path(), &id, "3", "manual").unwrap();
        assert_eq!(history(root.path(), &id).unwrap().len(), 1);
        std::thread::sleep(std::time::Duration::from_millis(3));
        write(root.path(), &id, "4", "ai").unwrap();
        assert_eq!(history(root.path(), &id).unwrap().len(), 2);
    }

    #[test]
    fn history_is_capped() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        let hist = deck_dir(root.path(), &id).unwrap().join(HISTORY_DIR);
        fs::create_dir_all(&hist).unwrap();
        for i in 0..40 {
            fs::write(hist.join(format!("{}-ai.html", 1000 + i)), "x").unwrap();
        }
        write(root.path(), &id, "new", "ai").unwrap();
        let h = history(root.path(), &id).unwrap();
        assert_eq!(h.len(), HISTORY_KEEP);
        assert!(h[0].ts > 1039); // yang terbaru dipertahankan
    }

    #[test]
    fn restore_rejects_bad_names() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        assert!(restore(root.path(), &id, "../../meta.json").is_err());
        assert!(restore(root.path(), &id, "1-ai.html/../x").is_err());
        assert!(restore(root.path(), &id, "999-ai.html").is_err());
    }

    #[test]
    fn assets_allowlist() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        let f = |p: &str, c: &str| AssetFile { path: p.into(), content: c.into() };
        assert!(write_assets(root.path(), &id, &[f("assets/a.svg", "<svg/>")]).is_ok());
        assert!(write_assets(root.path(), &id, &[f("assets/sub/b.css", "a{}")]).is_ok());
        for bad in ["../x.svg", "assets/../../x.svg", "/etc/x.svg", "assets/run.exe", "index.svg", "assets/a.html", "assets", "other/a.svg"] {
            assert!(write_assets(root.path(), &id, &[f(bad, "x")]).is_err(), "{bad}");
        }
        let big = "x".repeat(MAX_ASSET_BYTES + 1);
        assert!(write_assets(root.path(), &id, &[f("assets/big.svg", &big)]).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn assets_and_ids_block_symlink_escape() {
        let root = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let id = deck(root.path());
        let dir = root.path().join(&id);
        std::os::unix::fs::symlink(outside.path(), dir.join("assets/out")).unwrap();
        let f = AssetFile { path: "assets/out/x.svg".into(), content: "x".into() };
        assert!(write_assets(root.path(), &id, &[f]).is_err());
        assert!(!outside.path().join("x.svg").exists());
        // deck yang berupa symlink ke luar library ditolak
        std::os::unix::fs::symlink(outside.path(), root.path().join("evil")).unwrap();
        assert!(deck_dir(root.path(), "evil").is_err());
    }

    #[test]
    fn thread_ids_are_restricted() {
        for bad in ["", "../x", "a/b", "A", "x.json", "a b", &"x".repeat(65)] {
            assert!(!valid_thread_id(bad), "{bad}");
        }
        assert!(valid_thread_id("t-1_a"));
        let root = tempdir().unwrap();
        let id = deck(root.path());
        assert!(thread_save(root.path(), &id, "../evil", "{}").is_err());
        assert!(thread_load(root.path(), &id, "A").is_err());
        assert!(thread_delete(root.path(), &id, "a/b").is_err());
        assert!(thread_save(root.path(), "../x", "t1", "{}").is_err());
    }

    #[test]
    fn thread_roundtrip_missing_and_delete() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        assert_eq!(thread_index_load(root.path(), &id).unwrap(), None);
        assert_eq!(thread_load(root.path(), &id, "t1").unwrap(), None);
        thread_index_save(root.path(), &id, r#"{"active":"t1","threads":[]}"#).unwrap();
        thread_save(root.path(), &id, "t1", r#"{"id":"t1","items":[{"role":"user","text":"hi"}]}"#).unwrap();
        assert!(thread_index_load(root.path(), &id).unwrap().unwrap().contains("active"));
        assert!(thread_load(root.path(), &id, "t1").unwrap().unwrap().contains("hi"));
        thread_delete(root.path(), &id, "t1").unwrap();
        assert_eq!(thread_load(root.path(), &id, "t1").unwrap(), None);
        thread_delete(root.path(), &id, "t1").unwrap(); // menghapus yang tidak ada = ok
        // tersembunyi: tidak memengaruhi daftar presentasi
        assert!(crate::library::scan(root.path()).unwrap().iter().all(|p| p.id == id));
    }

    #[test]
    fn thread_payloads_must_be_small_json_objects() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        assert!(thread_save(root.path(), &id, "t1", "[]").is_err());
        assert!(thread_save(root.path(), &id, "t1", "not json").is_err());
        assert!(thread_index_save(root.path(), &id, "5").is_err());
        let big = format!(r#"{{"x":"{}"}}"#, "a".repeat(MAX_THREAD_BYTES));
        assert!(thread_save(root.path(), &id, "t1", &big).is_err());
        assert_eq!(thread_load(root.path(), &id, "t1").unwrap(), None);
    }

    #[cfg(unix)]
    #[test]
    fn thread_folder_symlink_cannot_escape_the_deck() {
        let root = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let id = deck(root.path());
        let dir = root.path().join(&id);
        fs::create_dir_all(dir.join(".studio")).unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.join(".studio/threads")).unwrap();
        assert!(thread_save(root.path(), &id, "t1", "{}").is_err());
        assert!(thread_index_save(root.path(), &id, "{}").is_err());
        assert!(thread_load(root.path(), &id, "t1").is_err());
        assert!(fs::read_dir(outside.path()).unwrap().next().is_none());
    }

    #[test]
    fn legacy_chat_is_migrated_once() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        assert_eq!(chat_load(root.path(), &id).unwrap(), None);
        let studio = root.path().join(&id).join(".studio");
        fs::create_dir_all(&studio).unwrap();
        fs::write(studio.join("chat.json"), "[]").unwrap();
        assert_eq!(chat_load(root.path(), &id).unwrap(), None); // kosong = tidak perlu migrasi
        fs::write(studio.join("chat.json"), r#"[{"id":"a","role":"user","text":"halo"}]"#).unwrap();
        assert!(chat_load(root.path(), &id).unwrap().unwrap().contains("halo"));
        chat_retire_legacy(root.path(), &id).unwrap();
        assert_eq!(chat_load(root.path(), &id).unwrap(), None);
        assert!(studio.join("chat.json.migrated").is_file());
        chat_retire_legacy(root.path(), &id).unwrap(); // idempoten
    }

    #[test]
    fn delete_only_presentation_folders() {
        let root = tempdir().unwrap();
        let id = deck(root.path());
        fs::create_dir(root.path().join("plain")).unwrap();
        assert!(delete(root.path(), "plain").is_err());
        assert!(delete(root.path(), &id).is_ok());
        assert!(!root.path().join(&id).exists());
    }
}
