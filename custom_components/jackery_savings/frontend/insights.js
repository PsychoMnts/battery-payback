/** Date and accounting helpers shared by the dashboard tabs. */

export const money = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
export const energy = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 });
const monthFormat = new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", timeZone: "UTC" });

export const monthLabel = (month) => month ? monthFormat.format(new Date(month + "-01T12:00Z")) : "—";
export const dayLabel = (day) => day ? dayFormat.format(new Date(day + "T12:00Z")) : "—";
const dayNumber = (day) => Date.parse(day + "T00:00Z") / 86400000;
const calendarDate = (day) => new Date(day * 86400000).toISOString().slice(0, 10);
export const deltaMonth = (month, offset) => {
  const date = new Date(month + "-01T12:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
};
export const batteryResult = (totals) => Number.isFinite(totals?.battery_discharge_value) &&
  Number.isFinite(totals?.battery_charge_cost)
  ? totals.battery_discharge_value - totals.battery_charge_cost : null;

const comparisonRows = [
  ["Accu · netto geschat", batteryResult, money],
  ["Zonnepanelen · geschatte waarde", (t) => t?.solar_savings, money],
  ["Accu geladen", (t) => t?.battery_charge_kwh, energy],
  ["Accu ontladen", (t) => t?.battery_discharge_kwh, energy],
  ["Zon opgewekt", (t) => t?.solar_generation_kwh, energy],
  ["Netafname", (t) => t?.grid_import_kwh, energy],
  ["Teruglevering", (t) => t?.grid_export_kwh, energy],
];

export function renderComparison(table, month, months, solarConfigured, exportConfigured) {
  if (!month) return;
  const keys = [month, deltaMonth(month, -1), deltaMonth(month, -12)];
  const labels = keys.map(monthLabel);
  const placeholder = "—";
  const start = table.createTHead();
  const head = start.insertRow();
  for (const label of ["Meetwaarde", ...labels]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    head.append(th);
  }
  const body = table.createTBody();
  for (const [label, read, format] of comparisonRows) {
    const row = body.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = label;
    row.append(th);
    for (const key of keys) {
      const field = row.insertCell();
      const value = read(months[key]);
      const missingMeter = (label.startsWith("Zon") && !solarConfigured) ||
        (label === "Teruglevering" && !exportConfigured);
      field.textContent = !missingMeter && Number.isFinite(value)
        ? format.format(value) + (format === energy ? " kWh" : "") : placeholder;
    }
  }
}

const requiredPaybackDays = 7;
const requiredSecondsPerDay = 22 * 3600;
const paybackWindowDays = 365;

export function estimatePayback({ cost, date }, dashboard, lifetime) {
  const today = dashboard?.today;
  const purchaseDay = dayNumber(date);
  const currentDay = dayNumber(today);
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(purchaseDay) ||
      !Number.isFinite(currentDay) || purchaseDay > currentDay) {
    return null;
  }

  const records = dashboard.days ?? [];
  const firstDay = dashboard.started_at?.slice(0, 10);
  const firstRetained = records[0]?.[0];
  const covered = records.filter(([day, value]) => day >= date && day <= today && Number.isFinite(value));
  const windowStart = calendarDate(currentDay - paybackWindowDays);
  const usable = covered.filter(([day, , , seconds]) =>
    day >= windowStart && day < today && seconds >= requiredSecondsPerDay);
  const dailyRate = usable.length >= requiredPaybackDays
    ? usable.reduce((sum, [, value]) => sum + value, 0) / usable.length : null;
  const includesLifetime = !firstDay || date <= firstDay;
  const retainedAllRelevant = !firstDay || firstDay >= (firstRetained ?? today) || date >= firstRetained;
  const known = includesLifetime && Number.isFinite(lifetime) ? lifetime :
    retainedAllRelevant ? covered.reduce((sum, [, value]) => sum + value, 0) : null;

  // Exclude older gaps whose meter recovery could not be tracked, and gaps
  // whose cumulative energy has already been booked on reconnection.
  const unknownArchive = firstDay && !retainedAllRelevant;
  const coverage = dashboard.estimate_coverage;
  const coveredDays = new Set(covered.map(([day]) => dayNumber(day)));
  const dailySum = records.reduce((sum, [, value]) => sum + (value ?? 0), 0);
  const oldBalanceUnallocated = Number.isFinite(lifetime) &&
    Math.abs(lifetime - dailySum) > Math.max(0.01, records.length * 0.00005);
  const spans = (coverage?.recovered_spans ?? []).map(([start, end]) => [dayNumber(start), dayNumber(end)]);
  const first = dayNumber(firstDay ?? today);
  const reliableFrom = dayNumber(coverage?.activity_started_on ?? today);
  let missingDays = null;
  if (!unknownArchive) {
    missingDays = 0;
    for (let day = purchaseDay; day < currentDay; day++) {
      if (coveredDays.has(day)) continue;
      if (day < first ? oldBalanceUnallocated : day <= reliableFrom) continue;
      if (spans.some(([start, end]) => day >= start && day <= end)) continue;
      missingDays++;
    }
  }
  const historicalEstimate = missingDays !== null && dailyRate !== null
    ? missingDays * dailyRate : null;
  const credited = known === null ? null : known + (historicalEstimate ?? 0);
  const remaining = credited === null ? null : Math.max(0, cost - credited);
  const result = {
    known, dailyRate, missingDays, historicalEstimate, remaining,
    usableDays: usable.length, firstUsableDay: usable[0]?.[0], lastUsableDay: usable.at(-1)?.[0],
  };
  if (dailyRate === null && remaining !== 0) {
    const daysNeeded = requiredPaybackDays - usable.length;
    const observedToday = covered.find(([day]) => day === today)?.[3] ?? 0;
    const secondsLeftToday = dashboard.remaining_seconds_today ?? requiredSecondsPerDay;
    const skipToday = observedToday + secondsLeftToday < requiredSecondsPerDay ? 1 : 0;
    result.measurementProgress = {
      requiredDays: requiredPaybackDays, daysNeeded,
      earliestDate: calendarDate(currentDay + daysNeeded + skipToday),
    };
  }
  const daysToPayback = remaining !== null && dailyRate > 0 ? Math.ceil(remaining / dailyRate) : null;
  if (daysToPayback !== null && daysToPayback <= 36525) {
    result.projectedDate = calendarDate(currentDay + daysToPayback);
  }
  return result;
}

