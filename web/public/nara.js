import {days, lastDay, metrics, parseInput, positionAt, today} from "./growth.js";
import {kinds, cleanActivity, activityKey, localTime} from "./activities.js";

// Nara exports interleave activities, free-text notes and profile metadata. Read
// one record at a time so unrelated fields can be discarded immediately.
export function* csvRows(text) {
  const lineBreaks = s => s.match(/\r\n?|\n/g)?.length || 0;
  let line = 1;
  text = text.replace(/^\s+/,s => { line += lineBreaks(s); return ""; });
  // Some spreadsheet apps export the table name on a line above Nara's header.
  text = text.replace(/^[^\r\n]*[\r\n]+(?="?(?:Type|Profile Name)"?[,;\t])/i,
    s => { line += lineBreaks(s); return ""; });
  const separator = text.match(/[,;\t\r\n]/)?.[0];
  let firstLine = line;
  const invalid = () => Error("Couldn’t read the CSV at line "+firstLine+". Check the quotes and separators in the original file.");
  if (!separator || /[\r\n]/.test(separator)) throw invalid();
  let row = [], start = 0;
  while (start < text.length) {
    while (text[start] === " ") start++;
    let end = start, value;
    if (text[start] === '"') {
      do {
        end = text.indexOf('"',end + 1);
        if (end < 0) throw invalid();
        end++;
      } while (text[end] === '"');
      value = text.slice(start + 1,end - 1).replaceAll('""','"');
      line += lineBreaks(value);
      while (text[end] === " ") end++;
      if (end < text.length && text[end] !== separator && !/[\r\n]/.test(text[end])) throw invalid();
    } else {
      while (end < text.length && text[end] !== separator && text[end] !== "\r" && text[end] !== "\n") end++;
      value = text.slice(start,end);
      if (value.includes('"')) throw invalid();
    }
    row.push(value.trim());
    if (row.length > 1024) throw invalid();
    if (text[end] === separator) {
      start = end + 1;
      if (start === text.length) row.push("");
      continue;
    }
    if (row.some(Boolean)) yield {row,line:firstLine};
    row = [];
    start = end + (text[end] === "\r" && text[end + 1] === "\n" ? 2 : 1);
    firstLine = ++line;
  }
  if (row.some(Boolean)) yield {row,line:firstLine};
}

// Tables exported by spreadsheet apps can omit trailing blanks. Preserve the
// original indexes. Never shift values or discard a nonempty extra column.
function alignRow(row,headers,type,time,name,id) {
  if (row.length > headers.length) {
    if (row.slice(headers.length).some(Boolean)) return false;
    row.length = headers.length;
    return true;
  }
  const activity = row[type]?.toLowerCase();
  if (!activity || (activity !== "profile" && !localTime(row[time]))) return false;
  if ((name >= 0 || id >= 0) && !row[name] && !row[id]) return false;
  for (let i=0;i<row.length;i++) {
    if (row[i] && headers[i].startsWith("[") && !headers[i].startsWith("["+activity+"]")) return false;
  }
  while (row.length < headers.length) row.push("");
  return true;
}

export function columnWarning(layout) {
  if (!layout.skipped) return "";
  const {line,found} = layout.firstSkipped;
  return "Skipped "+layout.skipped+" CSV "+(layout.skipped === 1 ? "row" : "rows")+
    ". Line "+line+" has "+found+" columns. Expected "+layout.columns+". Check the original file.";
}

// Use the date as recorded, even when the phone is in another time zone.
function calendar(value) {
  return localTime(value).slice(0,10);
}

function measurement(raw,key,unit) {
  if (key === "weight") {
    if (["KG","KGS"].includes(unit)) return parseInput(raw,key,"metric");
    if (["LB","LBS"].includes(unit)) return parseInput(raw,key,"imperial");
    if (/^\d+(?:[.,]\d+)?$/.test(raw)) {
      const n = Number(raw.replace(",","."));
      if (unit === "G") return parseInput(String(n/1000),key,"metric");
      if (unit === "OZ") return parseInput(String(n/16),key,"imperial");
    }
  } else {
    if (unit === "CM") return parseInput(raw,key,"metric");
    if (unit === "IN") return parseInput(raw,key,"imperial");
  }
  return null;
}

