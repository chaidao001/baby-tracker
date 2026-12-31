import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  addDays, age, days, lastDay, metrics, loadTables, atZ, percentile, zScore, read,
  ordinal, display, parseInput, positionAt, today
} from "../public/growth.js";
import {validate,saveVisit,empty} from "../public/store.js";
import {plot, timeline, references} from "../public/chart.js";

const csv = readFileSync(new URL("../public/assets/standards.csv",import.meta.url),"utf8");
const tables = loadTables(csv);
const near = (v, ref, eps = 1e-7) => assert.ok(Math.abs(v-ref)<eps, `${v} vs ${ref}`);
const measurement = (sex,key,d,value,position = positionAt(d)) =>
  read(tables,{sex,birth:"2020-02-29"},{date:addDays("2020-02-29",d),[key]:value,position},key);

test("Every daily row for both sexes and all three measures returns the expected percentiles",()=>{
  let count = 0;
  for (const sex of ["boys","girls"]) for (const k of metrics) {
    const table = tables[sex][k];
    assert.equal(table.length,lastDay+1);
    for (const row of table) {
      for (const [z,p] of [[-1.880793608151251,3],[0,50],[1.880793608151251,97]]) {
        near(percentile(zScore(row,atZ(row,z),k)),p);
      }
      count++;
    }
  }
  assert.equal(count,11142);
  assert.throws(()=>loadTables(csv.slice(400)));
  assert.throws(()=>loadTables(csv.replace("boys,0,", "boys,1,")));
});

test("Expanded WHO workbooks and weight-tail fixtures",()=>{
  const fixtures = [
    ["boys","weight",0,2.507,3],["girls","weight",90,7.369,97],
    ["boys","length",90,57.47,3],["girls","length",1856,118.946,97],
    ["girls","head",0,31.651,3],["boys","head",90,42.682,97]
  ];
  for (const [sex,key,d,v,p] of fixtures) near(measurement(sex,key,d,v).rank,p,.05);
  near(measurement("girls","weight",180,7.5).rank,60.27482179);
  near(measurement("boys","weight",0,6.1).z,4.749363979);
  near(measurement("boys","weight",0,1.8).z,-3.7395894246);
  near(measurement("boys","length",730,87.1018,"standing").rank,50);
  near(measurement("boys","length",731,87.8303,"lying").rank,50);
  near(measurement("girls","head",1856,49.9652).rank,50);
  for(const d of [-1,1857]) assert.equal(measurement("girls","weight",d,3),null);
  near(zScore({l:0,m:5,s:0.1},5*Math.exp(0.13),"weight"),1.3);
  assert.deepEqual([.1,1,2,3,11,12,13,21,22,23,99,99.99].map(ordinal),
    ["<1st","1st","2nd","3rd","11th","12th","13th","21st","22nd","23rd","99th",">99th"]);
});

test("Wall dates, leap days and units",()=>{
  assert.equal(days("2024-03-30","2024-04-01"),2);
  assert.equal(addDays("2024-02-28",2),"2024-03-01");
  assert.equal(age("2024-01-31","2024-02-29"),"1 month");
  assert.equal(age("2024-02-29","2025-02-28"),"1 year");
  near(parseInput(" 6,28 ","weight","metric"),6.28);
  near(parseInput("20.5","length","imperial"),52.07);
  near(parseInput("10","weight","imperial"),4.5359237);
  near(parseInput("٣٥٫٦","head","metric"),35.6);
  assert.equal(display(4.5359237,"weight","imperial"),"10");
  for (const x of ["","-.1","0","1.2.3","7kg","1e2","3,000.1","3100","Infinity"])
    assert.equal(parseInput(x,"weight","metric"),null);
});

test("A new journal starts empty and has no selected profile",()=>{
  const fresh = empty();
  assert.deepEqual(fresh.children, []);
  assert.equal(fresh.selected, null);
  assert.deepEqual(validate(fresh), fresh);
  assert.equal(validate({...fresh, units:"imperial"}).children.length, 0);
});