const sampleTime = (sample) => Date.parse(sample[0]);

function sampleState([grid, pv, home, exported], sources) {
  if (!Number.isFinite(grid) || !Number.isFinite(home)) return "missing";
  const charging = grid > 0 || pv > 0;
  const discharging = home > 0 || exported > 0;
  if (charging && discharging) return "mixed";
  if (discharging) return "output";
  if (grid > 0 && pv > 0) return "both";
  if (pv > 0) return "solar";
  if (grid > 0) return sources.pv_charge ? "grid" : "unknown";
  return "idle";
}

const activity = {
  grid: ["Laden uit net/AC", "grid"],
  solar: ["Laden uit PV", "solar"],
  both: ["Laden uit net en PV", "mixed"],
  unknown: ["Laden · PV-bron niet apart gemeten", "grid"],
  output: ["Ontladen", "output"],
  mixed: ["Laden en ontladen binnen hetzelfde meetinterval", "mixed"],
  idle: ["Geen laad- of ontlaadenergie gemeten", "idle"],
  missing: ["Meetinterval ontbreekt", null],
};

const sampleInterval = 5 * 60000;
const maxInterval = 7.5 * 60000;

export function findMeasuredRte(samples) {
  const firstAtSoc = new Map();
  let charged = 0;
  let discharged = 0;
  let previousTime = NaN;
  let longest = 0;
  let match = null;

  for (const [stamp, , grid, pv, home, exported, soc] of samples) {
    const time = Date.parse(stamp);
    const elapsed = time - previousTime;
    previousTime = time;
    if (!(elapsed > 0 && elapsed <= maxInterval) || !Number.isFinite(grid) || !Number.isFinite(home)) {
      firstAtSoc.clear();
      charged = discharged = 0;
    } else {
      charged += grid + (pv ?? 0);
      discharged += home + (exported ?? 0);
    }

    if (!Number.isFinite(time) || !Number.isFinite(soc)) continue;
    const first = firstAtSoc.get(soc);
    if (!first) {
      firstAtSoc.set(soc, { stamp, time, charged, discharged });
      continue;
    }
    const duration = time - first.time;
    if (duration > longest && charged > first.charged && discharged > first.discharged) {
      longest = duration;
      match = {
        soc, start: first.stamp, end: stamp,
        charged: charged - first.charged, discharged: discharged - first.discharged,
      };
    }
  }
  return match;
}

