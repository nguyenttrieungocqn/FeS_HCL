export const CONCENTRATIONS = Object.freeze([0.5, 0.75, 1, 1.25, 1.5]);
export const GAS_CONDITIONS = Object.freeze({
  ambient: Object.freeze({ label: "25 °C, 1 bar", molarVolume: 24790 }),
  standard: Object.freeze({ label: "0 °C, 1 atm", molarVolume: 22400 })
});

const FES_MASS = 1.76;
const FES_MOLAR_MASS = 88;
const FECL2_MOLAR_MASS = 126.75;
const SOLUTION_L = 0.1;
const RADIUS_STEPS = 1200;
const INITIAL_FES = FES_MASS / FES_MOLAR_MASS;

export class Reaction {
  constructor(parameters) {
    this.p = Object.freeze({ ...parameters, mass: FES_MASS });
    this.condition = GAS_CONDITIONS[this.p.gasCondition];
    this.initialFeS = INITIAL_FES;
    this.initialHCl = this.p.concentration * SOLUTION_L;
    this.limit = Math.min(this.initialFeS, this.initialHCl / 2);
    this.area = 2 / this.p.diameter;
    this.theoreticalMax = this.limit * this.condition.molarVolume;
    this.dissolvedCapacity = this.p.dissolved * this.condition.molarVolume / GAS_CONDITIONS.ambient.molarVolume;
    this.measuredMax = this.measure(this.theoreticalMax);
    this.table = this.integrate();
    this.endTime = this.table.at(-1).time;
    this.initialRate = this.rate(0) * this.condition.molarVolume;
    this.t95 = this.timeAtExtent(this.limit * 0.95);
    this.t99 = this.timeAtExtent(this.limit * 0.99);
    this.lag = this.measuredMax > 0
      ? this.timeAtExtent(this.dissolvedCapacity / this.p.efficiency / this.condition.molarVolume)
      : null;
    this.time = 0;
    this.state = this.sample(0);
  }

  concentration(extent) {
    return Math.max(0, this.p.concentration - 2 * extent / SOLUTION_L);
  }

  rate(extent) {
    const radius = Math.cbrt(Math.max(0, 1 - extent / this.initialFeS));
    return this.p.k * this.concentration(extent) ** this.p.order * this.area * radius ** 2;
  }

  measure(theoreticalVolume) {
    const capturable = theoreticalVolume * this.p.efficiency;
    const dissolved = Math.min(capturable, this.dissolvedCapacity);
    return Math.max(0, capturable - dissolved);
  }

  integrate() {
    // u = 1 − r/r₀. Changing variables cancels the radius² term in dx/dt.
    // Integrate dt/du using RK4. The integrand depends only on u.
    const step = 1 / RADIUS_STEPS;
    const timeSlope = u => {
      const extent = this.initialFeS * (1 - (1 - u) ** 3);
      return 3 * this.initialFeS / (this.p.k * this.area * this.concentration(extent) ** this.p.order);
    };
    const table = [{ time: 0, extent: 0 }];
    for (let index = 1; index <= RADIUS_STEPS; index++) {
      const start = (index - 1) * step;
      const end = index * step;
      const dt = step * (timeSlope(start) + 4 * timeSlope((start + end) / 2) + timeSlope(end)) / 6;
      table.push({
        time: table.at(-1).time + dt,
        extent: index === RADIUS_STEPS ? this.limit : this.initialFeS * (1 - (1 - end) ** 3)
      });
    }
    return table;
  }

