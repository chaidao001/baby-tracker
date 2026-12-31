import {today,prettyDate,days} from "./growth.js";
import {kinds,duration,localTime,cleanActivity} from "./activities.js";

export const esc = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  .replaceAll('"',"&quot;").replaceAll("'","&#39;");
export const feedTypes = {bottle:"Bottle",breast:"Breastfeed",combo:"Combo feed",solid:"Solids"};
export const firstKind = group => group==="feeding" ? "bottle" : group;
export const addLabels={feeding:"Add feeding",sleep:"Add sleep",diaper:"Add diaper",pump:"Add pumping session",medical:"Add health record",vaccine:"Add vaccine"};
export const logTitle = kind => feedTypes[kind] || kinds[kind].label;
export const shortDate = date => prettyDate(date,date.slice(0,4)!==today().slice(0,4));
export function when(stamp) {
  const date=stamp.slice(0,10), ago=days(date,today());
  return (ago===0 ? "Today" : ago===1 ? "Yesterday" : shortDate(date))+(stamp.length>10 ? " · "+stamp.slice(11,16) : "");
}
const volUnit = u => u==="ML" ? "mL" : u?.replaceAll("_"," ").toLowerCase() || "(unit missing)";
const volume = (e,k) => e[k]+" "+volUnit(e[k+"Unit"]);
function pair(e,a,b) {
  if (!e[a]) return e[b] ? volume(e,b) : "";
  if (!e[b]) return volume(e,a);
  if (e[a+"Unit"]!==e[b+"Unit"] || !e[a+"Unit"]) return volume(e,a)+" + "+volume(e,b);
  const sum=Number(e[a].replace(",","."))+Number(e[b].replace(",","."));
  return Number(sum.toFixed(3))+" "+volUnit(e[a+"Unit"]);
}
const wallTime = stamp => Date.parse((stamp.length===10 ? stamp+"T00:00:00" : stamp.replace(" ","T"))+"Z");
const difference = (a,b) => (wallTime(b)-wallTime(a))/1000;
export function eventValue(e) {
  switch (e.kind) {
    case "sleep": return e.seconds ? duration(e.seconds) : e.end ? duration(difference(e.start,e.end)) : "No end time";
    case "breast": return e.leftSeconds || e.rightSeconds ? duration(Number(e.leftSeconds || 0)+Number(e.rightSeconds || 0)) : e.first;
    case "bottle": case "combo": return e.volume ? volume(e,"volume") : pair(e,"milk","formula") || e.type;
    case "diaper": return e.type === "Dirty Wet" ? "Wet & dirty" : e.type;
    case "pump": return e.total ? volume(e,"total") : pair(e,"left","right") || (e.seconds && duration(e.seconds));
    case "solid": return e.food;
    case "vaccine": return e.vaccine?.replace(/[\r\n]+/g,", ");
    case "medical": return e.temperature ? e.temperature+" °"+(e.temperatureUnit || "?") : e.medication;
  }
}

