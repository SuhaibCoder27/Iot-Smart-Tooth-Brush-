/*
 * Small canvas line chart (no libraries).
 * Gaps in the data are drawn as gaps. Missing readings are never joined up
 * or filled in.
 */
(function (root) {
  'use strict';

  function cssVar(element, name, fallback) {
    var value = root.getComputedStyle(element).getPropertyValue(name).trim();
    return value || fallback;
  }

  /*
   * options:
   *   points      [{x, y}] in time order
   *   xMin, xMax  range shown on the x axis
   *   yMax        top of the y axis (4095 for the ESP32 ADC)
   *   threshold   dashed warning line (2200) or null
   *   breakGap    gap in x units after which the line is broken
   *   dim         true = draw faded (old data)
   *   leftLabel, rightLabel   text under the x axis
   *   emptyText   text when there are no points
   */
  function drawChart(canvas, options) {
    var dpr = root.devicePixelRatio || 1;
    var width = canvas.clientWidth;
    var height = canvas.clientHeight;
    if (!width || !height) return;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    var colors = {
      grid: cssVar(canvas, '--line', '#d9e2e6'),
      text: cssVar(canvas, '--text-muted', '#55656d'),
      line: cssVar(canvas, '--accent', '#0e9488'),
      bad: cssVar(canvas, '--bad', '#c0262d')
    };

    var left = 34, right = 8, top = 10, bottom = 22;
    var plotW = width - left - right;
    var plotH = height - top - bottom;
    var yMax = options.yMax || 4095;
    var xSpan = (options.xMax - options.xMin) || 1;
    var px = function (x) { return left + ((x - options.xMin) / xSpan) * plotW; };
    var py = function (y) { return top + plotH - (Math.min(Math.max(y, 0), yMax) / yMax) * plotH; };

    ctx.font = '11px -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.lineWidth = 1;
    [0, 1000, 2000, 3000, 4000].forEach(function (tick) {
      ctx.strokeStyle = colors.grid;
      ctx.beginPath();
      ctx.moveTo(left, Math.round(py(tick)) + 0.5);
      ctx.lineTo(width - right, Math.round(py(tick)) + 0.5);
      ctx.stroke();
      ctx.fillStyle = colors.text;
      ctx.fillText(String(tick), left - 5, py(tick));
    });

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = colors.text;
    ctx.fillText(options.leftLabel || '', left, height - 6);
    ctx.textAlign = 'right';
    ctx.fillText(options.rightLabel || '', width - right, height - 6);

    var points = (options.points || []).filter(function (p) {
      return p.x >= options.xMin && p.x <= options.xMax;
    });

    ctx.save();
    ctx.globalAlpha = options.dim ? 0.4 : 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var prev = points[i - 1];
      var connected = prev && (p.x - prev.x) <= (options.breakGap || Infinity);
      var high = options.threshold != null && p.y >= options.threshold;

      if (connected) {
        var segHigh = high || (options.threshold != null && prev.y >= options.threshold);
        ctx.strokeStyle = segHigh ? colors.bad : colors.line;
        ctx.lineWidth = segHigh ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(px(prev.x), py(prev.y));
        ctx.lineTo(px(p.x), py(p.y));
        ctx.stroke();
      }
      var next = points[i + 1];
      var alone = !connected && !(next && (next.x - p.x) <= (options.breakGap || Infinity));
      if (alone) {
        ctx.fillStyle = high ? colors.bad : colors.line;
        ctx.beginPath();
        ctx.arc(px(p.x), py(p.y), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    if (options.threshold != null) {
      ctx.save();
      ctx.strokeStyle = colors.bad;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(left, py(options.threshold));
      ctx.lineTo(width - right, py(options.threshold));
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = colors.bad;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText('Threshold ' + options.threshold, width - right - 2, py(options.threshold) - 2);
    }

    if (!points.length) {
      ctx.fillStyle = colors.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '13px -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(options.emptyText || 'No data', left + plotW / 2, top + plotH / 2 + 30);
    }
  }

  root.SmartBrushChart = { drawChart: drawChart };
})(typeof window !== 'undefined' ? window : globalThis);