  interpolate(value, from, to) {
    let low = 0;
    let high = this.table.length - 1;
    if (value <= this.table[low][from]) return this.table[low][to];
    if (value >= this.table[high][from]) return this.table[high][to];
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (this.table[middle][from] <= value) low = middle;
      else high = middle;
    }
    const a = this.table[low];
    const b = this.table[high];
    const fraction = (value - a[from]) / (b[from] - a[from]);
    return a[to] + fraction * (b[to] - a[to]);
  }

  timeAtExtent(extent) {
    return this.interpolate(extent, "extent", "time");
  }

  volumeAt(time) {
    const extent = this.interpolate(time, "time", "extent");
    return this.measure(extent * this.condition.molarVolume);
  }

  sample(time) {
    const extent = this.interpolate(time, "time", "extent");
    const remainingFeS = Math.max(0, this.initialFeS - extent);
    return {
      extent,
      ct: this.concentration(extent),
      remainingMass: remainingFeS * FES_MOLAR_MASS,
      solidFraction: remainingFeS / this.initialFeS,
      conversion: extent / this.limit,
      volume: this.measure(extent * this.condition.molarVolume)
    };
  }

  curve(stride = 1) {
    const points = this.table
      .filter((_, index) => index % stride === 0 || index === RADIUS_STEPS)
      .map(({ time, extent }) => [time, this.measure(extent * this.condition.molarVolume)]);
    if (this.lag > 0 && !points.some(([time]) => time === this.lag)) {
      points.splice(points.findIndex(([time]) => time > this.lag), 0, [this.lag, 0]);
    }
    return points;
  }

  advance(seconds) {
    const before = this.state.extent;
    this.time = Math.min(this.endTime, this.time + seconds);
    this.state = this.sample(this.time);
    return this.state.extent - before;
  }

  get done() {
    return this.time >= this.endTime;
  }

  get stoichiometry() {
    const hclConsumed = 2 * this.limit;
    return {
      fesInitial: this.initialFeS,
      fesConsumed: this.limit,
      hclInitial: this.initialHCl,
      hclConsumed,
      hclRemaining: this.initialHCl - hclConsumed,
      ctEnd: this.concentration(this.limit),
      fecl2Moles: this.limit,
      fecl2Mass: this.limit * FECL2_MOLAR_MASS
    };
  }
}

function csvNumber(cell) {
  const raw = cell.trim().replace(/^"([^"]*)"$/, "$1").trim();
  if (!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(raw)) return NaN;
  return Number(raw.replace(",", "."));
}

export function parseExperimentalCSV(text) {
  const byTime = new Map();
  let skipped = 0;
  let duplicates = 0;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/)) {
    const line = raw.trim();
    if (!line) continue;
    const delimiter = line.includes(";") ? ";" : line.includes("\t") ? "\t" : ",";
    const columns = delimiter === "," ? line.match(/^(\s*(?:"[^"]*"|[^,"]*)\s*),(\s*(?:"[^"]*"|[^,"]*)\s*)$/)?.slice(1) : line.split(delimiter);
    const [time, volume] = columns?.map(csvNumber) ?? [];
    if (columns?.length !== 2 || !Number.isFinite(time) || !Number.isFinite(volume) || time < 0 || volume < 0) {
      skipped++;
      continue;
    }
    if (byTime.has(time)) duplicates++;
    byTime.set(time, volume);
    if (byTime.size > 20000) throw new Error("CSV vượt quá 20.000 mốc thời gian.");
  }
  if (!byTime.size) throw new Error("CSV cần ít nhất một cặp thời gian và thể tích hợp lệ.");
  return { points: [...byTime].sort(([a], [b]) => a - b), skipped, duplicates };
}

export function compareExperimental(reaction, points) {
  let mae = 0;
  let mape = 0;
  let percentageCount = 0;
  let max = null;
  const rows = points.map(([time, experimental], index) => {
    const simulated = reaction.volumeAt(time);
    const absolute = Math.abs(simulated - experimental);
    const relative = experimental > 0 ? absolute / experimental * 100 : null;
    const percent = Number.isFinite(relative) ? relative : null;
    mae += (absolute - mae) / (index + 1);
    if (percent !== null) mape += (percent - mape) / ++percentageCount;
    const row = { time, experimental, simulated, absolute, percent };
    if (max === null || absolute > max.absolute) max = row;
    return row;
  });
  return { rows, mae: rows.length ? mae : null, mape: percentageCount ? mape : null, max };
}