function options(name,label,values,current="",optional=false) {
  const choices=Object.entries(values);
  if (current && !Object.hasOwn(values,current)) choices.unshift([current,current]);
  if (optional) choices.unshift(["","—"]);
  return `<label>${label}<select name="${name}">${choices.map(([id,text])=>
    `<option value="${esc(id)}" ${id===current ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></label>`;
}
const input=(name,label,value="",attrs="")=>`<label>${label}<input name="${name}" value="${esc(value)}" maxlength="1000" ${attrs}></label>`;
const memo=(name,label,value="",required=false)=>`<label>${label}<textarea name="${name}" maxlength="1000" ${required ? "required" : ""}>${esc(value)}</textarea></label>`;
const two = (left,right) => `<div class="two-fields">${left}${right}</div>`;
const timeInput=(name,title,stamp,required=false)=>input(name,title,stamp?.replace(" ","T").replace(/^(\d{4}-\d\d-\d\d)$/,"$1T00:00"),
  `type="datetime-local" step="1" max="${today()}T23:59:59" ${required ? "required" : ""}`);

export function activityInputs(e,imperial) {
  const text=(k,label)=>e[k]?.includes("\n") ? memo(k,label,e[k]) : input(k,label,e[k]);
  const number=(k,label,value)=>input(k,label,value,'inputmode="decimal" type="text" placeholder="—"');
  const amount=(k,label)=>two(number(k,label,e[k]),options(k+"Unit","Unit",{ML:"mL",OZ:"fl oz"},e[k+"Unit"] || (e[k] ? "" : imperial ? "OZ" : "ML"),!!e[k] && !e[k+"Unit"]));
  const minutes=(k,title)=>two(number(k+"Min",title+" · min",e[k] ? Math.floor(e[k]/60) : ""),number(k+"Sec","Seconds",e[k] ? Number((e[k]%60).toFixed(3)) : ""));
  const side = {LEFT:"Left",RIGHT:"Right"};
  const breast=()=>minutes("leftSeconds","Left")+minutes("rightSeconds","Right")+
    two(options("first","First side",side,e.first,true),options("last","Last side",side,e.last,true));
  const bottle=()=>options("type","Milk type",{"Breast Milk":"Breast milk",Formula:"Formula",Mixed:"Mixed",Other:"Other"},e.type,true)+
    amount("milk","Breast milk")+amount("formula","Formula")+text("brand","Formula name")+
    (e.volume || (!e.milk && !e.formula && e.start) ? amount("volume","Bottle total") : "");
  const timed=()=>timeInput("end","End time",e.end)+`<div class="manual-duration" ${e.end ? "hidden":""}>${minutes("seconds","Duration")}</div><output id="elapsed"></output>`;
  switch (e.kind) {
    case "breast": return breast();
    case "bottle": return bottle();
    case "combo": return breast()+bottle();
    case "solid": return text("meal","Meal")+memo("food","Foods",e.food);
    case "sleep": return timed();
    case "pump": return timed()+amount("left","Left volume")+amount("right","Right volume")+amount("total","Total if undivided");
    case "diaper": return options("type","Diaper",{"Wet":"Wet","Dirty":"Dirty","Dirty Wet":"Wet and dirty","Dry":"Dry"},e.type)+
      text("detail","Details")+two(text("color","Color"),text("texture","Texture"));
    case "vaccine": return memo("vaccine","Vaccines",e.vaccine,true);
    case "medical": return two(number("temperature","Temperature",e.temperature),
      options("temperatureUnit","Unit",{C:"°C",F:"°F"},e.temperatureUnit || (e.temperature ? "" : imperial ? "F":"C"),!!e.temperature && !e.temperatureUnit))+memo("medication","Medication",e.medication);
  }
}

export function activityForm(e,imperial) {
  const now = new Date(), stamp = today()+"T"+now.toTimeString().slice(0,5);
  const feeding = kinds[e.kind].group==="feeding";
  return `<form id="activity-form">
    ${feeding && !e.start ? options("kind","Feeding type",feedTypes,e.kind) : ""}
    ${timeInput("start",["sleep","pump","breast","combo"].includes(e.kind) ? "Start time" : "Date and time",e.start || stamp,true)}
    <div id="event-fields">${activityInputs(e,imperial)}</div>
    ${memo("note","Notes",e.note)}
    <button class="primary" type="submit">${e.start ? "Save changes" : "Save"}</button>
    ${e.start ? '<button class="danger" type="button" id="remove-activity">Delete activity</button>' : ""}
  </form>`;
}

export function elapsed(start,end) {
  const a=localTime(start), b=localTime(end);
  return a && b && b>a ? difference(a,b) : null;
}

export function makeEvent(original,values) {
  const e={kind:values.kind || original.kind, start:localTime(values.start), note:values.note?.trim()};
  if (original.sourceId) e.sourceId=original.sourceId;
  if (original.start?.length===10 && e.start===original.start+" 00:00:00") e.start=original.start;
  for (const k of Object.keys(kinds[e.kind].fields)) {
    if (/seconds$/i.test(k)) {
      const m=values[k+"Min"]?.trim(), s=values[k+"Sec"]?.trim();
      if (m || s) {
        if (!/^\d*$/.test(m || "") || !/^(?:\d+(?:[.,]\d+)?)?$/.test(s || "")) throw Error("Enter minutes and seconds as numbers.");
        const sec=Number((s || "0").replace(",","."));
        if (sec>=60) throw Error("Use 0 to 59 for seconds.");
        e[k]=String(60*Number(m || 0)+sec);
      }
    } else if (values[k]?.trim()) e[k]=values[k].trim();
  }
  if (e.end) {
    e.end=localTime(e.end);
    const length=elapsed(e.start,e.end);
    if (!length) throw Error("The end time must be after the start.");
    // Preserve the elapsed time from Nara when only editing notes, including DST changes.
    e.seconds=e.start===original.start && e.end===original.end && original.seconds ? original.seconds : String(length);
  }
  for (const k of Object.keys(e)) if (k.endsWith("Unit") && !e[k.slice(0,-4)]) delete e[k];
  if (e.temperature && !/^\d{1,3}(?:[.,]\d+)?$/.test(e.temperature)) throw Error("Check the temperature and unit.");
  if (!original.start && !Object.keys(kinds[e.kind].fields).some(k=>e[k]) && !e.note) throw Error("Add details or a note for this activity.");
  const checked=cleanActivity(e);
  if (!checked) throw Error("Check the date, amounts and times.");
  return checked;
}
