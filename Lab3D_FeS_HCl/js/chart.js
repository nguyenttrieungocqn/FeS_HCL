const COLORS = ["#48d5e5", "#9ed87a", "#829eff", "#e199cf", "#c7abff"];
const CSV_COLOR = "#ffbd4a";

export function updateLegend(container, curves, concentration, hasExperimental, format) {
  const entries = curves.map((curve, index) => ({
    label: format(curve.concentration, 2) + " M",
    color: COLORS[index],
    selected: curve.concentration === concentration
  }));
  if (hasExperimental) entries.push({ label: "Thực nghiệm", color: CSV_COLOR });
  container.replaceChildren(...entries.map(entry => {
    const key = document.createElement("span");
    key.className = "legend-key";
    key.classList.toggle("is-current", Boolean(entry.selected));
    const line = document.createElement("i");
    line.className = "legend-line";
    line.style.backgroundColor = entry.color;
    key.append(line, entry.label);
    return key;
  }));
}

const tickLabel = (value, digits) => value >= 10000 ? value.toExponential(1) : value.toFixed(digits);
const expand = (value, factor) => value > Number.MAX_VALUE / factor ? value : value * factor;

export function drawChart(canvas, curves, experimental, measuredMax, active) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  if (w < 64 || h < 48) return;
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const pad = {
    l: 48,
    r: 12,
    t: 12,
    b: 35
  }, iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  let maxX = 10;
  let maxY = Math.max(10, expand(measuredMax, 1.1));
  for (const { points } of curves) maxX = Math.max(maxX, expand(points.at(-1)[0], 1.05));
  if (experimental.length) maxX = Math.max(maxX, expand(experimental.at(-1)[0], 1.05));
  for (const [, volume] of experimental) maxY = Math.max(maxY, expand(volume, 1.1));

  const xOf = time => pad.l + time / maxX * iw;
  const yOf = volume => pad.t + ih - volume / maxY * ih;
  ctx.font = "10px system-ui";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const x = pad.l + iw * i / 4, y = pad.t + ih - ih * i / 4;
    ctx.strokeStyle = "#25374b";
    ctx.beginPath();
    ctx.moveTo(x, pad.t);
    ctx.lineTo(x, pad.t + ih);
    ctx.moveTo(pad.l, y);
    ctx.lineTo(w - pad.r, y);
    ctx.stroke();
    ctx.fillStyle = "#91a8c0";
    ctx.textAlign = "center";
    ctx.fillText(tickLabel(maxX * (i / 4), 1), x, h - 18);
    ctx.textAlign = "right";
    ctx.fillText(tickLabel(maxY * (i / 4), 0), pad.l - 8, y + 3);
  }
  ctx.fillStyle = "#91a8c0";
  ctx.textAlign = "center";
  ctx.fillText("Thời gian · s", pad.l + iw / 2, h - 2);
  ctx.save();
  ctx.translate(10, pad.t + ih / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("V thu(H₂S) · mL", 0, 0);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad.l, pad.t, iw, ih);
  ctx.clip();
  function plot(points, color, width, extend) {
    if (!points.length) return;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    points.forEach(([time, volume], index) => {
      if (index) ctx.lineTo(xOf(time), yOf(volume));
      else ctx.moveTo(xOf(time), yOf(volume));
    });
    if (extend) ctx.lineTo(xOf(maxX), yOf(points.at(-1)[1]));
    ctx.stroke();
    if (!extend && points.length === 1) {
      ctx.beginPath();
      ctx.arc(xOf(points[0][0]), Math.min(pad.t + ih - 2, yOf(points[0][1])), 3, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  const selectedIndex = curves.findIndex(curve => curve.concentration === active.p.concentration);
  curves.forEach((curve, index) => {
    if (index !== selectedIndex) plot(curve.points, COLORS[index], 1.3, true);
  });
  plot(curves[selectedIndex].points, COLORS[selectedIndex], 2.5, true);
  plot(experimental, CSV_COLOR, 2, false);

  if (active.time > 0) {
    const x = xOf(active.time);
    const y = Math.min(pad.t + ih - 2, yOf(active.state.volume));
    ctx.strokeStyle = "#b6c7d8";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(x, pad.t);
    ctx.lineTo(x, pad.t + ih);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = COLORS[selectedIndex];
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}
