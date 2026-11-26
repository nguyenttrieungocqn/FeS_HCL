import { CONCENTRATIONS, Reaction, compareExperimental, parseExperimentalCSV } from "./chemistry.js";
import { drawChart, updateLegend } from "./chart.js";

const CSV_HINT = "CSV gồm hai cột time_s và h2s_ml. Dấu phân cột: phẩy, chấm phẩy hoặc tab.";
const formatters = new Map();
export let app;

function fmt(value, digits = 1) {
  if (value === null || !Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1e7 || (value !== 0 && Math.abs(value) < 10 ** -digits / 2)) return value.toExponential(2);
  if (!formatters.has(digits)) {
    formatters.set(digits, new Intl.NumberFormat("vi-VN", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }));
  }
  return formatters.get(digits).format(value);
}

function bootstrap() {
  const $ = id => document.getElementById(id);
  const inputs = ["acidRange", "gasCondition", "sizeSelect", "rateK", "order", "efficiency", "dissolved"].map($);
  const parameters = () => ({
    concentration: $("acidRange").valueAsNumber,
    gasCondition: $("gasCondition").value,
    diameter: Number($("sizeSelect").value),
    k: $("rateK").valueAsNumber,
    order: $("order").valueAsNumber,
    efficiency: $("efficiency").valueAsNumber,
    dissolved: $("dissolved").valueAsNumber
  });

  const canvas = $("chart");
  const csvInput = $("csvInput");
  const set = (id, value) => { $(id).textContent = value; };
  const dataValid = () => inputs.every(input => input.validity.valid);
  let model, curves;
  let experimentalData = [];
  let csvRevision = 0;
  let view = null;
  let running = false;
  let speed = 5;
  let raf = 0;
  let last = performance.now();
  let lastUI = 0;
  let disposed = false;

  function paintChart() {
    drawChart(canvas, curves, experimentalData, model.measuredMax, model);
  }

  function paintComparison() {
    updateLegend($("chartLegend"), curves, model.p.concentration, experimentalData.length > 0, fmt);
    const { rows, mae, mape, max } = compareExperimental(model, experimentalData);
    $("errorResults").hidden = !rows.length;
    set("maeValue", mae === null ? "—" : fmt(mae, 2) + " mL");
    set("mapeValue", mape === null ? "—" : fmt(mape, 2) + "%");
    set("maxErrorValue", max === null ? "—" : fmt(max.absolute, 2) + " mL · " + fmt(max.time, 3) + " s");
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const tr = document.createElement("tr");
      for (const value of [fmt(row.time, 3), fmt(row.experimental, 2), fmt(row.simulated, 2), fmt(row.absolute, 2),
        row.percent === null ? "—" : fmt(row.percent, 2) + "%"]) {
        tr.insertCell().textContent = value;
      }
      fragment.append(tr);
    }
    $("errorRows").replaceChildren(fragment);
  }

  function clearCSV(status = CSV_HINT) {
    csvRevision++;
    experimentalData = [];
    csvInput.value = "";
    set("realStatus", status);
    paintComparison();
    paintChart();
  }

  function paintParameters() {
    const theory = model.stoichiometry;
    for (const id of ["fesInitial", "fesConsumed", "hclInitial", "hclConsumed", "hclRemaining"]) {
      set(id, fmt(theory[id], 3) + " mol");
    }
    set("acidValue", fmt(model.p.concentration, 2) + " M");
    set("sceneTemp", "100 mL HCl · " + model.condition.label + " · Mỗi vạch 50 mL");
    set("ctEnd", fmt(theory.ctEnd, 2) + " M");
    set("fecl2Value", fmt(theory.fecl2Moles, 3) + " mol · " + fmt(theory.fecl2Mass, 3) + " g");
    set("theoryValue", fmt(model.theoreticalMax) + " mL · " + model.condition.label);
    set("initialRate", fmt(model.initialRate, 2) + " mL/s");
    set("lagValue", model.lag === null ? "Không thu được khí" : fmt(model.lag, 2) + " s");
    set("conversionTimes", fmt(model.t95, 2) + " s / " + fmt(model.t99, 2) + " s");
    set("predictedVolume", fmt(model.measuredMax) + " mL");
  }

  function paintLive() {
    const state = model.state;
    set("gasMetric", fmt(state.volume));
    set("timeMetric", fmt(model.time));
    set("massMetric", fmt(state.remainingMass, 2));
    set("rateMetric", fmt(model.rate(state.extent) * model.condition.molarVolume, 2));
    set("ctMetric", "HCl tức thời · " + fmt(state.ct, 3) + " M");
    set("progressText", fmt(state.conversion * 100) + "%");
    $("progressBar").style.width = state.conversion * 100 + "%";
    set("stateText", model.done ? "Phản ứng hoàn tất" : running ? "Đang phản ứng" : model.time ? "Tạm dừng" : "Sẵn sàng");
    $("stateDot").classList.toggle("running", running);
    set("startBtn", running ? "Ⅱ Tạm dừng" : model.time ? "▶ Tiếp tục" : "▶ Bắt đầu");
    $("startBtn").disabled = model.done || !dataValid();
    $("startBtn").setAttribute("aria-pressed", String(running));
    $("exportBtn").disabled = !dataValid();
  }

  function rebuild() {
    if (!dataValid()) {
      paintLive();
      return;
    }
    const p = parameters();
    const models = CONCENTRATIONS.map(concentration => new Reaction({ ...p, concentration }));
    model = models.find(candidate => candidate.p.concentration === p.concentration);
    curves = models.map(candidate => ({ concentration: candidate.p.concentration, points: candidate.curve(3) }));
    view?.reset(model.p);
    view?.sync(model.state);
    paintParameters();
    paintLive();
    paintComparison();
    paintChart();
  }

  function reset() {
    running = false;
    inputs.forEach(input => { input.disabled = false; });
    for (const input of inputs) {
      if (!input.validity.valid && input.type === "number") input.value = input.defaultValue;
    }
    clearCSV();
    rebuild();
  }

  $("startBtn").addEventListener("click", () => {
    if (model.done || !dataValid()) return;
    running = !running;
    inputs.forEach(input => { input.disabled = true; });
    last = performance.now();
    paintLive();
  });
  $("resetBtn").addEventListener("click", reset);
  inputs.forEach(input => {
    input.addEventListener(input.tagName === "SELECT" ? "change" : "input", rebuild);
  });
  const speedButtons = [...document.querySelectorAll("[data-speed]")];
  speedButtons.forEach(button => button.addEventListener("click", () => {
    speed = Number(button.dataset.speed);
    speedButtons.forEach(item => item.classList.toggle("active", item === button));
  }));

  $("exportBtn").addEventListener("click", () => {
    const points = model.curve();
    const blob = new Blob(["time_s,h2s_ml\n" + points.map(point => point.join(",")).join("\n") + "\n"], {
      type: "text/csv;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "fes_hcl_simulation.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $("loadCsvBtn").addEventListener("click", () => csvInput.click());
  $("clearCsvBtn").addEventListener("click", () => clearCSV());
  csvInput.addEventListener("change", async () => {
    const file = csvInput.files[0];
    if (!file) return;
    clearCSV("Đang đọc CSV…");
    const revision = csvRevision;
    try {
      if (file.size > 2e6) throw new Error("Tệp vượt quá 2 MB.");
      const content = await file.text();
      if (revision !== csvRevision || disposed) return;
      const { points, skipped, duplicates } = parseExperimentalCSV(content);
      experimentalData = points;
      const details = [`Đã nạp ${points.length} mốc.`];
      if (skipped) details.push(`Bỏ qua ${skipped} dòng tiêu đề hoặc không hợp lệ.`);
      if (duplicates) details.push(`Giữ bản ghi hợp lệ cuối cùng ở mỗi mốc trùng (${duplicates} lần ghi đè).`);
      set("realStatus", details.join(" "));
    } catch (error) {
      if (revision !== csvRevision || disposed) return;
      set("realStatus", error.message);
    }
    paintComparison();
    paintChart();
  });

  set("realStatus", CSV_HINT);
  rebuild();
  const resizeObserver = new ResizeObserver(paintChart);
  resizeObserver.observe(canvas);
  document.addEventListener("visibilitychange", () => { last = performance.now(); });
  $("scene").addEventListener("webglcontextlost", event => {
    event.preventDefault();
    view?.dispose();
    view = null;
    $("sceneFallback").classList.add("is-visible");
    set("sceneFallbackStatus", "WebGL đã mất context. Tải lại trang để khôi phục 3D.");
  });

  function animate(now) {
    if (disposed) return;
    const dt = document.hidden ? 0 : Math.min(Math.max(0, (now - last) / 1000), .05);
    last = now;
    if (running) {
      const extentChange = model.advance(dt * speed);
      view?.emit(extentChange);
      view?.sync(model.state);
      if (model.done || now - lastUI >= 100) {
        running = !model.done;
        lastUI = now;
        paintLive();
        paintChart();
      }
    }
    if (running || model.done) view?.tick(dt);
    view?.render();
    raf = requestAnimationFrame(animate);
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(raf);
    resizeObserver.disconnect();
    view?.dispose();
  }

  window.addEventListener("pagehide", event => {
    if (!event.persisted) dispose();
  });
  raf = requestAnimationFrame(animate);
  import("./scene.js").then(({ createScene }) => {
    if (disposed) return;
    view = createScene($("scene"));
    view.reset(model.p);
    view.sync(model.state);
    view.render();
    $("sceneFallback").classList.remove("is-visible");
  }).catch(() => {
    view?.dispose();
    view = null;
    set("sceneFallbackStatus", "Không nạp được cảnh WebGL. Hãy dùng trình duyệt hỗ trợ WebGL và mở trang qua HTTP.");
  });

  return {
    reset,
    dispose,
    get model() { return model; },
    get view() { return view; },
    get running() { return running; }
  };
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => { app = bootstrap(); }, { once: true });
} else {
  app = bootstrap();
}