test("Partial visits, dates, validation, switching profiles and backup round-trip",()=>{
  const p = {name:"Test",sex:"girls",id:"one",birth:addDays(today(),-120),entries:[]};
  const family = {...empty(),children:[p,{...p,id:"two"}],selected:p.id};
  const a = {date:today(),head:38,note:"💜"};
  const b = {date:p.birth,weight:3.7,note:""};
  const next = saveVisit(saveVisit(family,a),b);
  assert.equal(family.children[0].entries.length,0);
  assert.deepEqual(next.children[0].entries.map(e=>e.date),[p.birth,today()]);
  assert.throws(()=>saveVisit(next,a));
  assert.throws(()=>saveVisit(next,{...a,date:addDays(today(),1)}));
  assert.throws(()=>saveVisit(next,{...a,date:addDays(p.birth,-1)}));
  assert.throws(()=>saveVisit(next,{...a,head:undefined, date:addDays(today(),-1)}));
  assert.throws(()=>saveVisit(next,{...a,head:Infinity},a.date));
  const updated = saveVisit(next,{...a,length:60},a.date);
  assert.equal(updated.children[0].entries[1].length,60);
  const family2 = saveVisit({...updated,selected:"two"},b);
  assert.equal(family2.children[1].entries.length,1);
  assert.equal(family2.children[0].entries.length,2);
  assert.deepEqual(validate(JSON.parse(JSON.stringify(family2))),family2);
  for(const bad of [null,{}, {...family,children:[p,p]}, {...family,selected:"missing"},
    {...family,children:[{...p,birth:"2025-02-29"}]}, {...family,children:[{...p,id:"demo"}]}])
    assert.throws(()=>validate(bad));
});

test("All chart ranges, including birth and day 1,856, give finite coordinates",()=>{
  for (const d of [0,1,28,29,92,93,184,185,366,367,730,731,732,1096,1826,1856]) {
    const [end] = timeline(d);
    assert.ok(end >= d && end <= lastDay);
    for (const k of metrics) for (const mode of ["curves","percentile"]) {
      const table = tables.girls[k];
      const p = measurement("girls",k,d,table[d].m);
      const svg=plot(248,[p],table,k,"imperial",mode);
      assert.doesNotMatch(svg,/NaN|undefined|Infinity/);
      assert.match(svg,/50th percentile/);
    }
  }
});

test("All nine labeled WHO curves match their percentile on both charts at each age range",()=>{
  assert.deepEqual(references.map(([pct])=>pct),[2,5,10,25,50,75,90,95,98]);
  for (const sex of ["girls","boys"]) for (const key of metrics) {
    const table=tables[sex][key];
    for (const d of [0,28,92,184,366,730,731,1096,lastDay]) {
      for (const [pct,z] of references) near(percentile(zScore(table[d],atZ(table[d],z),key)),pct,1e-6);
      const point=measurement(sex,key,d,table[d].m);
      const svg=plot(248,[point],table,key,"metric","curves",point.date,350);
      assert.equal(svg.match(/class="reference\b/g).length,9);
      const labels=[...svg.matchAll(/class="curve-label[^"]*" x="[^"]+" y="([^"]+)"[^>]*>(\d+)%/g)];
      assert.deepEqual(labels.map(m=>Number(m[2])),references.map(([pct])=>pct));
      let last=350;
      for (const [,y] of labels) {
        assert.ok(last-Number(y)>=17.99 && Number(y)>=24);
        last=Number(y);
      }
    }
  }
});

test("The selected date drives the large chart readout and the percentile trend",()=>{
  const data=tables.girls.weight;
  const points=[0,40,90].map(d=>measurement("girls","weight",d,data[d].m));
  const chart=mode=>plot(365,points,data,"weight","metric",mode,points[1].date,556);
  assert.match(chart("curves"),/viewBox="0 0 365 556"/);
  assert.match(chart("curves"),/aria-valuenow="2"/);
  assert.equal(chart("curves").match(/class="dot"/g).length,3);
  assert.match(chart("percentile"),/class="trend" d="M[\d.]+,274L[\d.]+,274L[\d.]+,274"/);
});
