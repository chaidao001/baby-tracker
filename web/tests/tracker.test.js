import {test} from "node:test";
import assert from "node:assert/strict";
import {activitySummary} from "../public/activities.js";
import {activityForm,activityInputs,elapsed,eventValue,makeEvent} from "../public/tracker.js";
import {parseNara,planNara,applyNara} from "../public/nara.js";

const start="2024-07-01T23:30";
const log=(kind,fields)=>makeEvent({kind},{start,...fields});

test("Combo feed shows both sides, amounts, formula and the combined volume",()=>{
  const event=log("bottle",{kind:"combo",first:"LEFT",last:"RIGHT",leftSecondsMin:"7",leftSecondsSec:"3",
    rightSecondsMin:"10",milk:"35,5",milkUnit:"ML",formula:"30",formulaUnit:"ML",brand:"Example",volumeUnit:"OZ",note:"  Bedtime  "});
  assert.equal(event.kind,"combo");
  assert.equal(event.leftSeconds,"423");
  assert.equal(event.rightSeconds,"600");
  assert.equal(event.note,"Bedtime");
  assert.equal(event.volumeUnit,undefined);
  assert.equal(eventValue(event),"65.5 mL");
  assert.match(activitySummary(event),/Started left.*Left 7m 3s.*Right 10m.*Ended right.*Example.*35,5 mL.*30 mL/);
  assert.equal(eventValue({...event,formulaUnit:"OZ"}),"35,5 mL + 30 oz");
  assert.equal(eventValue({...event,kind:"breast"}),"17m 3s");
  assert.equal(eventValue(log("pump",{left:"40",right:"50",leftUnit:"ML",rightUnit:"ML"})),"90 mL");
});

test("Calculate overnight sleep and retain a Nara ID and duration on a note edit",()=>{
  const end="2024-07-02T01:00:13";
  assert.equal(elapsed(start,end),5413);
  const sleep=log("sleep",{end});
  assert.equal(eventValue(sleep),"1h 30m 13s");
  const imported={...sleep,sourceId:"fixture",seconds:"5413.125"};
  const saved=makeEvent(imported,{start,end,note:"Updated",secondsMin:"90",secondsSec:"13.125"});
  assert.deepEqual(saved,{...imported,note:"Updated"});
  assert.equal(makeEvent(saved,{start,end:"2024-07-02T01:30"}).seconds,"7200");
  assert.equal(log("sleep",{secondsMin:"20",secondsSec:"5,5"}).seconds,"1205.5");
  assert.equal(makeEvent({kind:"vaccine",start:"2024-07-01"},{start:"2024-07-01T00:00",vaccine:"Example"}).start,"2024-07-01");
});

test("Reject invalid time, duration, volume and temperature and avoid empty feeds",()=>{
  assert.throws(()=>log("sleep",{end:start}),/after the start/);
  assert.throws(()=>log("sleep",{end:"2024-07-01T10:00"}),/after the start/);
  assert.throws(()=>log("breast",{leftSecondsMin:"-1"}),/minutes/);
  assert.throws(()=>log("pump",{secondsSec:"60"}),/seconds/);
  assert.throws(()=>log("bottle",{formula:"-2"}),/amounts/);
  assert.throws(()=>log("medical",{temperature:"abc"}),/temperature/);
  assert.throws(()=>log("bottle",{milkUnit:"ML",formulaUnit:"ML"}),/details/);
});

test("Forms preserve imported choices and escape text and notes",()=>{
  const form=activityForm({kind:"diaper",start,type:'"wet"',color:"<tag>",note:"</textarea><b>"},false);
  assert.match(form,/value="&quot;wet&quot;" selected/);
  assert.match(form,/&lt;tag&gt;/);
  assert.match(form,/&lt;\/textarea&gt;&lt;b&gt;/);
  assert.doesNotMatch(form,/<tag>|<b>/);
  assert.match(activityInputs({kind:"bottle"},true),/value="OZ" selected/);
  assert.match(activityInputs({kind:"solid"},false),/name="food"/);
});

test("Import medical details with optional notes and skip on repeat import",()=>{
  const [source]=parseNara("Type,Start Date/time,[Medical] Medication,[Medical] Temperature,[Medical] Temperature Unit,Note,_activityKey\n"+
    "Medical,2024-07-03 12:50:00,Example,37.2,C,Checkup,e42");
  const child={name:"Example",birth:"2024-07-01",sex:"boys",id:"test",entries:[]};
  const plan=planNara(source,child);
  assert.equal(applyNara(child,plan,["medical"]).events[0].note,undefined);
  const saved=applyNara(child,plan,["medical"],true);
  const [record]=saved.events;
  assert.equal(record.note,"Checkup");
  assert.equal(eventValue(record),"37.2 °C");
  assert.equal(activitySummary(record),"Example · 37.2 °C");
  assert.equal(planNara(source,saved).events.length,0);
});
