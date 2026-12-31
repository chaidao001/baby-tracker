import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import vm from "node:vm";
import {parseNara, planNara, applyNara, columnWarning} from "../public/nara.js";
import {activitySummary, groupLabels} from "../public/activities.js";
import {empty, validate} from "../public/store.js";
import {loadTables, metrics, read} from "../public/growth.js";

const asset = path => readFileSync(new URL("../public/assets/"+path,import.meta.url),"utf8");
const example = asset("nara-example.csv");
// This file ships with the app. Review every row before changing this
// fingerprint. Stop before an assertion can print any imported personal data.
const sampleHash = createHash("sha256").update(example.replaceAll("\r\n","\n")).digest("hex");
assert.ok(sampleHash === "cd55375e1cbcf80b3b7f229396d6f8e09892f2f619f8ba49a73356f92cecaaf7",
  "The public sample CSV changed. Verify it contains only fictional records before publishing.");
const groups = Object.keys(groupLabels);
const baby = {id:"sample",name:"Sample",birth:"2024-01-01",sex:"girls",entries:[]};
const check = child => validate({...empty(),selected:child.id,children:[child]}).children[0];

test("Nara CSV sample joins same-day measurements, handles mixed units and multiline vaccines",()=>{
  const [source] = parseNara(example);
  const child = {...baby,name:source.name,birth:source.birth,sex:source.sex};
  assert.equal(source.name,"Example Baby");
  assert.equal(source.birth,"2026-07-01");
  assert.equal(source.sex,"girls");
  const plan = planNara(source,child);
  assert.equal(plan.additions.length,3);
  assert.deepEqual(plan.entries[1],{date:"2026-08-01",position:"lying",note:"",
    weight:9.2*0.45359237,length:21.2*2.54,head:14.4*2.54});
  assert.equal(plan.events.length,8);
  assert.equal(activitySummary(plan.events[0]),"DTaP, Hib");
  assert.match(activitySummary(plan.events.find(e=>e.kind==="sleep")),/2h 15m.*Aug 31, 2026/);
  assert.match(activitySummary(plan.events.find(e=>e.kind==="breast")),/Left 10m 30s.*Right 8m 30s/);
  assert.match(activitySummary(plan.events.find(e=>e.formula)),/Formula 3 oz/);
  const tables = loadTables(asset("standards.csv"));
  for (const entry of plan.entries) for (const key of metrics) assert.ok(read(tables,child,entry,key));
  const saved = check(applyNara(child,plan,groups));
  assert.ok(saved.events.every(e=>!e.note));
  assert.deepEqual(check(JSON.parse(JSON.stringify(saved))),saved);
  assert.deepEqual(child.entries,[]);
  assert.equal(child.events,undefined);
  const again = planNara(source,saved);
  assert.equal(again.events.length + again.additions.length,0);
  assert.equal(again.skipped.existing,17);
});

test("Spreadsheet title line before a Nara header, quoted text, optional notes and category selection",()=>{
  const text = '\uFEFFtest\r\nType,Start Date/time,Profile Name,[Growth] Weight,[Growth] Weight Unit,Note,[Diaper] Type,_activityKey\r\n'+
    'Growth,2024-01-01 23:41:02,"Name, ""B""",3.5,KG,"check, again",,w\r\n'+
    'Diaper,2024-01-01 22:52:00,"Name, ""B""",,,"two\r\nlines",Dirty Wet,d1\r\n'+
    'Diaper,2024-01-01 22:52:00,"Name, ""B""",,,"two\r\nlines",Dirty Wet,d1\r\n';
  const [source] = parseNara(text);
  assert.equal(source.name,'Name, "B"');
  const plan = planNara(source,baby);
  assert.equal(plan.skipped.duplicate,1);
  const growth = applyNara(baby,plan,["growth"]);
  assert.equal(growth.entries[0].note,"");
  assert.equal(growth.events,undefined);
  const activities = applyNara(baby,plan,["diaper"],true);
  assert.equal(activities.entries.length,0);
  assert.equal(activities.events[0].note,"two\r\nlines");
  assert.equal(activities.events[0].type,"Dirty Wet");
  assert.equal(applyNara(baby,plan,groups,true).entries[0].note,"check, again");
  assert.equal(planNara(source,activities).events.length,0);
});

