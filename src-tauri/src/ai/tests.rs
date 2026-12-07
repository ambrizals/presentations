use crate::ai::application::apply_reply::apply_reply;
use crate::ai::domain::compaction::*;
use crate::ai::domain::completion::*;
use crate::ai::domain::modes::*;
use crate::ai::domain::prompt::*;
use crate::ai::domain::provider::*;
use crate::ai::domain::reply::*;
use crate::ai::domain::sse::*;
use crate::ai::infrastructure::jobs::AiJobs;
use crate::ai::application::compact::compact;
use crate::ai::infrastructure::provider_client::stream_chat;
use crate::deck::application::files as deck_files;
use crate::library::infrastructure::decks_registry::Decks;
use serde_json::{Value, json};

#[test]
fn cancel_before_work_starts_aborts_the_job() {
    use futures_util::future::{pending, Abortable};
    let jobs = AiJobs::default();
    let reg = jobs.register("r1");
    jobs.cancel("r1"); // Stop datang saat pekerjaan awal masih berjalan
    let out = tauri::async_runtime::block_on(Abortable::new(pending::<()>(), reg));
    assert!(out.is_err(), "pekerjaan yang dibatalkan lebih awal harus langsung berhenti");
    assert!(jobs.0.lock().unwrap().is_empty());
}

#[test]
fn finish_removes_the_job_and_cancel_of_unknown_id_is_a_no_op() {
    let jobs = AiJobs::default();
    let _reg = jobs.register("r2");
    jobs.finish("r2");
    assert!(jobs.0.lock().unwrap().is_empty());
    jobs.cancel("nope");
}
use tempfile::tempdir;

fn ev(data: &str) -> SseEvent {
    SseEvent { event: None, data: data.into() }
}

#[test]
fn sse_handles_split_chunks_and_multibyte() {
    let mut p = SseParser::default();
    let full = "data: {\"a\":\"héllo 世界\"}\n\ndata: [DONE]\n\n".as_bytes().to_vec();
    let mut got = Vec::new();
    // potong per 1 byte: termasuk di tengah karakter UTF-8
    for b in &full {
        got.extend(p.push(&[*b]));
    }
    assert_eq!(got, vec![ev("{\"a\":\"héllo 世界\"}"), ev("[DONE]")]);
}

#[test]
fn sse_crlf_comments_event_names_and_multiline_data() {
    let mut p = SseParser::default();
    let out = p.push(b": keep-alive\r\nevent: content_block_delta\r\ndata: one\r\ndata: two\r\n\r\n");
    assert_eq!(out, vec![SseEvent { event: Some("content_block_delta".into()), data: "one\ntwo".into() }]);
}

#[test]
fn sse_finish_flushes_unterminated_event() {
    let mut p = SseParser::default();
    assert!(p.push(b"data: tail").is_empty());
    assert_eq!(p.finish(), vec![ev("tail")]);
}

