//! The scripts injected into the served `index.html` (bridge to the host, visual editor).

use crate::preview::domain::mode::Mode;

/// Script yang di-inject di awal index.html (sebelum script template):
/// - `window.deckState`: state persisten per presentasi lewat aplikasi (postMessage).
/// - Esc diteruskan ke host; fokus diberikan ke iframe.
const BRIDGE: &str = r#"<script>
(function () {
  var cache = {};
  var resolveReady;
  var ready = new Promise(function (r) { resolveReady = r; });
  var timer = setTimeout(function () { resolveReady(); }, 1500);
  window.addEventListener('message', function (e) {
    // Host meminta lompat ke slide tertentu (id atau nomor).
    if (e.source === parent && e.data && e.data.type === 'deck:goto' && window.Deck && window.Deck.goto) {
      window.Deck.goto(String(e.data.hash));
      return;
    }
    if (e.source !== parent || !e.data || e.data.type !== 'state:loaded') return;
    cache = e.data.state || {};
    clearTimeout(timer);
    resolveReady();
  });
  window.deckState = {
    ready: ready,
    get: function (key, fallback) { return Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : fallback; },
    set: function (key, value) {
      cache[key] = value;
      parent.postMessage({ type: 'state:set', key: key, value: value }, '*');
    }
  };
  parent.postMessage({ type: 'state:load' }, '*');
  window.addEventListener('load', function () { window.focus(); });
  // Laporkan slide aktif ke host (hash tak terbaca dari luar karena origin sandbox opaque).
  document.addEventListener('slidechange', function (e) {
    var d = e.detail || {};
    parent.postMessage({ type: 'slide', hash: String(d.id || (d.index + 1)) }, '*');
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { parent.postMessage({ type: 'exit' }, '*'); }
  });
})();
</script>"#;

/// Varian ringan untuk thumbnail: tanpa state/postMessage/keyboard, animasi dimatikan, media diam.
const THUMB_BRIDGE: &str = r#"<script>
(function () {
  window.deckState = { ready: Promise.resolve(), get: function (k, f) { return f; }, set: function () {} };
  try { HTMLMediaElement.prototype.play = function () { return Promise.resolve(); }; } catch (e) {}
  var st = document.createElement('style');
  st.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' +
    '#progress{display:none!important}html,body{pointer-events:none!important;overflow:hidden!important}';
  document.documentElement.appendChild(st);
  window.addEventListener('keydown', function (e) { e.stopImmediatePropagation(); }, true);
})();
</script>"#;

/// Skrip editor visual (hanya di mode edit; Viewer tidak pernah memuatnya).
const EDITOR_GEOM: &str = include_str!("../assets/editor-geom.js");
const FLOW_GEOM: &str = include_str!("../assets/flow-geom.js");
const EDITOR: &str = include_str!("../assets/editor.js");

/// Sisipkan BRIDGE tepat setelah tag `<head>` (atau `<html>`); jika tidak ada, di awal dokumen.
/// Harus sebelum script template agar `window.deckState` sudah tersedia.
pub fn inject_bridge(html: &str, mode: Mode) -> String {
    let script = match mode {
        Mode::Viewer => BRIDGE.to_string(),
        Mode::Edit => format!("{BRIDGE}<script>\n{EDITOR_GEOM}\n{FLOW_GEOM}\n{EDITOR}\n</script>"),
        Mode::Thumb => THUMB_BRIDGE.to_string(),
    };
    let lower = html.to_ascii_lowercase();
    for tag in ["<head", "<html"] {
        if let Some(i) = lower.find(tag) {
            // Pastikan tag penuh (bukan "<header"): karakter berikutnya harus '>' / spasi.
            let next = lower.as_bytes().get(i + tag.len()).copied();
            if matches!(next, Some(b'>') | Some(b' ') | Some(b'\n') | Some(b'\t') | Some(b'\r')) {
                if let Some(close) = lower[i..].find('>') {
                    let at = i + close + 1;
                    return format!("{}{}{}", &html[..at], script, &html[at..]);
                }
            }
        }
    }
    format!("{}{}", script, html)
}
