import {validDate, prettyDate} from "./growth.js";

export const groupLabels = {growth:"Growth",feeding:"Feeding",sleep:"Sleep",diaper:"Diapers",pump:"Pumping",vaccine:"Vaccines",medical:"Health"};
const timer = {seconds:"Duration (Seconds)",end:"End Date/time"};
const breast = {first:"Begin Side",last:"End Side",leftSeconds:"Left Duration (Seconds)",rightSeconds:"Right Duration (Seconds)"};
const bottle = {type:"Type",milk:"Breast Milk Volume",milkUnit:"Breast Milk Volume Unit",
  brand:"Formula Name",formula:"Formula Volume",formulaUnit:"Formula Volume Unit",volume:"Volume",volumeUnit:"Volume Unit"};

// Keep an explicit list of fields. Other Nara activities, account details,
// photos and caregiver names never become part of a Cubby journal.
export const kinds = {
  medical:{label:"Medical",group:"medical",fields:{medication:"Medication",temperature:"Temperature",temperatureUnit:"Temperature Unit"}},
  vaccine:{label:"Vaccine",group:"vaccine",fields:{vaccine:"Vaccine"}},
  diaper:{label:"Diaper",group:"diaper",fields:{type:"Type",detail:"Detail",color:"Dirty Color",texture:"Dirty Texture"}},
  sleep:{label:"Sleep",group:"sleep",fields:timer},
  breast:{label:"Breastfeed",group:"feeding",fields:breast},
  bottle:{label:"Bottle Feed",group:"feeding",fields:bottle},
  combo:{label:"Combo Feed",group:"feeding",fields:{...breast,...bottle}},
  solid:{label:"Solid Feed",group:"feeding",fields:{food:"Food",meal:"Meal"}},
  pump:{label:"Pump",group:"pump",fields:{...timer,left:"Left Volume",leftUnit:"Left Volume Unit",
    right:"Right Volume",rightUnit:"Right Volume Unit",total:"Total Volume",totalUnit:"Total Volume Unit"}}
};

export function localTime(value) {
  if (typeof value !== "string") return "";
  const parsed = value.match(/^(\d{4}-\d\d-\d\d)(?:[ T]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?$/);
  if (!parsed || !validDate(parsed[1])) return "";
  return parsed[1] + (parsed[2] ? " "+parsed[2]+":"+parsed[3]+":"+(parsed[4] || "00") : "");
}

export function cleanActivity(raw) {
  if (!raw || typeof raw.kind !== "string" || !Object.hasOwn(kinds,raw.kind)) return null;
  const start = localTime(raw.start);
  if (!start) return null;
  const event = {kind:raw.kind,start};
  for (const k of [...Object.keys(kinds[raw.kind].fields),"sourceId","note"]) {
    let value = raw[k];
    if (value == null || value === "") continue;
    if (typeof value !== "string" || value.length > (k === "sourceId" ? 150 : 1000)) return null;
    if (k === "end") {
      value = localTime(value);
      if (!value || value < start) return null;
    }
    if (/seconds$/i.test(k) && !/^\d{1,8}(?:\.\d+)?$/.test(value)) return null;
    if (["milk","formula","volume","left","right","total"].includes(k) && !/^\d{1,6}(?:[.,]\d+)?$/.test(value)) return null;
    event[k] = value;
  }
  if (event.kind === "vaccine" && !event.vaccine) return null;
  return event;
}

// Different activities can share a timestamp. Use Nara's event ID when
// available. For stripped-down CSVs match all structured fields except notes.
export function activityKey(event) {
  if (event.sourceId) return "id:"+event.sourceId;
  return JSON.stringify([event.kind,event.start,...Object.keys(kinds[event.kind].fields).map(k=>event[k])]);
}

export function eventDate(dateTime) {
  const time = dateTime.slice(11,16);
  return prettyDate(dateTime.slice(0,10)) + (time ? " · "+time : "");
}

export const duration = value => {
  const seconds = Math.round(Number(value));
  const h = Math.floor(seconds/3600), m = Math.floor(seconds/60)%60, s = seconds%60;
  return [h && h+"h",m && m+"m",s && s+"s"].filter(Boolean).join(" ") || "0s";
};
const words = s => s?.replaceAll("_"," ").toLowerCase();
export function activitySummary(e) {
  const parts = [];
  if (e.medication) parts.push(e.medication);
  if (e.temperature) parts.push(e.temperature+(e.temperatureUnit ? " °"+e.temperatureUnit : " (unit missing)"));
  if (e.vaccine) parts.push(e.vaccine.replace(/[\r\n]+/g,", "));
  if (e.meal) parts.push(e.meal);
  if (e.food) parts.push(e.food);
  const specified = e.type==="Breast Milk" && e.milk || e.type==="Formula" && e.formula;
  if (e.type && !specified) parts.push(e.type==="Dirty Wet" ? "Wet & dirty" : e.type);
  for (const k of ["detail","color","texture"]) if (e[k]) parts.push(words(e[k]));
  if (e.seconds) parts.push(duration(e.seconds));
  if (e.end) parts.push("Until "+(e.end.slice(0,10) === e.start.slice(0,10) && e.end.length > 10 ? e.end.slice(11,16) : eventDate(e.end)));
  if (e.kind === "sleep" && !e.end && !e.seconds) parts.push("End not recorded");
  if (e.first) parts.push("Started "+words(e.first));
  if (e.leftSeconds) parts.push("Left "+duration(e.leftSeconds));
  if (e.rightSeconds) parts.push("Right "+duration(e.rightSeconds));
  if (e.last) parts.push("Ended "+words(e.last));
  if (e.brand) parts.push(e.brand);
  for (const [k,label] of Object.entries({milk:"Breast milk ",formula:"Formula ",volume:"",left:"Left ",right:"Right ",total:"Total "})) {
    if (!e[k]) continue;
    const unit = e[k+"Unit"]?.toUpperCase();
    const suffix = unit === "ML" ? "mL" : words(unit) || "(unit missing)";
    parts.push(label+e[k]+" "+suffix);
  }
  return parts.join(" · ") || "No details recorded";
}
