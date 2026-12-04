/** Date and accounting helpers shared by the dashboard tabs. */

export const money = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
export const energy = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 });
const monthFormat = new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", timeZone: "UTC" });

export const monthLabel = (month) => month ? monthFormat.format(new Date(month + "-01T12:00Z")) : "—";
export const dayLabel = (day) => day ? dayFormat.format(new Date(day + "T12:00Z")) : "—";
const dayNumber = (day) => Date.parse(day + "T00:00Z") / 86400000;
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

export function estimatePayback({ cost, date }, dashboard, lifetime, useEstimate, manual) {
  const today = dashboard?.today;
  if (!Number.isFinite(cost) || cost <= 0 || !date || !today || dayNumber(date) > dayNumber(today)) {
    return null;
  }

  const records = dashboard.days ?? [];
  const firstDay = dashboard.started_at?.slice(0, 10);
  const firstRetained = records[0]?.[0];
  const covered = records.filter(([day, value]) => day >= date && day <= today && Number.isFinite(value));
  const usable = covered.filter(([day, , , seconds]) => day < today && seconds >= 22 * 3600).slice(-30);
  const observedRate = usable.length >= 7
    ? usable.reduce((sum, [, value]) => sum + value, 0) / usable.length : null;
  const dailyRate = Number.isFinite(manual) ? manual : observedRate;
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
    for (let day = dayNumber(date); day < dayNumber(today); day++) {
      if (coveredDays.has(day)) continue;
      if (day < first ? oldBalanceUnallocated : day <= reliableFrom) continue;
      if (spans.some(([start, end]) => day >= start && day <= end)) continue;
      missingDays++;
    }
  }
  const historicalEstimate = useEstimate && missingDays !== null && dailyRate !== null
    ? missingDays * dailyRate : null;
  const credited = known === null ? null : known + (historicalEstimate ?? 0);
  const remaining = credited === null ? null : Math.max(0, cost - credited);
  const daysToPayback = remaining !== null && dailyRate > 0 ? Math.ceil(remaining / dailyRate) : null;
  if (daysToPayback === null || daysToPayback > 36525) {
    return { known, usable: usable.length, dailyRate, missingDays, historicalEstimate, remaining };
  }
  const projectedDay = new Date((dayNumber(today) + daysToPayback) * 86400000);
  return {
    known, usable: usable.length, dailyRate, missingDays, historicalEstimate, remaining,
    projectedDate: projectedDay.toISOString().slice(0, 10),
  };
}

const sampleTime = (sample) => Date.parse(sample[0]);

function sampleState(sample, sources) {
  const [, , grid, pv, home, exported] = sample;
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
  grid: ["Laden uit net/AC", "#3869b3"],
  solar: ["Laden uit PV", "#b46509"],
  both: ["Laden uit net en PV", "#8252af"],
  unknown: ["Laden · PV-bron niet apart gemeten", "#3869b3"],
  output: ["Ontladen", "#168264"],
  mixed: ["Laden en ontladen binnen hetzelfde meetinterval", "#8252af"],
  idle: ["Geen laad- of ontlaadenergie gemeten", "#8c99a5"],
  missing: ["Meetinterval ontbreekt", "#b8bec4"],
};

