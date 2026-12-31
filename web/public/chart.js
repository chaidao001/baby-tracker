import {atZ, factor, unit, display, prettyDate, age, lastDay} from "./growth.js";
import {icon} from "./icons.js";

// Quantiles of the standard normal distribution. WHO supplies a separate
// LMS transformation for each measurement, day of age and reference sex.
export const references = [
  [2,-2.053748911],[5,-1.644853627],[10,-1.281551566],[25,-0.67448975],
  [50,0],[75,0.67448975],[90,1.281551566],[95,1.644853627],[98,2.053748911]
];
const f = n => Number(n.toFixed(2));
const path = coords => "M" + coords.map(([x,y]) => f(x)+","+f(y)).join("L");
const line = (points,cls) => `<path class="${cls}" d="${path(points)}" fill="none"/>`;
const text = (x,y,label,anchor="middle",cls="") =>
  `<text class="${cls}" x="${f(x)}" y="${f(y)}" dy=".34em" text-anchor="${anchor}">${label}</text>`;

export function timeline(last) {
  if (last <= 28) return [28,4,"w",1];
  if (last <= 92) return [92,3,"m",1];
  if (last <= 184) return [184,6,"m",1];
  if (last <= 366) return [366,4,"m",3];
  if (last <= 731) return [731,4,"m",6];
  const years = Math.min(5,Math.ceil(last/365.25));
  return [Math.min(lastDay,Math.max(last,Math.round(years*365.25))),years,"y",1];
}

// Keep the nine labels legible even when WHO curves cluster together.
function separate(positions,top,bottom) {
  const gap = 18;
  const labels = [];
  for (let i=0;i<positions.length;i++) {
    labels.push(Math.max(positions[i],i ? labels[i-1]+gap : top));
  }
  for (let i=labels.length-1;i>=0;i--) {
    labels[i] = Math.min(labels[i],i===labels.length-1 ? bottom : labels[i+1]-gap);
  }
  return labels;
}

export function plot(width,points,table,key,units,mode,selected,height=470) {
  const ranks = mode === "percentile";
  const [end,count,suffix,step] = timeline(points.at(-1).day);
  const left = ranks ? 42 : 34, right = width - (ranks ? 16 : 51), top = 24, bottom = height-32;
  const x = d => left + (right-left)*d/end;
  const convert = value => value / factor(key,units);
  const values = points.map(p => ranks ? p.rank : convert(p.value));
  const samples = new Set([0,1,2,3,end]);
  for (let d=0;d<end;d+=Math.max(1,Math.floor(end/180))) samples.add(d);
  if (end >= 731) {samples.add(730);samples.add(731);}
  const days = [...samples].sort((a,b)=>a-b);
  const curves = ranks ? [] : references.map(([,z])=>days.map(d=>convert(atZ(table[d],z))));
  let lo=0, hi=100, tick=10;
  if (!ranks) {
    const all = [...curves[0], ...curves.at(-1), ...values];
    const a=Math.min(...all), b=Math.max(...all);
    tick = [0.1,0.2,0.25,0.5,1,2,2.5,4,5,10,15,20,25,50,100].find(t=>t>=(b-a)/10);
    lo = Math.max(0, Math.floor(a/tick)*tick);
    hi = Math.ceil(b/tick)*tick;
  }
  const y = v => bottom-(v-lo)/(hi-lo)*(bottom-top);
  let svg = text(left-5,6,ranks ? "%" : unit(key,units),"end","axis-title");
  for (let i=0;i<=Math.round((hi-lo)/tick);i++) {
    const t=f(lo+i*tick);
    svg += line([[left,y(t)],[right,y(t)]], "grid")+text(left-7,y(t),t,"end");
  }
  for (let i=0;i<=count;i++) {
    if (count>5 && width<345 && i%2!==0) continue;
    const px = x(i*end/count);
    svg += line([[px,top],[px,bottom]],"grid")+text(px,height-11,i ? (i*step)+suffix : "Birth");
  }
  if (ranks) {
    for (const rank of [10,25,50,75,90]) {
      svg+=line([[left,y(rank)],[right,y(rank)]],rank===50 ? "reference median" : "reference");
    }
  } else {
    const heights = curves.map(curve=>y(curve.at(-1))).reverse();
    const labels = separate(heights,top,bottom);
    curves.forEach((curve,i)=>{
      const pct=references[i][0], labelY=labels[curves.length-1-i];
      const points=curve.map((v,j)=>[x(days[j]),y(v)]);
      svg += line(points,pct===50 ? "reference median" : "reference");
      svg += line([[right,points.at(-1)[1]],[right+11,labelY]],"connector");
      svg += text(right+15,labelY,pct+"%","start",pct===50 ? "curve-label central" : "curve-label");
    });
  }
  const coords=values.map((v,i)=>[x(points[i].day),y(v)]);
  const active=points.findIndex(p=>p.date===selected);
  const index=active<0 ? points.length-1 : active;
  const point=points[index], [px,py]=coords[index];
  svg += line([[px,py],[px,bottom]],"selection");
  svg += line(coords,"trend-outline")+line(coords,"trend");
  for (const [cx,cy] of coords) svg+=`<circle class="dot" cx="${f(cx)}" cy="${f(cy)}" r="${points.length>50 ? 2.5 : 4.8}"/>`;
  svg+=`<circle class="halo" cx="${px}" cy="${py}" r="12"/><circle class="current" cx="${px}" cy="${py}" r="6.3"/>`;
  return `<svg class="plot" viewBox="0 0 ${width} ${height}" role="slider" aria-label="Select a growth measurement"
    aria-valuemin="1" aria-valuemax="${points.length}" aria-valuenow="${index+1}" tabindex="0"
    aria-valuetext="${prettyDate(point.date)}, ${point.label} percentile" data-left="${left}" data-right="${right}" data-end="${end}">${svg}</svg>`;
}

export function readout(p,birth,key,units) {
  return `<button class="readout" data-action="visit" data-date="${p.date}">
    <span class="stack"><b>${prettyDate(p.date)}</b><small>${age(birth,p.date)}</small></span>
    <span class="reading-value"><strong>${display(p.value,key,units)} ${unit(key,units)}</strong>
    <span>${p.label} percentile</span></span>${icon("right",17)}</button>
    ${p.delta ? '<p class="hint">WHO position adjustment included. History keeps the original value.</p>' : ""}`;
}
