// Pure connector geometry for flowcharts, shared by the live editor (editor.js) and checked against
// src/lib/flowchart.ts by tests/flow-geom.test.ts (both must produce identical output, because the source is
// rewritten by TypeScript while the preview is updated live by this file). No DOM access. Concatenated in front
// of editor.js in `?mode=edit`; exposes one global: DeckFlow. Boxes are {left, top, width, height} in stage px.
var DeckFlow = (function () {
  function round(n) { return Math.round(n * 10) / 10; }

  // Orthogonal path from the edge of box `a` to the edge of box `b`, arrowhead (triangle) at `b`.
  function edge(a, b) {
    var ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
    var bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    var dx = bc.x - ac.x, dy = bc.y - ac.y;
    var horizontal = Math.abs(dx) / (a.width / 2 + b.width / 2 || 1) >= Math.abs(dy) / (a.height / 2 + b.height / 2 || 1);
    var pts, dir;
    if (horizontal) {
      var s = dx >= 0 ? 1 : -1;
      var x1 = ac.x + (s * a.width) / 2, x2 = bc.x - (s * b.width) / 2, xm = (x1 + x2) / 2;
      pts = [[x1, ac.y], [xm, ac.y], [xm, bc.y], [x2, bc.y]];
      dir = [s, 0];
    } else {
      var t = dy >= 0 ? 1 : -1;
      var y1 = ac.y + (t * a.height) / 2, y2 = bc.y - (t * b.height) / 2, ym = (y1 + y2) / 2;
      pts = [[ac.x, y1], [ac.x, ym], [bc.x, ym], [bc.x, y2]];
      dir = [0, t];
    }
    var tip = pts[pts.length - 1];
    var SIZE = 16, HALF = 8;
    var base = [tip[0] - dir[0] * SIZE, tip[1] - dir[1] * SIZE];
    var nx = -dir[1], ny = dir[0];
    var head = [tip, [base[0] + nx * HALF, base[1] + ny * HALF], [base[0] - nx * HALF, base[1] - ny * HALF]]
      .map(function (p) { return round(p[0]) + ',' + round(p[1]); }).join(' ');
    pts[pts.length - 1] = base;
    var clean = pts.filter(function (p, i) { return i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]; });
    var d = clean.map(function (p, i) { return (i ? 'L' : 'M') + round(p[0]) + ' ' + round(p[1]); }).join(' ');
    var first = clean[0], second = clean[1] || clean[0];
    var ux = Math.sign(second[0] - first[0]), uy = Math.sign(second[1] - first[1]);
    if (!ux && !uy) { ux = dir[0]; uy = dir[1]; }
    return { d: d, head: head, label: { x: round(first[0] + ux * 30 + uy * 18), y: round(first[1] + uy * 30 - ux * 18) } };
  }

  return { edge: edge };
})();
