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

  // Mode edit: tanpa animasi (masuk slide, transisi). Elemen langsung tampil di keadaan akhir, jadi sisipan,
  // geser, dan muat ulang tidak memutar ulang animasi dan tidak perlu menunggunya selesai.
  (function () {
    var st = document.createElement('style');
    st.setAttribute('data-deck-editor', '');
    st.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
    (document.head || document.documentElement).appendChild(st);
  })();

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

  // ---- geometri (mulai/ukuran/rotasi dalam px stage 1920x1080)
  var G = DeckGeom;
  function stageEl() { return document.getElementById('stage'); }
  function scaleOf() {
    var st = stageEl();
    if (!st || !st.offsetWidth) return 1;
    var k = st.getBoundingClientRect().width / st.offsetWidth;
    return k > 0 ? k : 1;
  }
  function rotOf(el) { var r = getComputedStyle(el).rotate; return r && r !== 'none' ? G.px(r, 0) : 0; }
  // Node diagram: anak langsung [data-flow] ber-data-node. Posisinya `absolute` dengan left/top inline.
  function isFlowNode(el) { var p = el.parentElement; return !!p && p.hasAttribute('data-flow') && el.hasAttribute('data-node'); }
  function usesOffset(el, cs) { return cs.position === 'relative' || (cs.position === 'absolute' && isFlowNode(el)); }
  // Panah diagram: hitung ulang `<g data-from data-to>` dari kotak node saat ini (sama dengan yang ditulis ke sumber).
  function flowBox(n) {
    var cs = getComputedStyle(n);
    return { left: G.px(n.style.left, G.px(cs.left, 0)), top: G.px(n.style.top, G.px(cs.top, 0)),
      width: G.px(n.style.width, n.offsetWidth), height: G.px(n.style.height, n.offsetHeight) };
  }
  function rerouteFlow(node) {
    var flow = node && node.parentElement;
    if (!flow || !flow.hasAttribute('data-flow')) return;
    var boxes = {}, i;
    for (i = 0; i < flow.children.length; i++) {
      var c = flow.children[i], id = c.getAttribute('data-node');
      if (id) boxes[id] = flowBox(c);
    }
    var edges = flow.querySelectorAll(':scope > svg[data-flow-edges] > g[data-from][data-to]');
    for (i = 0; i < edges.length; i++) {
      var g = edges[i], a = boxes[g.getAttribute('data-from')], b = boxes[g.getAttribute('data-to')];
      if (!a || !b) continue;
      var r = DeckFlow.edge(a, b);
      var path = g.querySelector('path'), head = g.querySelector('polygon'), text = g.querySelector('text');
      if (path) path.setAttribute('d', r.d);
      if (head) head.setAttribute('points', r.head);
      if (text) { text.setAttribute('x', r.label.x); text.setAttribute('y', r.label.y); }
    }
  }
  function isFlexParent(el) { var p = el.parentElement; return !!p && /flex/.test(getComputedStyle(p).display); }
  var REPLACED = /^(IMG|VIDEO|AUDIO|SVG|CANVAS|IFRAME|INPUT|TEXTAREA|SELECT|BUTTON)$/;
  function geoLimits(el) {
    var cs = getComputedStyle(el);
    var isSlide = el.classList.contains('slide');
    var flowNode = isFlowNode(el) && cs.position === 'absolute';
    var moveOk = !isSlide && (cs.position === 'static' || cs.position === 'relative' || flowNode);
    var inline = cs.display === 'inline' && !REPLACED.test(el.tagName.toUpperCase());
    // Konektor dihitung dari kotak tegak node, jadi node diagram tidak boleh diputar.
    return { move: moveOk, resize: moveOk && !inline, rotate: moveOk && !inline && !flowNode };
  }
  function sizeOf(el) {
    var w = el.offsetWidth, h = el.offsetHeight;
    if (!w && !h) { var r = el.getBoundingClientRect(), k = scaleOf(); w = r.width / k; h = r.height / k; }
    return { w: w, h: h };
  }
  function zRange(el) {
    var s = el.closest('.slide'), lo = 0, hi = 0;
    if (s) {
      var all = s.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) {
        var z = parseInt(getComputedStyle(all[i]).zIndex, 10);
        if (isFinite(z)) { if (z < lo) lo = z; if (z > hi) hi = z; }
      }
    }
    return { lo: lo, hi: hi };
  }
  function geoOf(el) {
    var cs = getComputedStyle(el), lim = geoLimits(el), sz = sizeOf(el), z = zRange(el);
    var zi = parseInt(cs.zIndex, 10);
    return {
      canMove: lim.move, canResize: lim.resize, canRotate: lim.rotate,
      left: usesOffset(el, cs) ? Math.round(G.px(cs.left, 0) * 100) / 100 : 0,
      top: usesOffset(el, cs) ? Math.round(G.px(cs.top, 0) * 100) / 100 : 0,
      w: Math.round(sz.w * 100) / 100, h: Math.round(sz.h * 100) / 100, rotate: rotOf(el),
      extraW: cs.boxSizing === 'border-box' ? 0 : G.px(cs.paddingLeft) + G.px(cs.paddingRight) + G.px(cs.borderLeftWidth) + G.px(cs.borderRightWidth),
      extraH: cs.boxSizing === 'border-box' ? 0 : G.px(cs.paddingTop) + G.px(cs.paddingBottom) + G.px(cs.borderTopWidth) + G.px(cs.borderBottomWidth),
      position: cs.position, z: isFinite(zi) ? zi : null, zMin: z.lo, zMax: z.hi, flexParent: isFlexParent(el),
      sized: !!(el.style.width || el.style.height), moved: !!(el.style.left || el.style.top || el.style.rotate || el.style.zIndex || el.style.position)
    };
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
        justifyContent: cs.justifyContent, borderColor: cs.borderTopColor, borderWidth: cs.borderTopWidth
      },
      geo: geoOf(el),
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
  var HANDLE_CSS = 'position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;box-sizing:border-box;background:#fff;border:1.5px solid ' + ACCENT + ';border-radius:2px;pointer-events:auto;';
  var HPOS = { nw: [0, 0], n: [50, 0], ne: [100, 0], w: [0, 50], e: [100, 50], sw: [0, 100], s: [50, 100], se: [100, 100] };
  var HCURSOR = { nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew' };
  function buildHandles() {
    G.HANDLES.forEach(function (h) {
      var d = document.createElement('div');
      d.setAttribute('data-deck-handle', h);
      d.style.cssText = HANDLE_CSS + 'left:' + HPOS[h][0] + '%;top:' + HPOS[h][1] + '%;cursor:' + HCURSOR[h] + '-resize!important';
      selBox.appendChild(d);
    });
    var stem = document.createElement('div');
    stem.setAttribute('data-deck-handle', 'stem');
    stem.style.cssText = 'position:absolute;left:50%;top:-22px;width:1.5px;height:22px;margin-left:-.75px;background:' + ACCENT + ';pointer-events:none';
    selBox.appendChild(stem);
    var r = document.createElement('div');
    r.setAttribute('data-deck-handle', 'rotate');
    r.style.cssText = HANDLE_CSS + 'left:50%;top:-22px;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;cursor:grab!important';
    selBox.appendChild(r);
    // Titik hubung diagram: tarik dari sini ke bentuk lain untuk membuat panah. Hanya tampil pada node diagram.
    ['n', 'e', 's', 'w'].forEach(function (side) {
      var p = document.createElement('div');
      p.setAttribute('data-deck-port', side);
      var pos = { n: 'left:50%;top:-26px', s: 'left:50%;top:calc(100% + 26px)', w: 'left:-26px;top:50%', e: 'left:calc(100% + 26px);top:50%' }[side];
      p.style.cssText = 'position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;box-sizing:border-box;border-radius:50%;background:' + ACCENT + ';border:2px solid #fff;pointer-events:auto;cursor:crosshair!important;display:none;' + pos;
      selBox.appendChild(p);
    });
  }
  // Kotak seleksi mengikuti rotasi elemen: pusat dari getBoundingClientRect, ukuran dari offsetWidth x skala.
  function placeSel(el) {
    var rot = el && el.isConnected ? rotOf(el) : 0;
    if (!rot) { place(selBox, el); } else {
      if (!el.getClientRects().length) { selBox.style.display = 'none'; }
      else {
        var r = el.getBoundingClientRect(), sz = sizeOf(el), k = scaleOf();
        selBox.style.display = 'block';
        selBox.style.width = sz.w * k + 'px';
        selBox.style.height = sz.h * k + 'px';
        selBox.style.left = r.left + r.width / 2 - (sz.w * k) / 2 + 'px';
        selBox.style.top = r.top + r.height / 2 - (sz.h * k) / 2 + 'px';
      }
    }
    selBox.style.transform = rot ? 'rotate(' + rot + 'deg)' : '';
    var lim = el && el.isConnected ? geoLimits(el) : { resize: false, rotate: false };
    var show = !gesture || gesture.mode !== 'move';
    for (var i = 0; i < selBox.children.length; i++) {
      var c = selBox.children[i], h = c.getAttribute('data-deck-handle');
      if (c.hasAttribute('data-deck-port')) { c.style.display = el && el.isConnected && isFlowNode(el) && !gesture && !link ? '' : 'none'; continue; }
      var on = show && (h === 'rotate' || h === 'stem' ? lim.rotate : lim.resize);
      c.style.display = on ? '' : 'none';
    }
  }
  function loop() {
    placeSel(sel);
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


  // ---- gestur geser / ubah ukuran / putar. Didaftarkan SEBELUM blok stop() di bawah (urutan listener capture).
  var gesture = null;
  var textScalePref = true;  // pilihan Inspector: resize teks menskalakan font-size (host mengirim edit:prefs)
  var snapshot = null;       // {slide, path, style} terakhir, untuk edit:revert bila host menolak
  var suppressClick = 0;
  var DRAG_PX = 4;
  var guideEls = [];

  function stageRect(el) {
    var st = stageEl().getBoundingClientRect(), k = scaleOf(), r = el.getBoundingClientRect();
    return { x: (r.left - st.left) / k, y: (r.top - st.top) / k, w: r.width / k, h: r.height / k };
  }
  function snapTargets(el) {
    var out = [], s = el.closest('.slide');
    if (!s) return out;
    out.push(stageRect(s));
    var all = s.querySelectorAll('*'), n = 0;
    for (var i = 0; i < all.length && n < 80; i++) {
      var o = all[i];
      if (o === el || el.contains(o) || o.contains(el) || o.hasAttribute('data-deck-editor') || !o.getClientRects().length) continue;
      var r = stageRect(o);
      if (r.w < 4 || r.h < 4) continue;
      out.push(r);
      n++;
    }
    return out;
  }
  function guideAt(i, vertical, pos) {
    var g = guideEls[i];
    if (!g) {
      g = document.createElement('div');
      g.setAttribute('data-deck-editor', '');
      g.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;background:#ff4d8d;display:none';
      document.documentElement.appendChild(g);
      guideEls[i] = g;
    }
    var st = stageEl().getBoundingClientRect(), k = scaleOf();
    g.style.display = 'block';
    if (vertical) { g.style.left = st.left + pos * k + 'px'; g.style.top = st.top + 'px'; g.style.width = '1px'; g.style.height = st.height + 'px'; }
    else { g.style.top = st.top + pos * k + 'px'; g.style.left = st.left + 'px'; g.style.height = '1px'; g.style.width = st.width + 'px'; }
  }
  function showGuides(gd) {
    var i = 0;
    if (gd) { gd.x.forEach(function (v) { guideAt(i++, true, v); }); gd.y.forEach(function (v) { guideAt(i++, false, v); }); }
    for (; i < guideEls.length; i++) guideEls[i].style.display = 'none';
  }

  function beginGesture(e, el, mode, handle) {
    var cs = getComputedStyle(el), sz = sizeOf(el), k = scaleOf();
    var rect = el.getBoundingClientRect();
    gesture = {
      el: el, mode: mode, handle: handle, id: e.pointerId, x0: e.clientX, y0: e.clientY, started: false, k: k,
      before: el.getAttribute('style'), pos: cs.position,
      left: usesOffset(el, cs) ? G.px(cs.left, 0) : 0, top: usesOffset(el, cs) ? G.px(cs.top, 0) : 0,
      w: sz.w, h: sz.h, rot: rotOf(el), cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2,
      borderBox: cs.boxSizing === 'border-box', flex: isFlexParent(el),
      extra: {
        w: G.px(cs.paddingLeft) + G.px(cs.paddingRight) + G.px(cs.borderLeftWidth) + G.px(cs.borderRightWidth),
        h: G.px(cs.paddingTop) + G.px(cs.paddingBottom) + G.px(cs.borderTopWidth) + G.px(cs.borderBottomWidth)
      },
      box: stageRect(el), targets: null, kind: kindOf(el), result: null, fs: G.px(cs.fontSize, 16)
    };
  }
  function setLive(el, style) {
    for (var k in style) { if (style[k] === null) el.style.removeProperty(k); else el.style.setProperty(k, style[k]); }
  }
  function updateGesture(e) {
    var g = gesture;
    if (!g) return;
    var dxs = e.clientX - g.x0, dys = e.clientY - g.y0;
    if (!g.started) {
      if (Math.hypot(dxs, dys) < (g.mode === 'move' ? DRAG_PX : 2)) return;
      g.started = true;
      if (g.mode === 'move') g.targets = snapTargets(g.el);
    }
    var out = {}, d = { dx: dxs / g.k, dy: dys / g.k };
    if (g.mode === 'move') {
      var dx = d.dx, dy = d.dy, gd = null;
      if (!e.altKey && g.targets) {
        var sn = G.snap({ x: g.box.x + dx, y: g.box.y + dy, w: g.box.w, h: g.box.h }, g.targets, 6 / g.k);
        dx += sn.dx; dy += sn.dy; gd = sn.guides;
      }
      showGuides(gd);
      out = { left: G.round(g.left + dx) + 'px', top: G.round(g.top + dy) + 'px' };
    } else if (g.mode === 'resize') {
      var imgLike = g.kind === 'image' || g.kind === 'video';
      // Teks (bila opsi skala teks aktif): pegangan sudut dan pegangan atas/bawah menskalakan ukuran huruf (rasio terkunci) agar teks
      // mengisi kotak seleksi (seperti editor kanvas); pegangan kiri/kanan hanya mengubah lebar sehingga teks mengalir ulang.
      var scaleText = textScalePref && g.kind === 'text' && (g.handle.length === 2 || /[ns]/.test(g.handle)) && !isFlowNode(g.el);
      // Atas/bawah: lebar tetap, ukuran huruf dicari sampai tinggi teks (yang mengalir ulang) sama dengan tinggi tarikan.
      var vert = scaleText && g.handle.length === 1;
      var lock = vert ? false : scaleText ? true : imgLike ? !e.shiftKey : e.shiftKey;
      var r = G.resize(g.handle, { w: g.w, h: g.h, rotate: g.rot }, d, { lock: lock, min: 8 });
      var css = G.cssSize({ w: r.w, h: r.h }, g.borderBox, g.extra);
      if (/[ew]/.test(g.handle) || (lock && /[ns]/.test(g.handle))) out.width = css.width + 'px';
      if (/[ns]/.test(g.handle) || (lock && /[ew]/.test(g.handle))) out.height = css.height + 'px';
      if (g.handle.length === 2) { out.width = css.width + 'px'; out.height = css.height + 'px'; }
      if (vert) {
        var lo = 8, hi = 400;
        g.el.style.removeProperty('height');
        for (var it = 0; it < 14; it++) {
          var mid = (lo + hi) / 2;
          g.el.style.setProperty('font-size', mid + 'px');
          if (g.el.offsetHeight > r.h) hi = mid; else lo = mid;
        }
        out['font-size'] = G.round(lo, 1) + 'px';
        out.height = null;
      } else if (scaleText) {
        var fs = Math.max(8, Math.min(400, g.fs * (r.w / g.w)));
        out['font-size'] = G.round(fs, 1) + 'px';
        out.height = null; // tinggi mengikuti teks
      }
      // Skala teks mati: kotak ukuran bebas memotong teks yang tidak muat.
      if (g.kind === 'text' && !scaleText && !isFlowNode(g.el)) out.overflow = 'hidden';
      out.left = G.round(g.left) + 'px';
      out.top = G.round(g.top) + 'px';
      if (g.flex) out.flex = 'none';
    } else {
      var ang = G.rotation(g.cx, g.cy, e.clientX, e.clientY, e.shiftKey ? 15 : 0);
      out.rotate = Math.abs(ang) < 0.05 ? null : ang + 'deg';
    }
    if (g.pos === 'static' && g.mode === 'rotate' && out.rotate !== null) out.position = 'relative';
    g.result = out;
    if (g.pos === 'static' && g.mode !== 'rotate') out.position = 'relative';
    setLive(g.el, out);
    if (g.mode === 'resize') {
      // The layout may re-centre a resized box (flex/grid, margins). Measure where the box really is and
      // move left/top so the opposite corner/edge stays put on screen.
      var nr = vert ? { w: g.w, h: g.el.offsetHeight } : G.resize(g.handle, { w: g.w, h: g.h, rotate: g.rot }, d, { lock: lock, min: 8 });
      var want = G.anchor(g.handle, nr.w, nr.h, g.rot);
      var was = G.anchor(g.handle, g.w, g.h, g.rot);
      var rect = g.el.getBoundingClientRect();
      var cxNow = rect.left + rect.width / 2, cyNow = rect.top + rect.height / 2;
      var tx = g.cx + (was.x - want.x) * g.k, ty = g.cy + (was.y - want.y) * g.k;
      out.left = G.round(g.left + (tx - cxNow) / g.k) + 'px';
      out.top = G.round(g.top + (ty - cyNow) / g.k) + 'px';
      setLive(g.el, { left: out.left, top: out.top });
    }
    if (isFlowNode(g.el)) rerouteFlow(g.el);
  }
  function restoreStyle(el, text) {
    if (text === null || text === undefined) el.removeAttribute('style'); else el.setAttribute('style', text);
    if (isFlowNode(el)) rerouteFlow(el);
  }
  function endGesture(commit) {
    var g = gesture;
    if (!g) return;
    gesture = null;
    showGuides(null);
    if (!g.started) return;
    suppressClick = Date.now() + 150;
    if (!commit || !g.result) { restoreStyle(g.el, g.before); return; }
    var a = addressOf(g.el);
    if (!a) return;
    snapshot = { slide: a.slide, path: a.path, style: g.before };
    post({ type: 'edit:style', slide: a.slide, path: a.path, style: JSON.parse(JSON.stringify(g.result)) });
    refresh();
  }

  // ---- hubungkan node diagram: tarik dari titik hubung ke node lain di diagram yang sama
  var link = null;
  var linkSvg = null, linkLine = null, linkBox = null;
  function ensureLinkUi() {
    if (linkSvg) return;
    linkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    linkSvg.setAttribute('data-deck-editor', '');
    linkSvg.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646;display:none';
    linkLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    linkLine.setAttribute('stroke', ACCENT);
    linkLine.setAttribute('stroke-width', '3');
    linkLine.setAttribute('stroke-dasharray', '8 6');
    linkSvg.appendChild(linkLine);
    document.documentElement.appendChild(linkSvg);
    linkBox = mkBox('border:3px solid #22c55e;border-radius:6px;');
  }
  function linkTargetAt(x, y) {
    var els = document.elementsFromPoint(x, y);
    for (var i = 0; i < els.length; i++) {
      var n = els[i].closest && els[i].closest('[data-node]');
      if (n && !n.hasAttribute('data-deck-editor') && n !== link.el && n.parentElement === link.el.parentElement) return n;
    }
    return null;
  }
  function beginLink(e) {
    if (!sel || !isFlowNode(sel)) return;
    ensureLinkUi();
    var r = sel.getBoundingClientRect();
    link = { el: sel, id: e.pointerId, x0: r.left + r.width / 2, y0: r.top + r.height / 2, target: null };
    linkLine.setAttribute('x1', link.x0); linkLine.setAttribute('y1', link.y0);
    linkLine.setAttribute('x2', e.clientX); linkLine.setAttribute('y2', e.clientY);
    linkSvg.style.display = 'block';
  }
  function updateLink(e) {
    linkLine.setAttribute('x2', e.clientX); linkLine.setAttribute('y2', e.clientY);
    link.target = linkTargetAt(e.clientX, e.clientY);
    place(linkBox, link.target);
  }
  function endLink(commit) {
    var l = link;
    if (!l) return;
    link = null;
    linkSvg.style.display = 'none';
    linkBox.style.display = 'none';
    suppressClick = Date.now() + 150;
    if (!commit || !l.target) return;
    var from = addressOf(l.el), to = addressOf(l.target);
    if (from && to) post({ type: 'edit:connect', from: from, to: to });
  }

  window.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || editing || gesture || link) return;
    if (e.target instanceof Element && e.target.hasAttribute('data-deck-port')) { beginLink(e); return; }
    var h = e.target instanceof Element ? e.target.getAttribute('data-deck-handle') : null;
    if (h && sel) { beginGesture(e, sel, h === 'rotate' ? 'rotate' : 'resize', h); return; }
    var t = pick(e);
    if (!t || t.classList.contains('slide')) return;
    var target = sel && (t === sel || sel.contains(t)) ? sel : t;
    if (!geoLimits(target).move) return;
    if (target !== sel) select(target);
    beginGesture(e, target, 'move', null);
  }, true);
  window.addEventListener('pointermove', function (e) {
    if (link && e.pointerId === link.id) updateLink(e);
    else if (gesture && e.pointerId === gesture.id) updateGesture(e);
  }, true);
  window.addEventListener('pointerup', function (e) {
    if (link && e.pointerId === link.id) { updateLink(e); endLink(true); }
    else if (gesture && e.pointerId === gesture.id) { updateGesture(e); endGesture(true); }
  }, true);
  window.addEventListener('pointercancel', function () { endGesture(false); endLink(false); }, true);
  window.addEventListener('blur', function () { endGesture(false); endLink(false); });

  ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'contextmenu', 'dragstart'].forEach(function (type) {
    window.addEventListener(type, function (e) { if (!insideEditing(e)) stop(e); }, true);
  });
  window.addEventListener('click', function (e) {
    if (insideEditing(e)) return;
    stop(e);
    if (suppressClick && Date.now() < suppressClick) { suppressClick = 0; return; }
    var t = pick(e);
    if (t) select(t); else if (editing) endEdit(true);
  }, true);
  window.addEventListener('dblclick', function (e) {
    if (insideEditing(e)) return;
    stop(e);
    suppressClick = 0;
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
    if (gesture && k === 'escape') { stop(e); endGesture(false); return; }
    if (link && k === 'escape') { stop(e); endLink(false); return; }
    if (sel && /^arrow(left|right|up|down)$/.test(k) && !mod && !e.altKey && geoLimits(sel).move) { stop(e); nudge(k, e.shiftKey ? 10 : 1); return; }
    if (mod && k === 'z') { stop(e); post({ type: 'edit:key', key: e.shiftKey ? 'redo' : 'undo' }); return; }
    if (mod && k === 'd') { stop(e); post({ type: 'edit:key', key: 'duplicate' }); return; }
    if (sel && (k === 'delete' || k === 'backspace') && !sel.classList.contains('slide')) { stop(e); post({ type: 'edit:key', key: 'delete' }); return; }
    if (sel && k === 'enter' && canEditText(sel)) { stop(e); startEdit(sel); return; }
    if (sel && k === 'escape') clearSel();
  }, true);

  // Panah: geser 1 px (Shift 10 px). Tiap penekanan = satu pesan; host menggabungkan undo lewat kunci yang sama.
  function nudge(k, step) {
    var cs = getComputedStyle(sel), a = addressOf(sel);
    if (!a) return;
    var left = usesOffset(sel, cs) ? G.px(cs.left, 0) : 0, top = usesOffset(sel, cs) ? G.px(cs.top, 0) : 0;
    if (k === 'arrowleft') left -= step; else if (k === 'arrowright') left += step;
    else if (k === 'arrowup') top -= step; else top += step;
    var out = {};
    if (cs.position === 'static') out.position = 'relative';
    if (k === 'arrowleft' || k === 'arrowright') out.left = G.round(left) + 'px'; else out.top = G.round(top) + 'px';
    snapshot = { slide: a.slide, path: a.path, style: sel.getAttribute('style') };
    setLive(sel, out);
    if (isFlowNode(sel)) rerouteFlow(sel);
    post({ type: 'edit:style', slide: a.slide, path: a.path, style: out, nudge: true });
    refresh();
  }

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
      if (isFlowNode(el)) rerouteFlow(el);
      if (el === sel) refresh();
    } else if (m.type === 'edit:revert') {
      // Host menolak perubahan geometri (mis. elemen buatan skrip): kembalikan gaya sebelum gestur.
      if (snapshot && snapshot.slide === m.slide && JSON.stringify(snapshot.path) === JSON.stringify(m.path)) {
        el = byAddress(m);
        if (el) { restoreStyle(el, snapshot.style); if (el === sel) refresh(); }
        snapshot = null;
      }
    } else if (m.type === 'edit:prefs') {
      textScalePref = m.textScale !== false;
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
    buildHandles();
    hoverBox = mkBox('border:1px dashed ' + ACCENT + ';border-radius:3px;opacity:.85');
    requestAnimationFrame(loop);
    post({ type: 'edit:ready' });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
