/* Editor visual: hanya disisipkan pada mode edit (Studio). Viewer tidak pernah memuat berkas ini.
 * Pilih elemen (klik), edit teks (klik ganda / Enter), terapkan gaya langsung dari host.
 * Seluruh perubahan ke sumber dilakukan oleh host; di sini hanya DOM langsung + pelaporan. */
(function () {
  if (window.__deckEditor) return;
  window.__deckEditor = true;

  var ACCENT = '#6b8cff';
  var INLINE = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, BR: 1 };
  var NOT_TEXT = /^(INPUT|TEXTAREA|SELECT|IMG|VIDEO|AUDIO|SVG|CANVAS|IFRAME)$/;
  var sel = null;
  var hoverEl = null;
  var editing = null;
  var editingBefore = '';
  var selBox, hoverBox;

  function post(m) { try { parent.postMessage(m, '*'); } catch (e) {} }
  function slideEls() { return Array.prototype.slice.call(document.querySelectorAll('.slide')); }

  // ---- alamat elemen: indeks slide + indeks anak-elemen dari slide
  function addressOf(el) {
    var s = el.closest('.slide');
    if (!s) return null;
    var path = [];
    var cur = el;
    while (cur !== s) {
      var p = cur.parentElement;
      if (!p) return null;
      path.unshift(Array.prototype.indexOf.call(p.children, cur));
      cur = p;
    }
    return { slide: slideEls().indexOf(s), path: path };
  }
  function byAddress(a) {
    var cur = slideEls()[a.slide];
    for (var i = 0; cur && i < a.path.length; i++) cur = cur.children[a.path[i]];
    return cur || null;
  }

  function isTextual(el) {
    for (var i = 0; i < el.children.length; i++) if (!INLINE[el.children[i].tagName]) return false;
    return true;
  }
  function canEditText(el) {
    return !el.classList.contains('slide') && !NOT_TEXT.test(el.tagName.toUpperCase()) &&
      isTextual(el) && (el.textContent || '').trim() !== '';
  }
  function kindOf(el) {
    var t = el.tagName.toLowerCase();
    if (el.classList.contains('slide')) return 'slide';
    if (t === 'img' || t === 'svg') return 'image';
    if (t === 'video') return 'video';
    if (t === 'audio') return 'audio';
    if (t === 'button' || t === 'a' || el.classList.contains('btn')) return 'button';
    return canEditText(el) ? 'text' : 'box';
  }

  function describe(el) {
    var a = addressOf(el);
    var cs = getComputedStyle(el);
    var editable = canEditText(el);
    return {
      type: 'edit:select', slide: a.slide, path: a.path, tag: el.tagName.toLowerCase(), kind: kindOf(el),
      editable: editable, text: editable ? (el.textContent || '').slice(0, 2000) : '',
      p: {
        fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle,
        textDecoration: cs.textDecorationLine, color: cs.color, backgroundColor: cs.backgroundColor,
        textAlign: cs.textAlign, lineHeight: cs.lineHeight, width: el.offsetWidth + 'px',
        borderRadius: cs.borderRadius, padding: cs.padding, opacity: cs.opacity, objectFit: cs.objectFit,
        justifyContent: cs.justifyContent
      },
      attrs: {
        src: el.getAttribute('src'), alt: el.getAttribute('alt'), anim: el.getAttribute('data-anim'),
        delay: el.style.getPropertyValue('--delay') || '', controls: el.hasAttribute('controls'),
        loop: el.hasAttribute('loop'), muted: el.hasAttribute('muted'), autoplay: el.hasAttribute('data-autoplay'),
        goto: el.getAttribute('data-goto')
      }
    };
  }

  // ---- overlay (di luar #stage agar tidak memengaruhi pemetaan sumber)
  function mkBox(css) {
    var d = document.createElement('div');
    d.setAttribute('data-deck-editor', '');
    d.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;box-sizing:border-box;display:none;' + css;
    document.documentElement.appendChild(d);
    return d;
  }
  function place(box, el) {
    if (!el || !el.isConnected || !el.getClientRects().length) { box.style.display = 'none'; return; }
    var r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
  }
  function loop() {
    place(selBox, sel);
    place(hoverBox, hoverEl && hoverEl !== sel ? hoverEl : null);
    requestAnimationFrame(loop);
  }

  function select(el) {
    if (editing && editing !== el) endEdit(true);
    sel = el;
    post(describe(el));
  }
  function clearSel() {
    if (editing) endEdit(true);
    sel = null;
    post({ type: 'edit:select', none: true });
  }
  function refresh() { if (sel && sel.isConnected) post(describe(sel)); }

  // ---- edit teks langsung
  function clean(root) {
    var out = '';
    function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    (function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) out += esc(c.nodeValue);
        else if (c.nodeType === 1) {
          var t = c.tagName;
          if (t === 'BR') out += '<br>';
          else if (INLINE[t]) { var l = t.toLowerCase(); out += '<' + l + '>'; walk(c); out += '</' + l + '>'; }
          else if (t === 'DIV' || t === 'P') { if (out && !/<br>$/.test(out)) out += '<br>'; walk(c); }
          else walk(c);
        }
      }
    })(root);
    return out.replace(/(<br>)+$/, '');
  }
  function startEdit(el) {
    if (editing || !canEditText(el)) return;
    select(el);
    editing = el;
    editingBefore = el.innerHTML;
    el.setAttribute('contenteditable', 'true');
    el.addEventListener('blur', onBlur);
    el.focus();
    var r = document.createRange();
    r.selectNodeContents(el);
    var s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    post({ type: 'edit:editing', on: true });
  }
  function onBlur() { endEdit(true); }
  function endEdit(commit) {
    if (!editing) return;
    var el = editing;
    editing = null;
    el.removeEventListener('blur', onBlur);
    el.removeAttribute('contenteditable');
    var html = clean(el);
    if (commit && el.innerHTML !== editingBefore) {
      el.innerHTML = html;
      var a = addressOf(el);
      if (a) post({ type: 'edit:text', slide: a.slide, path: a.path, html: html });
    } else {
      el.innerHTML = editingBefore;
    }
    post({ type: 'edit:editing', on: false });
    if (el === sel) refresh();
  }

  // ---- pemilihan target dari event
  function pick(e) {
    var t = e.target;
    if (!(t instanceof Element)) return null;
    var svg = t.closest('svg');
    while (svg && svg.parentElement && svg.parentElement.closest('svg')) svg = svg.parentElement.closest('svg');
    if (svg) t = svg;
    return t.closest('.slide') ? t : null;
  }

  function stop(e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
  function insideEditing(e) { return editing && editing.contains(e.target); }

  ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'contextmenu', 'dragstart'].forEach(function (type) {
    window.addEventListener(type, function (e) { if (!insideEditing(e)) stop(e); }, true);
  });
  window.addEventListener('click', function (e) {
    if (insideEditing(e)) return;
    stop(e);
    var t = pick(e);
    if (t) select(t); else if (editing) endEdit(true);
  }, true);
  window.addEventListener('dblclick', function (e) {
    if (insideEditing(e)) return;
    stop(e);
    var t = pick(e);
    if (t) startEdit(t);
  }, true);
  window.addEventListener('mousemove', function (e) { if (!editing) hoverEl = pick(e); }, true);
  document.addEventListener('mouseleave', function () { hoverEl = null; });

  document.addEventListener('paste', function (e) {
    if (!editing) return;
    e.preventDefault();
    var t = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, t);
  }, true);

  window.addEventListener('keydown', function (e) {
    var mod = e.metaKey || e.ctrlKey;
    var k = (e.key || '').toLowerCase();
    // Simpan (Cmd/Ctrl+S): berlaku juga saat sedang mengetik; teks dikomit dulu (blur) agar ikut tersimpan.
    if (mod && k === 's') { stop(e); if (editing) editing.blur(); post({ type: 'edit:key', key: 'save' }); return; }
    if (editing) {
      if (k === 'escape') { stop(e); editing.blur(); return; }
      if (k === 'enter') { stop(e); document.execCommand('insertLineBreak'); return; }
      e.stopImmediatePropagation(); // jangan biarkan panah/spasi memindah slide saat mengetik
      return;
    }
    if (mod && k === 'z') { stop(e); post({ type: 'edit:key', key: e.shiftKey ? 'redo' : 'undo' }); return; }
    if (mod && k === 'd') { stop(e); post({ type: 'edit:key', key: 'duplicate' }); return; }
    if (sel && (k === 'delete' || k === 'backspace') && !sel.classList.contains('slide')) { stop(e); post({ type: 'edit:key', key: 'delete' }); return; }
    if (sel && k === 'enter' && canEditText(sel)) { stop(e); startEdit(sel); return; }
    if (sel && k === 'escape') clearSel();
  }, true);

  // ---- perintah dari host
  window.addEventListener('message', function (e) {
    if (e.source !== parent || !e.data) return;
    var m = e.data;
    var el;
    if (m.type === 'edit:apply') {
      el = byAddress(m);
      if (!el) return;
      var k;
      if (m.style) for (k in m.style) { if (m.style[k] === null) el.style.removeProperty(k); else el.style.setProperty(k, m.style[k]); }
      if (m.attrs) for (k in m.attrs) { if (m.attrs[k] === null) el.removeAttribute(k); else el.setAttribute(k, m.attrs[k]); }
      if (el === sel) refresh();
    } else if (m.type === 'edit:theme') {
      document.documentElement.style.setProperty(String(m.name), String(m.value));
      refresh();
    } else if (m.type === 'edit:reselect') {
      el = byAddress(m);
      if (el) select(el);
    } else if (m.type === 'edit:format') {
      if (editing && /^(bold|italic|underline)$/.test(m.cmd)) document.execCommand(m.cmd);
    } else if (m.type === 'edit:blur') {
      clearSel();
    }
  });

  document.addEventListener('slidechange', function () {
    if (editing) endEdit(true);
    if (sel) clearSel();
    hoverEl = null;
  });

  function init() {
    var st = document.createElement('style');
    st.setAttribute('data-deck-editor', '');
    st.textContent = 'html,html *{cursor:default!important;-webkit-user-select:none!important;user-select:none!important}' +
      '[contenteditable="true"],[contenteditable="true"] *{cursor:text!important;-webkit-user-select:text!important;user-select:text!important;outline:none!important}';
    document.documentElement.appendChild(st);
    selBox = mkBox('border:2px solid ' + ACCENT + ';border-radius:3px;box-shadow:0 0 0 1px rgba(0,0,0,.35)');
    hoverBox = mkBox('border:1px dashed ' + ACCENT + ';border-radius:3px;opacity:.85');
    requestAnimationFrame(loop);
    post({ type: 'edit:ready' });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