export function renderActivity(canvas, detail, points, sources, timeZone) {
  if (!points.length) {
    canvas.hidden = true;
    detail.textContent = "Geen tijdlijnmetingen voor deze dag.";
    canvas.onpointermove = canvas.onkeydown = null;
    return;
  }
  canvas.hidden = false;
  let index = points.length - 1;
  const css = getComputedStyle(canvas);
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const pad = 110;
  const right = width - 18;
  const gridWidth = right - pad;
  const first = points[0][0];
  const midnight = Date.parse(first.slice(0, 10) + "T00:00:00" + first.slice(-6));
  const start = Math.max(midnight, sampleTime(points[0]) - 5 * 60000);
  const end = Math.max(sampleTime(points.at(-1)), start + 5 * 60000);
  const x = (time) => pad + (time - start) / (end - start) * gridWidth;
  const amount = ([, , grid, pv, home, exported]) => [(grid ?? 0) + (pv ?? 0), (home ?? 0) + (exported ?? 0)];
  const rates = points.map(([, price]) => price);
  const minPrice = Math.min(0, ...rates);
  const maxPrice = Math.max(0, ...rates);
  const maxEnergy = Math.max(0.01, ...points.flatMap(amount));
  const priceY = (price) => 105 - (price - minPrice) / (maxPrice - minPrice || 1) * 67;
  const clock = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone });
  const priceLabel = (value) => value.toLocaleString("nl-NL", { maximumFractionDigits: 3 });

  const draw = () => {
    ctx.clearRect(0, 0, width, canvas.height);
    ctx.font = "16px system-ui";
    ctx.fillStyle = css.color;
    ctx.fillText("€/kWh", 10, 26);
    ctx.fillText("kWh", 10, 136);
    ctx.fillText("Activiteit", 10, 258);
    ctx.font = "14px system-ui";
    ctx.fillText(priceLabel(maxPrice), 10, 44);
    ctx.fillText(priceLabel(minPrice), 10, 110);
    ctx.fillText(`+${energy.format(maxEnergy)}`, 10, 154);
    ctx.fillText(`−${energy.format(maxEnergy)}`, 10, 225);

    ctx.fillStyle = css.getPropertyValue("--divider-color").trim() || "#dce5eb";
    for (const axis of [38, 105, priceY(0), 180]) ctx.fillRect(pad, axis, gridWidth, 1);
    ctx.fillRect(pad, 242, gridWidth, 22);

    points.forEach((point, i) => {
      const px = x(sampleTime(point));
      const prev = i > 0 ? sampleTime(points[i - 1]) : start;
      const gap = sampleTime(point) - prev;
      const width = Math.max(1, px - x(Math.max(prev, sampleTime(point) - 450000)));
      const state = sampleState(point, sources);
      ctx.fillStyle = activity[state][1];
      ctx.fillRect(px - width, 242, width, 22);
      if (state !== "missing") {
        const [charged, discharged] = amount(point);
        ctx.fillStyle = "#3869b3";
        ctx.fillRect(px - width, 180, width, charged / maxEnergy * 35);
        ctx.fillStyle = "#168264";
        const height = discharged / maxEnergy * 35;
        ctx.fillRect(px - width, 180 - height, width, height);
      }
      ctx.strokeStyle = "#a95611";
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (i > 0 && gap <= 450000) ctx.moveTo(x(prev), priceY(points[i - 1][1]));
      else ctx.moveTo(px - width, priceY(point[1]));
      ctx.lineTo(px, priceY(point[1]));
      ctx.stroke();
    });

    ctx.fillStyle = css.color;
    const steps = 6;
    for (let step = 0; step <= steps; step++) {
      const t = start + (end - start) * step / steps;
      ctx.fillText(clock.format(t), Math.min(right - 40, x(t)), 293);
    }
    const selected = points[index];
    const px = x(sampleTime(selected));
    ctx.globalAlpha = 0.65;
    ctx.fillRect(px, 28, 2, 236);
    ctx.globalAlpha = 1;

    const [, price, grid, pv, home, exported, soc] = selected;
    const digits = (value) => Number.isFinite(value) ? `${energy.format(value)} kWh` : "—";
    const text = [
      clock.format(sampleTime(selected)),
      activity[sampleState(selected, sources)][0],
      `Tarief ${priceLabel(price)} €/kWh`,
      `Net/AC ${digits(grid)}`,
      `PV ${digits(pv)}`,
      `Naar woning ${digits(home)}`,
      `Naar net ${digits(exported)}`,
    ];
    if (Number.isFinite(soc)) text.push(`SOC ${energy.format(soc)}%`);
    detail.textContent = text.join(" · ");
  };

  canvas.onpointermove = (event) => {
    const rect = canvas.getBoundingClientRect();
    const position = (event.clientX - rect.left) * width / rect.width;
    const time = start + (end - start) * (position - pad) / gridWidth;
    const next = points.findIndex((point) => sampleTime(point) >= time);
    index = next === -1 ? points.length - 1 : next;
    draw();
  };
  canvas.onkeydown = (event) => {
    const shift = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!shift) return;
    event.preventDefault();
    index = Math.max(0, Math.min(points.length - 1, index + shift));
    draw();
  };
  draw();
}