export function parseNara(csv) {
  const rows = csvRows(csv);
  const headers = (rows.next().value?.row || []).map(v => v.toLowerCase());
  const find = (...names) => headers.findIndex(h => names.includes(h));
  const type = find("type"), time = find("start date/time");
  const name = find("profile name"), id = find("_profilekey");
  const birth = find("[profile] birth date"), sex = find("[profile] sex"), kind = find("[profile] type");
  const columns = {
    weight:find("[growth] weight"),
    length:find("[growth] height","[growth] length"),
    head:find("[growth] head size","[growth] head circumference")
  };
  const fields = metrics.filter(k => columns[k] >= 0).map(key => ({
    key, index:columns[key], units:find(headers[columns[key]] + " unit")
  }));
  const note = find("note"), activityId = find("_activitykey");
  const activities = new Map(Object.entries(kinds).map(([kind,{label,fields}]) => {
    const columns = Object.entries(fields).map(([key,field]) => [key,find(`[${label}] ${field}`.toLowerCase())]);
    return [label.toLowerCase(),{kind,columns}];
  }));
  if (type < 0 || time < 0) {
    throw Error("Choose a Nara Baby CSV with the original English column names.");
  }
  const profiles = new Map();
  const layout = {columns:headers.length,adjusted:0,skipped:0};
  for (const {row,line} of rows) {
    if (row.length !== headers.length) {
      if (!alignRow(row,headers,type,time,name,id)) {
        layout.firstSkipped ??= {line,found:row.length};
        layout.skipped++;
        continue;
      }
      layout.adjusted++;
    }
    const activity = row[type].toLowerCase();
    const spec = activities.get(activity);
    const key = row[id] ? "id:" + row[id] : "name:" + (row[name] || "");
    if (!profiles.has(key)) profiles.set(key,{name:row[name] || "", birth:"", sex:"", values:[], events:[], invalid:0, other:0});
    const profile = profiles.get(key);
    if (activity !== "growth" && activity !== "profile" && !spec) { profile.other++; continue; }
    if (activity === "profile") {
      const birthday = calendar(row[birth] || "");
      profile.birth = birthday >= "1900-01-01" && birthday <= today() ? birthday : "";
      const chart = row[sex]?.toUpperCase();
      profile.sex = chart === "FEMALE" ? "girls" : chart === "MALE" ? "boys" : "";
      profile.name = row[name] || profile.name;
      profile.excluded = !!row[kind] && !["CHILD","BABY"].includes(row[kind].toUpperCase());
      continue;
    }
    if (spec) {
      const raw = {start:row[time],kind:spec.kind,sourceId:row[activityId],note:row[note]};
      for (const [key,column] of spec.columns) if (row[column]) raw[key] = row[column];
      const event = cleanActivity(raw);
      if (event) profile.events.push(event);
      else profile.invalid++;
      continue;
    }
    const date = calendar(row[time]);
    if (!fields.some(({index})=>row[index])) { profile.invalid++; continue; }
    for (const {key,index,units} of fields) {
      if (!row[index]) continue;
      const value = measurement(row[index],key,row[units]?.toUpperCase());
      if (date && value != null) profile.values.push({date,key,value,note:row[note] || ""});
      else profile.invalid++;
    }
  }
  const babies = [...profiles.values()].filter(p => !p.excluded && (p.values.length || p.events.length || p.invalid));
  if (!babies.length) throw Error(columnWarning(layout) || "No supported baby records found. Choose the original Nara Baby CSV with English column names.");
  for (const baby of babies) baby.layout = layout;
  return babies;
}

// Preview and save use the same entries. Keep the existing value on a collision.
// If the CSV itself disagrees on a measurement, leave that field for manual review.
export function planNara(source, child, create = false) {
  if (!create && ((source.birth && source.birth !== child.birth) || (source.sex && source.sex !== child.sex))) {
    throw Error("The birthday or WHO chart differs. Check the selected baby or import as a new profile.");
  }
  const existing = new Map(child.entries.map(e => [e.date,e]));
  const candidates = new Map();
  const skipped = {invalid:source.invalid, outside:0, existing:0, duplicate:0, conflict:0};
  const now = today();
  for (const {date,key,value,note} of source.values) {
    const d = days(child.birth,date);
    if (date > now || d < 0 || d > lastDay) { skipped.outside++; continue; }
    if (existing.get(date)?.[key] != null) { skipped.existing++; continue; }
    if (!candidates.has(date)) candidates.set(date,{date,notes:new Map()});
    const item = candidates.get(date);
    if (item[key] === undefined) {
      item[key] = value;
      if (note) item.notes.set(key,note);
    }
    else if (item[key] === value) skipped.duplicate++;
    else {
      skipped.conflict += item[key] === null ? 1 : 2;
      item[key] = null;
    }
  }
  const additions = [], notes = new Map();
  for (const item of candidates.values()) {
    const {date} = item;
    const entry = {date,position:positionAt(days(child.birth,date))};
    for (const key of metrics) if (item[key] != null) entry[key] = item[key];
    if (!metrics.some(k => entry[k] != null)) continue;
    additions.push(entry);
    const old = existing.get(date);
    const text = [...new Set(metrics.filter(k => entry[k] != null && item.notes.has(k)).map(k=>item.notes.get(k)))].join("\n");
    if (!old?.note && text && text.length <= 1000) notes.set(date,text);
    const position = old?.length != null ? old.position : entry.position;
    existing.set(date,{note:"",...old,...entry,position});
  }
  const seen = new Set((child.events || []).map(activityKey));
  const imported = new Set(), events = [];
  for (const event of source.events) {
    const date = event.start.slice(0,10);
    if (date < child.birth || date > now || (event.end && event.end.slice(0,10) > now)) { skipped.outside++; continue; }
    const id = activityKey(event);
    if (seen.has(id)) { skipped.existing++; continue; }
    if (imported.has(id)) { skipped.duplicate++; continue; }
    imported.add(id);
    events.push(event);
  }
  const byDate = (a,b) => a.date.localeCompare(b.date);
  return {additions:additions.sort(byDate), entries:[...existing.values()].sort(byDate), notes,
    events:events.sort((a,b) => b.start.localeCompare(a.start)), skipped};
}

export function applyNara(profile, plan, groups, withNotes = false) {
  const result = {...profile};
  if (groups.includes("growth")) {
    result.entries = plan.entries.map(e => withNotes && plan.notes.has(e.date)
      ? {...e,note:plan.notes.get(e.date)} : e);
  }
  const chosen = plan.events.filter(e => groups.includes(kinds[e.kind].group));
  if (chosen.length) {
    result.events = [...(profile.events || []),...chosen.map(({note,...e}) => withNotes && note ? {...e,note} : e)];
  }
  return result;
}