function activityBlocks(intervals) {
  const blocks = [];
  for (const interval of intervals) {
    let { start, contiguous } = interval;
    if (interval.direction) {
      // Extend the next meter change over flat readings supported by SOC, or
      // over a single flat reading between changes in the same direction.
      while (contiguous && blocks.at(-1)?.state === "idle") {
        const idle = blocks.at(-1);
        const sameFlow = !idle.socDirection && idle.contiguous && idle.end === interval.start &&
          blocks.at(-2)?.direction === interval.direction;
        if (idle.socDirection !== interval.direction && !sameFlow) break;
        ({ start, contiguous } = blocks.pop());
      }
    }
    blocks.push({ ...interval, start, contiguous });
  }
  return blocks;
}

export function renderActivity(canvas, detail, points, sources, timeZone) {
  canvas.hidden = !points.length;
  if (!points.length) {
    detail.textContent = "Geen tijdlijnmetingen voor deze dag.";
    canvas.onpointermove = canvas.onpointerdown = canvas.onkeydown = null;
    return;
  }

  const ctx = canvas.getContext("2d");
  const times = points.map(sampleTime);
  const first = points[0][0];
  const midnight = Date.parse(first.slice(0, 10) + "T00:00:00" + first.slice(-6));
  const start = Math.max(midnight, times[0] - sampleInterval);
  const end = Math.max(times.at(-1), start + sampleInterval);
  const intervals = points.map((point, i) => {
    const [, price, grid, pv, home, exported, soc] = point;
    const end = times[i];
    const previous = times[i - 1] ?? start;
    const contiguous = i > 0 && end - previous <= maxInterval;
    const previousSoc = points[i - 1]?.[6];
    const socDirection = contiguous && Number.isFinite(soc) && Number.isFinite(previousSoc)
      ? Math.sign(soc - previousSoc) : 0;
    const charged = (grid ?? 0) + (pv ?? 0);
    const discharged = (home ?? 0) + (exported ?? 0);
    const state = sampleState([grid, pv, home, exported], sources);
    return {
      start: contiguous ? previous : Math.max(start, end - sampleInterval),
      end, price, contiguous, state, charged, discharged, socDirection,
      direction: state === "missing" ? 0 : Math.sign(charged - discharged),
    };
  });
  const blocks = activityBlocks(intervals);

  const rates = intervals.map(({ price }) => price).filter(Number.isFinite);
  const minPrice = Math.min(0, ...rates);
  const maxPrice = Math.max(0, ...rates);
  const maxEnergy = Math.max(0.01, ...blocks.map(({ state, charged, discharged }) =>
    state === "missing" ? 0 : Math.max(charged, discharged)));
  const priceY = (price) => 105 - (price - minPrice) / (maxPrice - minPrice || 1) * 67;
  const energyZero = 180;
  const energyHeight = 38;
  const activityTop = 241;
  const activityHeight = 22;
  const clock = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone });
  const priceLabel = (value) => value.toLocaleString("nl-NL", { maximumFractionDigits: 3 });
  const digits = (value) => Number.isFinite(value) ? `${energy.format(value)} kWh` : "—";

  let index = points.length - 1;
  let left;
  let plotWidth = 0;
  const draw = () => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const css = getComputedStyle(canvas);
    const scale = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * scale);
    const pixelHeight = Math.round(height * scale);
    const scaleX = pixelWidth / width;
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(scaleX, 0, 0, pixelHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);

    left = width < 500 ? 76 : 110;
    const right = width - 18;
    plotWidth = right - left;
    if (plotWidth <= 0) return;
    const x = (time) => left + (time - start) / (end - start) * plotWidth;
    const seriesColor = (series) => css.getPropertyValue(`--activity-${series}`).trim();
    const gridColor = seriesColor("grid");
    const outputColor = seriesColor("output");

    ctx.fillStyle = css.color;
    ctx.globalAlpha = 0.18;
    for (const axis of new Set([priceY(maxPrice), priceY(minPrice), priceY(0), energyZero])) {
      ctx.fillRect(left, Math.round(axis), plotWidth, 1);
    }
    ctx.globalAlpha = 0.08;
    ctx.fillRect(left, activityTop, plotWidth, activityHeight);
    ctx.globalAlpha = 1;

    for (const block of blocks) {
      // Use the same horizontal scale as the canvas transform for shared edges.
      const from = Math.round(x(block.start) * scaleX) / scaleX;
      const to = Math.round(x(block.end) * scaleX) / scaleX;
      const barWidth = to - from;
      const color = activity[block.state][1];
      ctx.fillStyle = color ? seriesColor(color) : css.color;
      ctx.globalAlpha = color ? 1 : 0.26;
      ctx.fillRect(from, activityTop, barWidth, activityHeight);
      ctx.globalAlpha = 1;
      if (block.state === "missing") continue;
      ctx.fillStyle = gridColor;
      ctx.fillRect(from, energyZero, barWidth, block.charged / maxEnergy * energyHeight);
      ctx.fillStyle = outputColor;
      const dischargeHeight = block.discharged / maxEnergy * energyHeight;
      ctx.fillRect(from, energyZero - dischargeHeight, barWidth, dischargeHeight);
    }

    ctx.strokeStyle = seriesColor("price");
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    let previousPriced = false;
    for (const { start, end, price, contiguous } of intervals) {
      if (!Number.isFinite(price)) {
        previousPriced = false;
        continue;
      }
      const y = priceY(price);
      if (!contiguous || !previousPriced) ctx.moveTo(x(start), y);
      ctx.lineTo(x(end), y);
      previousPriced = true;
    }
    ctx.stroke();

    ctx.fillStyle = css.color;
    ctx.font = "16px system-ui";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText("€/kWh", 10, 26);
    ctx.fillText("kWh", 10, 132);
    ctx.fillText("Activiteit", 10, 258);
    ctx.font = "14px system-ui";
    if (maxPrice !== minPrice) ctx.fillText(priceLabel(maxPrice), 10, 43);
    ctx.fillText(priceLabel(minPrice), 10, 110);
    ctx.fillText(`+${energy.format(maxEnergy)}`, 10, energyZero - energyHeight + 5);
    ctx.fillText(`−${energy.format(maxEnergy)}`, 10, energyZero + energyHeight + 5);

    const steps = width < 500 ? 3 : 6;
    for (let step = 0; step <= steps; step++) {
      const t = start + (end - start) * step / steps;
      ctx.textAlign = step === 0 ? "left" : step === steps ? "right" : "center";
      ctx.fillText(clock.format(t), x(t), 293);
    }

    ctx.globalAlpha = 0.65;
    ctx.fillRect(x(times[index]) - 0.5, 28, 1, activityTop + activityHeight - 28);
    ctx.globalAlpha = 1;

    const [, price, grid, pv, home, exported, soc] = points[index];
    const text = [
      clock.format(times[index]),
      activity[intervals[index].state][0],
      Number.isFinite(price) ? `Tarief ${priceLabel(price)} €/kWh` : "Tarief ontbreekt",
      `Net/AC ${digits(grid)}`,
      `PV ${digits(pv)}`,
      `Naar woning ${digits(home)}`,
      `Naar net ${digits(exported)}`,
    ];
    if (Number.isFinite(soc)) text.push(`SOC ${energy.format(soc)}%`);
    detail.textContent = text.join(" · ");
  };

  const selectAtPointer = (event) => {
    if (plotWidth <= 0) return;
    const position = event.clientX - canvas.getBoundingClientRect().left;
    const time = start + (end - start) * (position - left) / plotWidth;
    const next = times.findIndex((stamp) => stamp >= time);
    const selected = next === -1 ? points.length - 1 : next;
    if (selected === index) return;
    index = selected;
    draw();
  };
  canvas.onpointermove = canvas.onpointerdown = selectAtPointer;
  canvas.onkeydown = (event) => {
    const shift = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!shift) return;
    event.preventDefault();
    index = Math.max(0, Math.min(points.length - 1, index + shift));
    draw();
  };
  draw();
  return draw;
}
