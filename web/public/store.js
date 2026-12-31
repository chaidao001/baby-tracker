import {today, validDate, days, lastDay, metrics, validValue, positionAt, correction} from "./growth.js";
import {activityKey,cleanActivity} from "./activities.js";

export const storageKey = "cubby.family.v1";
export const empty = () => ({version: 1, units: "metric", selected: null, children: []});

// Only allow known fields and types into the app, including on backup import.
export function validate(family) {
  function check(condition, message = "This isn’t a valid Cubby backup.") {
    if (!condition) throw Error(message);
  }
  check(family?.version === 1 && ["metric","imperial"].includes(family.units) && Array.isArray(family.children));
  const ids = new Set();
  const children = family.children.map(c => {
    check(typeof c?.id === "string" && /^[a-zA-Z0-9-]{1,60}$/.test(c.id) && c.id !== "demo" && !ids.has(c.id));
    ids.add(c.id);
    check(typeof c.name === "string" && c.name.trim().length && c.name.length <= 48, "Enter a name or nickname.");
    check(validDate(c.birth) && c.birth >= "1900-01-01" && c.birth <= today(), "Check the birthday.");
    check(["girls","boys"].includes(c.sex) && Array.isArray(c.entries));
    const dates = new Set();
    const entries = c.entries.map(e => {
      const d = days(c.birth, e?.date);
      check(validDate(e?.date) && d >= 0 && d <= lastDay && e.date <= today(),
        "Each visit must fall between birth and day 1,856, up to today. Check the dates.");
      check(!dates.has(e.date), "This day already has a check-in. Edit it in History.");
      dates.add(e.date);
      check(["lying","standing"].includes(e.position) && typeof e.note === "string" && e.note.length <= 1000);
      const entry = {date:e.date, position:e.position, note:e.note};
      check(metrics.some(key => e[key] != null), "Enter at least one measurement.");
      for (const key of metrics) {
        if (e[key] == null) continue;
        check(validValue(e[key], key) && (key !== "length" || e[key] + correction(e.position, d) > 0),
          "Check the measurements and units.");
        entry[key] = e[key];
      }
      return entry;
    }).sort((a,b) => a.date.localeCompare(b.date));
    const profile = {id:c.id, name:c.name.trim(), birth:c.birth, sex:c.sex, entries};
    if (c.events !== undefined) {
      check(Array.isArray(c.events));
      const seen = new Set(), now = today();
      profile.events = c.events.map(raw => {
        const event = cleanActivity(raw);
        check(event,"Check the activity details.");
        const day = event.start.slice(0,10);
        check(day >= c.birth && day <= now && (!event.end || event.end.slice(0,10) <= now),
          "Activities must fall between the birthday and today.");
        const id = activityKey(event);
        check(!seen.has(id),"This activity is already in History.");
        seen.add(id);
        return event;
      }).sort((a,b) => b.start.localeCompare(a.start));
    }
    return profile;
  });
  check(children.length ? ids.has(family.selected) : family.selected === null);
  return {version:1, children, selected:family.selected, units:family.units};
}

export function saveVisit(family, entry, previousDate) {
  const next = structuredClone(family);
  const child = next.children.find(c => c.id === next.selected);
  child.entries = child.entries.filter(e => e.date !== previousDate);
  child.entries.push({...entry, position:entry.position ?? positionAt(days(child.birth, entry.date))});
  return validate(next);
}