#[test]
fn extracts_anthropic_events() {
    let d = ev(r#"{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hai"}}"#);
    assert_eq!(extract(Kind::Anthropic, &d), vec![Item::Text("Hai".into())]);
    let m = ev(r#"{"type":"message_delta","delta":{"stop_reason":"max_tokens"}}"#);
    assert_eq!(extract(Kind::Anthropic, &m), vec![Item::Stop("max_tokens".into())]);
    let e = ev(r#"{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#);
    assert_eq!(extract(Kind::Anthropic, &e), vec![Item::Fail("Overloaded".into())]);
    assert!(extract(Kind::Anthropic, &ev(r#"{"type":"ping"}"#)).is_empty());
}

#[test]
fn extracts_openai_events() {
    let d = ev(r#"{"choices":[{"delta":{"content":"Hai"},"finish_reason":null}]}"#);
    assert_eq!(extract(Kind::OpenAi, &d), vec![Item::Text("Hai".into())]);
    let f = ev(r#"{"choices":[{"delta":{},"finish_reason":"length"}]}"#);
    assert_eq!(extract(Kind::OpenAi, &f), vec![Item::Stop("length".into())]);
    assert!(extract(Kind::OpenAi, &ev("[DONE]")).is_empty());
    let e = ev(r#"{"error":{"message":"bad key"}}"#);
    assert_eq!(extract(Kind::OpenAi, &e), vec![Item::Fail("bad key".into())]);
    // delta tanpa content (mis. reasoning) diabaikan
    assert!(extract(Kind::OpenAi, &ev(r#"{"choices":[{"delta":{"reasoning_content":"x"}}]}"#)).is_empty());
}

const HTML: &str = "<!doctype html><html><body><section class=\"slide\">x</section></body></html>";

#[test]
fn parses_html_and_file_blocks() {
    let text = format!("Siap!\n\n```html\n{HTML}\n```\n\n```file:assets/a.svg\n<svg/>\n```\n");
    let r = parse_reply(&text);
    assert_eq!(r.explanation, "Siap!");
    assert_eq!(r.html.as_deref(), Some(format!("{HTML}\n").as_str()));
    assert_eq!(r.files.len(), 1);
    assert_eq!(r.files[0].path, "assets/a.svg");
    assert!(!r.unclosed);
    assert!(validate_html(&r, Some("end_turn")).is_ok());
}

#[test]
fn unclosed_block_and_truncation_are_rejected() {
    let r = parse_reply("ok\n```html\n<html><section class=\"slide\">");
    assert!(r.unclosed);
    assert!(validate_html(&r, None).is_err());
    let full = parse_reply(&format!("```html\n{HTML}\n```"));
    assert!(validate_html(&full, Some("max_tokens")).is_err());
    assert!(validate_html(&full, Some("length")).is_err());
}

#[test]
fn missing_or_incomplete_html_is_rejected() {
    assert!(validate_html(&parse_reply("hanya teks"), None).is_err());
    assert!(validate_html(&parse_reply("```html\n<section class=\"slide\">x</section>\n```"), None).is_err());
    assert!(validate_html(&parse_reply("```html\n<html></html>\n```"), None).is_err());
}

#[test]
fn other_blocks_stay_in_explanation_and_second_html_ignored() {
    let r = parse_reply(&format!("Lihat:\n```text\ncontoh\n```\n```html\n{HTML}\n```\n```html\nlain\n```\n"));
    assert!(r.explanation.contains("contoh"));
    assert!(r.html.unwrap().contains("section"));
}

#[test]
fn apply_reply_writes_html_and_assets_but_rejects_bad_paths() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = crate::deck::test_support::create_registered(&decks, root.path(), "Uji", "en");
    let ok = parse_reply(&format!("x\n```html\n{HTML}\n```\n```file:assets/z.svg\n<svg/>\n```"));
    let applied = apply_reply(&decks, &id, ok, Some("end_turn"), &AiMode::edit().permissions).unwrap();
    assert_eq!(applied.assets, vec!["assets/z.svg"]);
    assert!(deck_files::read(&decks, &id).unwrap().html.contains("section"));
    assert!(crate::deck::infrastructure::file_store::deck_dir(&decks, &id).unwrap().join("assets/z.svg").is_file());
    assert_eq!(crate::deck::application::history::history(&decks, &id).unwrap().len(), 1);

    let before = deck_files::read(&decks, &id).unwrap().html;
    let evil = parse_reply(&format!("```html\n{HTML} <!--2-->\n```\n```file:../../x.svg\n<svg/>\n```"));
    assert!(apply_reply(&decks, &id, evil, None, &AiMode::edit().permissions).is_err());
    let exe = parse_reply(&format!("```html\n{HTML} <!--3-->\n```\n```file:assets/run.exe\nx\n```"));
    assert!(apply_reply(&decks, &id, exe, None, &AiMode::edit().permissions).is_err());
    assert_eq!(deck_files::read(&decks, &id).unwrap().html, before);
}

#[test]
fn build_messages_appends_context_and_keeps_roles_alternating() {
    let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
    let hist = vec![h("assistant", "stray"), h("user", "a"), h("assistant", "b"), h("user", "c")];
    let m = build_messages(&hist, "baru", "<html/>", &AiMode::edit(), None);
    let roles: Vec<_> = m.iter().map(|x| x.role.as_str()).collect();
    assert_eq!(roles, vec!["user", "assistant", "user"]);
    assert!(m.last().unwrap().content.contains("baru") && m.last().unwrap().content.contains("<html/>"));
    assert_eq!(build_messages(&[], "p", "h", &AiMode::edit(), None).len(), 1);
    let long: Vec<_> = (0..200).map(|i| h(if i % 2 == 0 { "user" } else { "assistant" }, "x")).collect();
    let capped = build_messages(&long, "p", "h", &AiMode::edit(), None);
    assert!(capped.len() <= MAX_HISTORY + 1 && capped[0].role == "user");
}

#[test]
fn settings_validation_and_urls() {
    let s = |p: &str, b: &str, m: &str| AiSettings { provider: p.into(), base_url: b.into(), model: m.into() }.normalized();
    let kilo = s("kilo", "", "").unwrap();
    assert_eq!(kilo.base_url, "https://api.kilo.ai/api/gateway");
    assert_eq!(kilo.model, "kilo-auto/efficient");
    assert_eq!(kilo.url("/chat/completions"), "https://api.kilo.ai/api/gateway/chat/completions");
    let an = s("anthropic", "https://api.anthropic.com/v1/", "m").unwrap();
    assert_eq!(an.url("/messages"), "https://api.anthropic.com/v1/messages");
    assert!(s("custom", "", "x").is_err());
    assert!(s("custom", "ftp://x", "x").is_err());
    assert!(s("custom", "http://localhost:1234/v1", "").is_err());
    assert!(s("nope", "https://x", "m").is_err());
}

#[test]
fn friendly_errors_map_status_to_codes_and_keep_provider_detail() {
    let e = friendly_error(401, r#"{"error":{"message":"invalid x-api-key"}}"#);
    assert_eq!(e.code, "ai.http_auth");
    assert_eq!((e.param("status"), e.param("detail")), (Some("401"), Some("invalid x-api-key")));
    assert_eq!(friendly_error(403, "").code, "ai.http_auth");
    assert_eq!(friendly_error(429, "").code, "ai.http_rate_limit");
    assert_eq!(friendly_error(404, "not json").code, "ai.http_not_found");
    assert_eq!(friendly_error(404, "not json").param("detail"), Some("not json"));
    assert_eq!(friendly_error(503, "").code, "ai.http_server");
    assert_eq!(friendly_error(504, "").code, "ai.http_timeout");
    assert_eq!(friendly_error(413, "").code, "ai.http_too_large");
    assert_eq!(friendly_error(418, "").code, "ai.http_other");
}

/// Jaringan nyata: `cargo test live_kilo -- --ignored --nocapture`
#[test]
#[ignore]
fn live_kilo_end_to_end() {
    let settings = AiSettings { provider: "kilo".into(), base_url: String::new(), model: "kilo-auto/free".into() }
        .normalized()
        .unwrap();
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = crate::deck::test_support::create_registered(&decks, root.path(), "Uji Live", "en");
    let current = deck_files::read(&decks, &id).unwrap().html;
    let msgs = build_messages(&[], "Buat presentasi 3 slide singkat tentang kucing untuk anak-anak.", &current, &AiMode::edit(), None);
    let mut chars = 0usize;
    let (text, stop) = tauri::async_runtime::block_on(stream_chat(&settings, &system_prompt("en"), &msgs, |t| chars += t.len()))
        .expect("stream");
    println!("stop={stop:?} chars={chars} total={}", text.len());
    let reply = parse_reply(&text);
    println!("explanation: {}", reply.explanation);
    let applied = apply_reply(&decks, &id, reply, stop.as_deref(), &AiMode::edit().permissions);
    println!("apply: {:?}", applied.as_ref().map(|a| (a.html.as_ref().map(|h| h.len()), a.assets.clone())));
    applied.expect("apply");
}

#[test]
fn ask_mode_never_applies_even_if_model_returns_html() {
    let text = format!("Begini caranya:\n```html\n{HTML}\n```");
    match decide(&AiMode::ask(), &text) {
        Outcome::Answer(t) => assert!(t.contains("Begini caranya") && t.contains("section")),
        Outcome::Apply(_) => panic!("ask mode must not apply"),
    }
}

#[test]
fn edit_mode_plain_answer_is_not_an_error_or_a_change() {
    assert!(matches!(decide(&AiMode::edit(), "Slide 2 menjelaskan variabel."), Outcome::Answer(t) if t.contains("variabel")));
    // jawaban dengan contoh kode non-html tetap jawaban
    assert!(matches!(decide(&AiMode::edit(), "Contoh:\n```text\nx = 1\n```"), Outcome::Answer(t) if t.contains("x = 1")));
}

#[test]
fn edit_mode_with_html_or_unclosed_block_is_applied_path() {
    let ok = format!("Siap\n```html\n{HTML}\n```");
    assert!(matches!(decide(&AiMode::edit(), &ok), Outcome::Apply(r) if r.html.is_some()));
    // terpotong di tengah blok html: harus ke jalur apply agar ditolak, bukan dianggap jawaban
    assert!(matches!(decide(&AiMode::edit(), "ok\n```html\n<html>"), Outcome::Apply(r) if r.unclosed));
}

#[test]
fn prompts_carry_mode_directive_and_intent_rules() {
    let ask = build_messages(&[], "apa itu slide 2?", "<html/>", &AiMode::ask(), None);
    assert!(ask[0].content.contains("MODE: ASK"));
    let edit = build_messages(&[], "ubah warna", "<html/>", &AiMode::edit(), None);
    assert!(edit[0].content.contains("MODE: EDIT"));
    assert!(system_prompt("en").contains("Decide the intent first"));
}

#[test]
fn summary_goes_into_the_last_message_and_keeps_roles_alternating() {
    let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
    let hist = vec![h("user", "a"), h("assistant", "b")];
    let m = build_messages(&hist, "lanjut", "<html/>", &AiMode::edit(), Some("  * user suka tema ceria  "));
    let roles: Vec<_> = m.iter().map(|x| x.role.as_str()).collect();
    assert_eq!(roles, vec!["user", "assistant", "user"]);
    let last = &m.last().unwrap().content;
    assert!(last.starts_with("[Earlier conversation, condensed]\n* user suka tema ceria\n"));
    assert!(last.contains("[Current request]\nlanjut"));
    // tanpa ringkasan / ringkasan kosong: tidak ada blok tambahan
    for none in [None, Some("   ")] {
        let m = build_messages(&hist, "lanjut", "<html/>", &AiMode::edit(), none);
        assert!(m.last().unwrap().content.starts_with("lanjut"));
    }
}

#[test]
fn compact_messages_fold_previous_summary_and_clip_long_turns() {
    let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
    let long = "x".repeat(COMPACT_MSG_CHARS + 500);
    let m = compact_messages(Some("ringkasan lama"), &[h("user", "buat 5 slide"), h("assistant", &long), h("system", "abaikan"), h("user", "  ")]);
    assert_eq!(m.len(), 1);
    let body = &m[0].content;
    assert!(body.starts_with("Previous summary:\nringkasan lama"));
    assert!(body.contains("[user]\nbuat 5 slide") && body.contains("[assistant]"));
    assert!(body.contains("[...]") && body.len() < COMPACT_MSG_CHARS + 600);
    assert!(!body.contains("abaikan"));
    assert!(!compact_messages(None, &[h("user", "a")])[0].content.contains("Previous summary"));
    assert!(compact_system().contains("250 words"));
}

#[test]
fn parses_non_stream_completions_for_both_providers() {
    let an = r#"{"content":[{"type":"text","text":"Halo "},{"type":"text","text":"dunia"}],"stop_reason":"end_turn"}"#;
    assert_eq!(parse_completion(Kind::Anthropic, an).unwrap(), "Halo dunia");
    let oa = r#"{"choices":[{"message":{"role":"assistant","content":"  Ringkasan  "}}]}"#;
    assert_eq!(parse_completion(Kind::OpenAi, oa).unwrap(), "Ringkasan");
    assert!(parse_completion(Kind::OpenAi, r#"{"choices":[{"message":{"content":null,"reasoning":"x"}}]}"#).is_err());
    assert!(parse_completion(Kind::Anthropic, r#"{"content":[]}"#).is_err());
    let err = parse_completion(Kind::OpenAi, r#"{"error":{"message":"quota"}}"#).unwrap_err();
    assert_eq!((err.code, err.param("detail")), ("ai.provider_error", Some("quota")));
    assert!(parse_completion(Kind::OpenAi, "bukan json").is_err());
}

#[test]
fn model_list_filter() {
    let m = |v: Value| is_chat_model("openai", &v);
    assert!(m(json!({"id": "gpt-4.1"})));
    assert!(!m(json!({"id": "text-embedding-3-small"})));
    assert!(!m(json!({"id": "gpt-4o-mini-tts"})));
    assert!(!m(json!({"id": "gpt-image-1"})));
    let kilo = |v: Value| is_chat_model("kilo", &v);
    assert!(kilo(json!({"id": "a/b", "architecture": {"output_modalities": ["text"]}})));
    assert!(!kilo(json!({"id": "a/img", "architecture": {"output_modalities": ["image"]}})));
    assert!(kilo(json!({"id": "plain"})));
    assert!(!kilo(json!({"name": "no id"})));
}

#[test]
fn presets_have_fallback_models_matching_defaults() {
    for p in PRESETS.iter().filter(|p| !p.model.is_empty()) {
        assert!(p.models.contains(&p.model), "{}", p.id);
    }
}

/// `cargo test live_kilo_compact -- --ignored --nocapture`
#[test]
#[ignore]
fn live_kilo_compact() {
    let settings = AiSettings { provider: "kilo".into(), base_url: String::new(), model: "kilo-auto/free".into() }
        .normalized()
        .unwrap();
    let h = |r: &str, c: &str| ChatMsg { role: r.into(), content: c.into() };
    let convo = vec![
        h("user", "Buatkan presentasi tentang tata surya untuk anak kelas 3 SD. Pakai warna ceria dan huruf besar."),
        h("assistant", "Sudah saya buat 5 slide: judul, matahari, planet dalam, planet luar, penutup. Tema oranye dan biru muda."),
        h("user", "Tambahkan slide kuis di akhir dengan 3 pertanyaan pilihan ganda. Jangan pakai istilah rumit."),
        h("assistant", "Slide kuis sudah ditambahkan setelah penutup dengan 3 pertanyaan sederhana."),
    ];
    let summary = tauri::async_runtime::block_on(compact(&settings, None, &convo)).expect("compact");
    println!("RINGKASAN:\n{summary}");
    assert!(summary.len() > 40 && summary.len() < 2500);
    let lower = summary.to_lowercase();
    assert!(lower.contains("tata surya") || lower.contains("planet"), "topik hilang");
    // Dipakai di giliran berikutnya: pertanyaan tentang konteks harus terjawab dari ringkasan saja.
    let msgs = build_messages(&[], "Ingat tidak, kita sedang membuat presentasi tentang apa dan untuk siapa? Jawab satu kalimat.", "<html></html>", &AiMode::ask(), Some(&summary));
    let (answer, _) = tauri::async_runtime::block_on(stream_chat(&settings, &system_prompt("en"), &msgs, |_| {})).expect("stream");
    println!("JAWABAN:\n{answer}");
    let a = answer.to_lowercase();
    assert!(a.contains("tata surya") || a.contains("planet"), "model tidak memakai ringkasan");
}

/// `cargo test live_kilo_intent -- --ignored --nocapture`
#[test]
#[ignore]
fn live_kilo_intent() {
    let settings = AiSettings { provider: "kilo".into(), base_url: String::new(), model: "kilo-auto/free".into() }
        .normalized()
        .unwrap();
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = crate::deck::test_support::create_registered(&decks, root.path(), "Uji Intent", "en");
    let html = deck_files::read(&decks, &id).unwrap().html;
    for (prompt, mode, want_change) in [
        ("Slide pertama isinya apa saja?", AiMode::edit(), false),
        ("Bagaimana kalau tema warnanya dibuat lebih ceria?", AiMode::edit(), false),
        ("Ubah judul slide pertama menjadi 'Halo Dunia'.", AiMode::ask(), false),
        ("Ubah judul slide pertama menjadi 'Halo Dunia'.", AiMode::edit(), true),
    ] {
        let msgs = build_messages(&[], prompt, &html, &mode, None);
        let (text, _) = tauri::async_runtime::block_on(stream_chat(&settings, &system_prompt("en"), &msgs, |_| {})).expect("stream");
        let changed = matches!(decide(&mode, &text), Outcome::Apply(_));
        println!("{mode:?} | {prompt} => changed={changed} (want {want_change})");
        assert_eq!(changed, want_change, "reply: {}", &text[..text.len().min(300)]);
    }
}

#[test]
fn system_prompt_includes_rules_and_template() {
    let p = system_prompt("en");
    assert!(p.contains("```file:assets/") && p.contains("window.Deck") && p.contains("Presentation authoring guide"));
    assert!(p.contains("use English (the app interface language)"));
    assert!(system_prompt("id").contains("use Indonesian (the app interface language)"));
    assert!(system_prompt("fr").contains("use English"), "bahasa tak dikenal = Inggris");
}

// ------------------------------------------------------------------ mode & izin

fn custom(id: &str, p: Permissions) -> AiMode {
    AiMode { id: id.into(), name: "Uji".into(), description: String::new(), permissions: p, instructions: String::new(), builtin: false }
}

#[test]
fn builtin_modes_are_fixed_and_resolve_by_id() {
    let all = all_modes(&[]);
    assert_eq!(all.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), vec!["ask", "edit"]);
    assert!(!AiMode::ask().permissions.can_change());
    let e = AiMode::edit().permissions;
    assert!(e.edit_slides && e.write_assets && !e.edit_meta && !e.review_first);
    assert!(resolve(&[], "edit").unwrap().is_edit());
    assert_eq!(resolve(&[], "nope").unwrap_err().code, "ai.mode_unknown");
}

#[test]
fn custom_modes_are_validated_and_trimmed() {
    let ok = normalize_custom(vec![AiMode { name: "  Hanya CSS ".into(), ..custom("css-only", Permissions { write_assets: true, review_first: true, ..Default::default() }) }]).unwrap();
    assert_eq!(ok[0].name, "Hanya CSS");
    assert!(!ok[0].builtin);
    // review_first tanpa izin ubah dibuang
    let r = normalize_custom(vec![custom("x", Permissions { review_first: true, ..Default::default() })]).unwrap();
    assert!(!r[0].permissions.review_first);
    for bad in ["ask", "edit", "", "Huruf Besar", "a_b"] {
        assert_eq!(normalize_custom(vec![custom(bad, Permissions::default())]).unwrap_err().code, "ai.mode_invalid", "{bad}");
    }
    assert!(normalize_custom(vec![custom("a", Permissions::default()), custom("a", Permissions::default())]).is_err());
    let mut long = custom("l", Permissions::default());
    long.instructions = "x".repeat(MAX_INSTRUCTIONS + 1);
    assert!(normalize_custom(vec![long]).is_err());
    let mut empty_name = custom("n", Permissions::default());
    empty_name.name = "  ".into();
    assert!(normalize_custom(vec![empty_name]).is_err());
    let many: Vec<_> = (0..=MAX_CUSTOM_MODES).map(|i| custom(&format!("m{i}"), Permissions::default())).collect();
    assert_eq!(normalize_custom(many).unwrap_err().code, "ai.too_many_modes");
}

#[test]
fn mode_without_change_permission_never_applies() {
    let m = custom("ro", Permissions::default());
    let text = format!("Begini:\n```html\n{HTML}\n```");
    assert!(matches!(decide(&m, &text), Outcome::Answer(_)));
}

#[test]
fn replies_beyond_the_permissions_are_denied_as_a_whole() {
    let html_reply = parse_reply(&format!("x\n```html\n{HTML}\n```"));
    let assets_only = Permissions { write_assets: true, ..Default::default() };
    let e = validate_reply(&html_reply, Some("end_turn"), &assets_only).unwrap_err();
    assert_eq!((e.code, e.params[0].1.as_str()), ("ai.permission_denied", "html"));
    let files = parse_reply("x\n```file:assets/a.css\nbody{}\n```");
    let slides_only = Permissions { edit_slides: true, ..Default::default() };
    assert_eq!(validate_reply(&files, None, &slides_only).unwrap_err().params[0].1, "assets");
    let meta = parse_reply("x\n```meta\n{\"title\":\"T\"}\n```");
    assert_eq!(validate_reply(&meta, None, &AiMode::edit().permissions).unwrap_err().params[0].1, "meta");
}

#[test]
fn assets_only_and_meta_only_replies_are_valid_when_permitted() {
    let p = Permissions { write_assets: true, edit_meta: true, ..Default::default() };
    let r = parse_reply("ok\n```file:assets/a.css\nbody{}\n```\n```meta\n{\"title\":\"Baru\"}\n```");
    assert!(r.meta.is_some() && r.html.is_none());
    let meta = validate_reply(&r, Some("end_turn"), &p).unwrap().unwrap();
    assert!(meta.contains("\"title\": \"Baru\""));
    // tanpa html dan tanpa apa pun = tetap ditolak
    let edit = AiMode::edit().permissions;
    assert!(validate_reply(&parse_reply("hanya teks"), None, &edit).is_err());
}

#[test]
fn meta_must_be_a_small_json_object() {
    assert!(validate_meta("[1]").is_err());
    assert!(validate_meta("bukan json").is_err());
    assert!(validate_meta(&format!("{{\"a\":\"{}\"}}", "x".repeat(MAX_META_BYTES))).is_err());
    assert!(validate_meta("{\"title\":\"ok\"}").is_ok());
    // meta tak ditutup = terpotong
    let r = parse_reply("ok\n```meta\n{\"title\":");
    assert!(r.unclosed && r.meta.is_none());
}

#[test]
fn apply_reply_writes_meta_assets_and_html_and_denied_replies_change_nothing() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = crate::deck::test_support::create_registered(&decks, root.path(), "Uji Izin", "en");
    let before = deck_files::read(&decks, &id).unwrap();
    let all = Permissions { edit_slides: true, write_assets: true, edit_meta: true, review_first: false };
    // Ditolak: html tanpa izin slide. Tidak ada yang berubah, termasuk aset dan meta.
    let denied = parse_reply(&format!("x\n```html\n{HTML}\n```\n```file:assets/n.css\nb{{}}\n```\n```meta\n{{\"title\":\"Z\"}}\n```"));
    let only_assets = Permissions { write_assets: true, ..Default::default() };
    assert!(apply_reply(&decks, &id, denied, Some("end_turn"), &only_assets).is_err());
    let now = deck_files::read(&decks, &id).unwrap();
    assert_eq!((now.html, now.meta), (before.html.clone(), before.meta.clone()));
    let dir = crate::deck::infrastructure::file_store::deck_dir(&decks, &id).unwrap();
    assert!(!dir.join("assets/n.css").exists());
    // Diizinkan semua.
    let ok = parse_reply(&format!("x\n```html\n{HTML}\n```\n```file:assets/n.css\nb{{}}\n```\n```meta\n{{\"title\":\"Z\"}}\n```"));
    let a = apply_reply(&decks, &id, ok, Some("end_turn"), &all).unwrap();
    assert!(a.html.is_some() && a.assets == vec!["assets/n.css"] && a.meta.is_some());
    let now = deck_files::read(&decks, &id).unwrap();
    assert!(now.html.contains("section") && now.meta.contains("\"Z\""));
    // Hanya aset: index.html tidak disentuh.
    let html_now = now.html.clone();
    let assets = parse_reply("x\n```file:assets/m.css\nb{}\n```");
    let a = apply_reply(&decks, &id, assets, None, &only_assets).unwrap();
    assert!(a.html.is_none());
    assert_eq!(deck_files::read(&decks, &id).unwrap().html, html_now);
}

#[test]
fn pending_reply_is_applied_once_for_the_matching_request_or_discarded() {
    use crate::ai::application::apply_reply::{apply_pending, discard_pending};
    use crate::ai::infrastructure::pending::{Pending, PendingStore};
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = crate::deck::test_support::create_registered(&decks, root.path(), "Uji Tinjau", "en");
    let before = deck_files::read(&decks, &id).unwrap().html;
    let store = PendingStore::default();
    let stage = |rid: &str| store.put(&id, Pending { request_id: rid.into(), reply: parse_reply(&format!("x\n```html\n{HTML}\n```")), perms: AiMode::edit().permissions });
    stage("r1");
    assert_eq!(apply_pending(&decks, &store, &id, "other").unwrap_err().code, "ai.no_pending");
    discard_pending(&store, &id, "r1");
    assert_eq!(apply_pending(&decks, &store, &id, "r1").unwrap_err().code, "ai.no_pending");
    assert_eq!(deck_files::read(&decks, &id).unwrap().html, before, "tolak tidak menulis apa pun");
    stage("r2");
    assert!(apply_pending(&decks, &store, &id, "r2").unwrap().html.is_some());
    assert_eq!(apply_pending(&decks, &store, &id, "r2").unwrap_err().code, "ai.no_pending", "sekali pakai");
    assert!(deck_files::read(&decks, &id).unwrap().html.contains("section"));
    // balasan baru menimpa yang lama
    stage("r3");
    stage("r4");
    assert!(apply_pending(&decks, &store, &id, "r3").is_err());
}

#[test]
fn custom_directive_lists_what_is_allowed_and_cannot_be_loosened_by_instructions() {
    let mut m = custom("c", Permissions { write_assets: true, ..Default::default() });
    m.name = "Hanya CSS".into();
    m.instructions = "Selalu gunakan warna biru.".into();
    let d = directive(&m);
    assert!(d.contains("MODE: CUSTOM (Hanya CSS)") && d.contains("assets/"));
    assert!(d.contains("You must NOT") && d.contains("```html block (index.html must not change)"));
    assert!(d.contains("USER MODE INSTRUCTIONS") && d.contains("Selalu gunakan warna biru."));
    assert!(d.find("MODE: CUSTOM").unwrap() < d.find("USER MODE INSTRUCTIONS").unwrap(), "instruksi tidak boleh mendahului aturan");
    let ro = directive(&custom("r", Permissions::default()));
    assert!(ro.contains("read-only"));
    assert_eq!(directive(&AiMode::ask()).as_str(), "MODE: ASK. Answer only. Do NOT output an ```html block or ```file: blocks and do not modify the deck, even if the wording sounds like a request.");
    let msgs = build_messages(&[], "p", "<html/>", &m, None);
    assert!(msgs[0].content.contains("MODE: CUSTOM"));
    assert!(system_prompt("en").contains("```meta"));
}

#[test]
fn asset_refs_finds_quoted_and_css_references_only() {
    let html = r#"<img src="assets/a.svg"><div style="background:url(assets/b.png?v=1)"></div><p>see assets/c.png</p><script>var x = 'assets/' + n;</script><img src='assets/a.svg'>"#;
    assert_eq!(asset_refs(html), vec!["assets/a.svg", "assets/b.png"]);
}

#[test]
fn apply_reply_rejects_html_pointing_to_a_missing_asset_and_changes_nothing() {
    let root = tempdir().unwrap();
    let decks = Decks::default();
    let id = crate::deck::test_support::create_registered(&decks, root.path(), "Uji Aset", "en");
    let before = deck_files::read(&decks, &id).unwrap().html;
    let p = AiMode::edit().permissions;
    let html = HTML.replace("</html>", "<img src=\"assets/chart.svg\"></html>");
    // Model menyebut file tetapi tidak mengeluarkan blok `file:`.
    let missing = parse_reply(&format!("x\n```html\n{html}\n```"));
    let err = apply_reply(&decks, &id, missing, Some("end_turn"), &p).unwrap_err();
    assert_eq!(err.code, "ai.asset_missing");
    assert_eq!(deck_files::read(&decks, &id).unwrap().html, before);
    // Dengan blok `file:` yang menyertainya, diterapkan.
    let ok = parse_reply(&format!("x\n```html\n{html}\n```\n```file:assets/chart.svg\n<svg/>\n```"));
    assert!(apply_reply(&decks, &id, ok, Some("end_turn"), &p).is_ok());
    // File yang sudah ada di disk (mis. diimpor user) boleh dirujuk tanpa dikirim ulang.
    let again = parse_reply(&format!("x\n```html\n{}\n```", html.replace("</html>", "<!--2--></html>")));
    assert!(apply_reply(&decks, &id, again, Some("end_turn"), &p).is_ok());
}

#[test]
fn unclosed_html_fence_followed_by_a_file_block_does_not_swallow_the_file() {
    // Persis kasus nyata: model menulis </html> lalu langsung ```file: tanpa menutup blok html.
    let text = format!("ok\n```html\n{HTML}\n```file:assets/chart.svg\n<svg/>\n```");
    let r = parse_reply(&text);
    assert!(!r.html.as_deref().unwrap().contains("<svg"), "svg leaked into index.html");
    assert_eq!(r.files.len(), 1);
    assert_eq!(r.files[0].path, "assets/chart.svg");
    assert_eq!(r.files[0].content.trim(), "<svg/>");
    assert!(validate_html(&r, Some("end_turn")).is_ok());
    // Juga untuk meta setelah html yang tidak ditutup.
    let r = parse_reply(&format!("```html\n{HTML}\n```meta\n{{\"title\":\"Z\"}}\n```"));
    assert!(!r.html.as_deref().unwrap().contains("title\":"));
    assert_eq!(r.meta.as_deref().map(str::trim), Some("{\"title\":\"Z\"}"));
}

#[test]
fn html_with_content_after_the_closing_tag_is_rejected() {
    let r = parse_reply(&format!("```html\n{HTML}\n<svg width=\"800\"/>\n```"));
    assert_eq!(validate_html(&r, Some("end_turn")).unwrap_err().code, "ai.html_trailing");
}

#[test]
fn system_prompt_asks_for_a_warm_report_with_next_step_bullets() {
    let sys = system_prompt("en");
    assert!(sys.contains("warm report") && sys.contains("next steps") && sys.contains("BEFORE the first fenced block"));
}