test("Keep existing measurements and notes, refuse ambiguous conflicts and invalid dates or units",()=>{
  const child = {...baby,entries:[{date:baby.birth,weight:3.6,position:"lying",note:"keep"}]};
  const [source] = parseNara(`Type;Start Date/time;[Growth] Weight;[Growth] Weight Unit;[Growth] Head Size;[Growth] Head Size Unit;Note
Growth;2024-01-01;3;KG;34,5;CM;discard
Growth;2024-01-02;4;KG;;;
Growth;2024-01-02;4.3;KG;;;
Growth;2024-01-03;3200;G;;;
Growth;2024-01-03;3200;G;;;
Growth;2024-02-30;4;KG;;;
Growth;2024-02-01;12;;;; 
Growth;2024-02-01;-2;KG;;;
Growth;2023-12-25;12;LB;;;
Growth;2999-12-25;20;LB;;;`);
  const plan = planNara(source,child);
  assert.deepEqual(plan.skipped,{invalid:3,outside:2,existing:1,duplicate:1,conflict:2});
  assert.deepEqual(plan.entries,[{...child.entries[0],head:34.5},
    {date:"2024-01-03",weight:3.2,note:"",position:"lying"}]);
  assert.equal(child.entries[0].head,undefined);
  assert.equal(applyNara(child,plan,groups,true).entries[0].note,"keep");
});

test("Separate profiles by ID, skip parents and refuse mismatched baby details",()=>{
  const result = parseNara(`Type,Profile Name,_profileKey,Start Date/time,[Profile] Type,[Profile] Birth Date,[Profile] Sex,[Vaccine] Vaccine
Profile,Child,A,,CHILD,2024-01-01,FEMALE,
Profile,Child,B,,CHILD,2024-01-02,MALE,
Profile,Adult,C,,PARENT,1995-01-01,FEMALE,
Vaccine,Child,A,2024-01-03,,,,One
Vaccine,Child,B,2024-01-03,,,,Two
Vaccine,Adult,C,2024-01-03,,,,Three`);
  assert.equal(result.length,2);
  assert.equal(planNara(result[0],baby).events[0].vaccine,"One");
  assert.throws(()=>planNara(result[1],baby),/birthday or WHO chart/);
  assert.equal(result[1].sex,"boys");
});

test("Activities work independently of growth and record feeding details without caregiver information",()=>{
  const [source] = parseNara(`Type,Start Date/time,[Combo Feed] Left Duration (Seconds),[Combo Feed] Formula Volume,[Combo Feed] Formula Volume Unit,[Solid Feed] Food,Created By Caregiver
Combo Feed,2024-07-02 07:05:00,145,60,ML,,Private
Solid Feed,2024-07-02 07:05:00,,,,Pears,Private
Solid Feed,2024-07-02 07:05:00,,,,Pears,Private
Sleep,2024-07-02 25:65:45,,,,,Private
Routine,2024-07-02 12:23:45,,,,,Private`);
  const plan = planNara(source,baby);
  assert.equal(plan.skipped.invalid,1);
  assert.equal(plan.skipped.duplicate,1);
  const saved = check(applyNara(baby,plan,["feeding"]));
  assert.equal(saved.events.length,2);
  assert.match(activitySummary(saved.events[0]),/Left 2m 25s.*Formula 60 mL/);
  assert.equal(activitySummary(saved.events[1]),"Pears");
  assert.equal(JSON.stringify(saved).includes("Private"),false);
  assert.equal(planNara(source,saved).events.length,0);
});

test("Reject malformed files and malformed activity backups",()=>{
  for (const s of ["","wrong,format","Type,Start Date/time\nSleep,\"unfinished",
    "Type,Start Date/time\nVaccine,2024-01-01,extra","Type,Start Date/time\nUnsupported,2024-01-01"])
    assert.throws(()=>parseNara(s));
  const good = {kind:"diaper",start:"2024-01-02 01:02:03",type:"Wet"};
  for (const bad of [null,{},[good,good],[{...good,kind:"constructor"}],[{...good,start:"2023-12-31"}],
    [{...good,type:{}}],[{...good,note:"a".repeat(1001)}],[{...good,kind:"sleep",end:"2024-01-01"}]])
    assert.throws(()=>check({...baby,events:bad}));
  assert.deepEqual(check({...baby,events:[{...good,extra:"no"}]}).events,[good]);
});


