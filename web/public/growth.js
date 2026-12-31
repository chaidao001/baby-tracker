// Daily WHO LMS parameters. Keep birth dates as calendar dates, not instants.
export const lastDay = 1856;
export const metrics = ["weight", "length", "head"];
export const titles = { weight: "Weight", length: "Length", head: "Head circumference" };
const ms = 86400000;
export const today = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
};
export const dayOf = date => Date.parse(date + "T00:00:00Z") / ms;
export const days = (birth, date) => dayOf(date) - dayOf(birth);
export const addDays = (date, n) => new Date((dayOf(date) + n) * ms).toISOString().slice(0, 10);
export const validDate = s => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s)
  && Number.isInteger(dayOf(s)) && addDays(s, 0) === s;
export const prettyDate = (date, year = true) => new Date(dayOf(date) * ms)
  .toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: year ? "numeric" : undefined });
export function age(birth, date) {
  const n = days(birth, date);
  if (n <= 0) return "At birth";
  const [y, m, d] = birth.split("-").map(Number);
  const [y2, m2] = date.split("-").map(Number);
  let months = (y2 - y) * 12 + m2 - m;
  const anniversary = k => Date.UTC(y, m + k - 1, Math.min(d, new Date(Date.UTC(y, m + k, 0)).getUTCDate())) / ms;
  if (anniversary(months) > dayOf(date)) months--;
  const parts = [[Math.floor(months / 12), "year"], [months % 12, "month"], [dayOf(date) - anniversary(months), "day"]];
  return parts.filter(([v]) => v).slice(0, 2).map(([v, u]) => v + " " + u + (v === 1 ? "" : "s")).join(", ");
}

export function loadTables(csv) {
  const data = { boys: {}, girls: {} };
  const ids = new Map([["wfa", "weight"], ["lhfa", "length"], ["hcfa", "head"]]);
  const rows = csv.trim().split(/\r?\n/);
  if (rows.shift() !== "indicator,sex,day,L,M,S" || rows.length !== 6 * (lastDay + 1)) throw Error("Incomplete WHO tables");
  for (const line of rows) {
    const fields = line.split(",");
    const [code, sex, day, l, m, s] = fields;
    const key = ids.get(code);
    if (fields.length !== 6 || !key || !Object.hasOwn(data, sex) || ![day,l,m,s].every(t => t && Number.isFinite(+t))
        || !(+m > 0 && +s > 0)) throw Error("Invalid WHO reference row");
    const table = data[sex][key] ??= [];
    if (+day !== table.length || +day > lastDay) throw Error("Invalid WHO reference date");
    table.push({ l: +l, m: +m, s: +s });
  }
  return data;
}

export function atZ({l, m, s}, z) {
  return m * Math.exp(l === 0 ? s * z : Math.log1p(l * s * z) / l);
}

export function zScore(row, value, key) {
  const {l, m, s} = row;
  const r = Math.log(value / m);
  const z = l === 0 ? r / s : Math.expm1(l * r) / (l * s);
  if (key !== "weight" || Math.abs(z) <= 3) return z;
  // WHO Anthro extrapolates using the spacing between the two outer SDs.
  const sign = Math.sign(z);
  const edge = atZ(row, sign * 3);
  return sign * 3 + (value - edge) / Math.abs(edge - atZ(row, sign * 2));
}

export function percentile(z) {
  // Integrate the standard normal density via its converging power series.
  if (Math.abs(z) >= 8) return z < 0 ? 0 : 100;
  let term = z, sum = z;
  for (let i = 3; i < 301; i += 2) {
    term *= z * z / i;
    sum += term;
    if (Math.abs(term) <= Number.EPSILON * Math.abs(sum)) break;
  }
  return Math.max(0, Math.min(100, 50 + 100 * sum * Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI)));
}

export function ordinal(p) {
  if (p < 1) return "<1st";
  if (p > 99) return ">99th";
  const n = Math.round(p);
  return n + ((n >= 11 && n <= 13) ? "th" : ({1:"st", 2:"nd", 3:"rd"}[n % 10] || "th"));
}

export const positionAt = day => day < 731 ? "lying" : "standing";
export const correction = (position, day) => positionAt(day) === position ? 0 : position === "standing" ? 0.7 : -0.7;
export const factor = (key, units) => units === "metric" ? 1 : key === "weight" ? 0.45359237 : 2.54;
export const unit = (key, units) => units === "metric" ? (key === "weight" ? "kg" : "cm") : (key === "weight" ? "lb" : "in");
export const display = (raw, key, units, editing = false) => String(Number((raw / factor(key, units)).toFixed(editing ? 5 : key === "weight" ? 3 : 2)));
export const validValue = (raw, key) => Number.isFinite(raw) && raw >= 0.01 && raw <= (key === "weight" ? 100 : 200);
export function parseInput(input, key, units) {
  const str = input.trim().replace(/[,٫]/g, ".").replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15));
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(str)) return null;
  const value = Number(str) * factor(key, units);
  return validValue(value, key) ? value : null;
}

export function read(tables, child, entry, key) {
  const day = days(child.birth, entry.date);
  const raw = entry[key];
  if (!validValue(raw, key) || !Number.isInteger(day) || day < 0 || day > lastDay) return null;
  const delta = key === "length" ? correction(entry.position, day) : 0;
  const value = raw + delta;
  if (value <= 0) return null;
  const z = zScore(tables[child.sex][key][day], value, key);
  const warn = key === "weight" ? z < -6 || z > 5 : Math.abs(z) > (key === "head" ? 5 : 6);
  const rank = percentile(z);
  return {raw, value, delta, rank, z, warn, label: ordinal(rank), day, date: entry.date};
}
