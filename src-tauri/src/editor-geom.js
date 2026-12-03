// Pure geometry for the visual editor's move/resize/rotate gestures. No DOM access, so it can be
// unit-tested (tests/editor-geom.test.ts loads it with `new Function`). It is concatenated in front of
// editor.js in `?mode=edit`, and exposes one global: DeckGeom. All lengths are stage pixels (1920x1080),
// all angles are degrees, clockwise (CSS convention).
var DeckGeom = (function () {
  var round = function (n, d) {
    var f = Math.pow(10, d == null ? 2 : d);
    var r = Math.round(n * f) / f;
    return r === 0 ? 0 : r; // never "-0"
  };
  var rad = function (deg) { return (deg * Math.PI) / 180; };
  // Rotate vector (x, y) by `deg` clockwise (screen coordinates: y grows downwards).
  var rot = function (x, y, deg) {
    var c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
    return { x: x * c - y * s, y: x * s + y * c };
  };

  // Handle name -> direction of the edge it drags: -1 (left/top), 0, +1 (right/bottom).
  var DIRS = {
    nw: [-1, -1], n: [0, -1], ne: [1, -1],
    w: [-1, 0], e: [1, 0],
    sw: [-1, 1], s: [0, 1], se: [1, 1],
  };

  // Resize from a handle while the opposite corner/edge stays fixed on screen, also when rotated.
  // start: {w, h, rotate}; d: {dx, dy} pointer movement in stage px (screen axes).
  // opts: {lock: keep the aspect ratio, min: smallest side}.
  // Returns {w, h, dLeft, dTop}: the new outer size and how far left/top (layout offsets) must move
  // (relative to the box simply being resized in place).
  function resize(handle, start, d, opts) {
    var dir = DIRS[handle];
    if (!dir) return { w: start.w, h: start.h, dLeft: 0, dTop: 0 };
    opts = opts || {};
    var min = opts.min == null ? 8 : opts.min;
    var a = rot(d.dx, d.dy, -(start.rotate || 0)); // movement in the element's own axes
    var w = dir[0] ? start.w + dir[0] * a.x : start.w;
    var h = dir[1] ? start.h + dir[1] * a.y : start.h;
    if (opts.lock && start.w > 0 && start.h > 0) {
      var ratio = start.w / start.h;
      if (dir[0] && dir[1]) {
        var s = Math.max(w / start.w, h / start.h);
        w = start.w * s;
        h = start.h * s;
      } else if (dir[0]) {
        h = w / ratio;
      } else {
        w = h * ratio;
      }
    }
    // Clamp to the minimum without breaking the ratio.
    if (w < min || h < min) {
      if (opts.lock && start.w > 0 && start.h > 0) {
        var k = Math.max(min / start.w, min / start.h);
        w = start.w * k;
        h = start.h * k;
      } else {
        w = Math.max(w, min);
        h = Math.max(h, min);
      }
    }
    // The anchor (opposite side) in the box's own axes, relative to its centre, before and after.
    var ax = -dir[0] * (start.w / 2), ay = -dir[1] * (start.h / 2);
    var nx = -dir[0] * (w / 2), ny = -dir[1] * (h / 2);
    // The anchor must stay put on screen, so the centre has to move by R(anchor - anchor'). Changing
    // width/height already moves the centre of a layout box by (dw/2, dh/2) for free, so only the
    // difference has to be paid with left/top.
    var shift = rot(ax - nx, ay - ny, start.rotate || 0);
    return { w: round(w), h: round(h), dLeft: round(shift.x - (w - start.w) / 2), dTop: round(shift.y - (h - start.h) / 2) };
  }

  // Offset (own axes rotated onto the screen) from the box centre to the anchor opposite `handle`, for a
  // box of size w x h rotated by `deg`. The anchor is what stays fixed while resizing from that handle.
  function anchor(handle, w, h, deg) {
    var dir = DIRS[handle] || [0, 0];
    return rot(-dir[0] * (w / 2), -dir[1] * (h / 2), deg || 0);
  }

  // Angle of the rotate handle for a pointer at (px, py) around centre (cx, cy). The handle sits above
  // the box, so straight up = 0deg. Result in (-180, 180]. step > 0 snaps to multiples of it.
  function rotation(cx, cy, px, py, step) {
    var deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
    while (deg > 180) deg -= 360;
    while (deg <= -180) deg += 360;
    if (step > 0) deg = Math.round(deg / step) * step;
    return round(deg, 1);
  }

  // `width`/`height` style value for a wanted OUTER size, depending on box-sizing.
  // extra: {w, h} = horizontal / vertical padding + border (what content-box adds on top).
  function cssSize(outer, borderBox, extra) {
    var e = borderBox ? { w: 0, h: 0 } : extra || { w: 0, h: 0 };
    return { width: Math.max(0, round(outer.w - e.w)), height: Math.max(0, round(outer.h - e.h)) };
  }

  // Snap a moving box to targets. box: {x, y, w, h} in stage px. targets: [{x, y, w, h}] (other
  // elements, slide edges). threshold in stage px. Returns {dx, dy, guides:{x:[], y:[]}}:
  // the correction to add to the box and the coordinates of the lines to draw.
  function snap(box, targets, threshold) {
    var mx = [box.x, box.x + box.w / 2, box.x + box.w];
    var my = [box.y, box.y + box.h / 2, box.y + box.h];
    var bestX = null, bestY = null;
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i];
      var tx = [t.x, t.x + t.w / 2, t.x + t.w];
      var ty = [t.y, t.y + t.h / 2, t.y + t.h];
      for (var a = 0; a < 3; a++) {
        for (var b = 0; b < 3; b++) {
          var ex = tx[b] - mx[a];
          if (Math.abs(ex) <= threshold && (bestX === null || Math.abs(ex) < Math.abs(bestX))) bestX = ex;
          var ey = ty[b] - my[a];
          if (Math.abs(ey) <= threshold && (bestY === null || Math.abs(ey) < Math.abs(bestY))) bestY = ey;
        }
      }
    }
    var dx = bestX === null ? 0 : bestX, dy = bestY === null ? 0 : bestY;
    var guides = { x: [], y: [] };
    var eps = 0.5;
    for (var j = 0; j < targets.length; j++) {
      var u = targets[j];
      var ux = [u.x, u.x + u.w / 2, u.x + u.w];
      var uy = [u.y, u.y + u.h / 2, u.y + u.h];
      for (var p = 0; p < 3; p++) {
        for (var q = 0; q < 3; q++) {
          if (bestX !== null && Math.abs(ux[q] - (mx[p] + dx)) < eps && guides.x.indexOf(round(ux[q])) < 0) guides.x.push(round(ux[q]));
          if (bestY !== null && Math.abs(uy[q] - (my[p] + dy)) < eps && guides.y.indexOf(round(uy[q])) < 0) guides.y.push(round(uy[q]));
        }
      }
    }
    return { dx: round(dx), dy: round(dy), guides: guides };
  }

  // "12px" -> 12, "" / "auto" / garbage -> fallback.
  function px(v, fallback) {
    var n = parseFloat(v);
    return isFinite(n) ? n : fallback == null ? 0 : fallback;
  }

  return { round: round, rot: rot, resize: resize, anchor: anchor, rotation: rotation, cssSize: cssSize, snap: snap, px: px, HANDLES: Object.keys(DIRS) };
})();