function syntheticExport() {
  const headers = ["Type","Profile Name","Start Date/time",...Array(47).fill(""),
    "[Profile] Birth Date","[Profile] Birth Date (Adjusted)","[Profile] Sex","[Profile] Type","_familyKey","_profileKey","_activityKey"];
  headers[6]="Note";
  headers[13]="[Growth] Weight";
  headers[14]="[Growth] Weight Unit";
  const record = (...parts) => parts.map(x=>'"'+x.replaceAll('"','""')+'"').join(",");
  const growth = headers.map(()=>""), profile = headers.map(()=>"");
  growth[0]="Growth"; growth[1]="Example"; growth[2]="2024-01-01";
  growth[6]='Example, "quoted"'; growth[13]="3.4"; growth[14]="KG";
  growth[54]="family"; growth[55]="profile"; growth[56]="activity";
  profile[0]="Profile"; profile[1]="Example"; profile[50]="2024-01-01";
  profile[52]="FEMALE"; profile[53]="CHILD"; profile[54]="family"; profile[55]="profile";
  return [record(...headers),record(...growth),record(...profile.slice(0,-1))];
}

test("A missing final activity ID preserves the profile and all 57-column data rows",()=>{
  const [header,record,tail] = syntheticExport();
  const syntheticRows = 3000;
  const text = [header,...Array(syntheticRows).fill(record),tail].join("\r\n")+"\r\n";
  const [source] = parseNara(text);
  assert.deepEqual(source.layout,{columns:57,adjusted:1,skipped:0});
  assert.equal(source.values.length,syntheticRows);
  assert.equal(source.birth,baby.birth);
  assert.equal(source.sex,baby.sex);
  assert.equal(planNara(source,baby).entries[0].weight,3.4);
  const [extra] = parseNara([header,record+",,",tail+","].join("\n"));
  assert.equal(extra.layout.adjusted,1);
  assert.equal(extra.values[0].note,'Example, "quoted"');
});

test("Skip ambiguous extra data and report the physical line after a title and a multiline quote",()=>{
  const [header,record,tail] = syntheticExport();
  const [source] = parseNara(["Table",header,record.replace("quoted","two\r\nlines"),record+",unknown",tail].join("\r\n"));
  assert.equal(source.values.length,1);
  assert.equal(source.layout.skipped,1);
  assert.match(columnWarning(source.layout),/Line 5 has 58 columns. Expected 57/);
  assert.throws(()=>parseNara(header+"\n"+record+",unknown"),/Line 2 has 58 columns/);
  assert.throws(()=>parseNara("Type,Start Date/time,Note\nSleep,2024-01-01,\"unclosed"),/line 2/);
});

test("Offline checker only offers a byte-preserving copy for a single short final row",async()=>{
  const html = readFileSync(new URL("../Check Nara CSV.html",import.meta.url),"utf8");
  assert.match(html,/connect-src 'none'/);
  const controls = {file:{},pick:{},save:{},result:{},download:{
    hasAttribute(k) {return k in this;}, removeAttribute(k) {delete this[k];}
  }};
  let output;
  const env = {TextDecoder,Blob,DOMException,document:{getElementById:id=>controls[id]},window:{addEventListener(){}},
    URL:{createObjectURL:b=>{output=b;return "blob:local";},revokeObjectURL:()=>{output=null;}}};
  vm.runInNewContext(html.split("<script>")[1].split("</script>")[0],env);
  async function open(s) {
    controls.file.files=[new Blob([s])];
    await controls.file.onchange();
  }
  const [header,record,tail]=syntheticExport();
  const first = "\ufeff"+header+"\r\n"+record.replace("quoted","two\r\nlines")+"\r\n";
  for (const newline of ["","\n","\r\n"]) {
    await open(first+tail+newline);
    assert.equal(controls.save.hidden,false);
    assert.equal(controls.result.textContent,"Header · 57 columns\nLine 4 · 56 columns");
    const copy = Buffer.from(await output.arrayBuffer());
    assert.deepEqual(copy,Buffer.from(first+tail+","+newline));
    assert.equal(parseNara(copy.toString())[0].layout.adjusted,0);
  }
  for (const bad of [first+tail+",\r\n",first+tail+"\n"+record,first+tail+"\n"+tail,
    first+tail+",unexpected,extra",first.replace("_activityKey","different")+tail,first+'"unclosed']) {
    await open(bad);
    assert.equal(controls.save.hidden,true);
    assert.equal(output,null);
    assert.doesNotMatch(controls.result.textContent,/Example|unclosed/);
  }
});
