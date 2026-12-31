import {
  loadTables, metrics, titles, lastDay, days, addDays, age, today, prettyDate,
  positionAt, correction, parseInput, unit, display, read
} from "./growth.js";
import {storageKey, validate, saveVisit} from "./store.js";
import {activityInputs,activityForm,makeEvent,elapsed,esc,when,eventValue,firstKind,logTitle,addLabels} from "./tracker.js";
import {kinds, groupLabels, eventDate, activitySummary, duration} from "./activities.js";
import {parseNara, planNara, applyNara, columnWarning} from "./nara.js";
import {sharing, deviceState} from "./sharing.js";
import {gate,privacySettings,storeLocal} from "./access.js";
import {fingerprint} from "./vault.js";
import {plot, readout} from "./chart.js";
import {icon} from "./icons.js";
import {appUpdates} from "./updates.js";

const $ = selector => document.querySelector(selector);
const root = $("#root"), modal = $("#modal"), message = $("#message");
const tabs = {activity:"Activity",history:"History",growth:"Growth",settings:"Settings"};
const sexes = {girls:"Girl", boys:"Boy"};
let tables, family, snapshot, child, series, selected, toastTimer, pendingBackup;
let page = "activity", key = "weight", mode = "curves";
let offline = !!navigator.serviceWorker?.controller;
const historyFor = metric => child.entries.map(e => read(tables,child,e,metric)).filter(Boolean);
const measurementName = (k, date = today()) => k === "length" && days(child.birth,date) >= 731 ? "Height" : titles[k];
const amount = (v, k) => display(v, k, family.units) + " " + unit(k, family.units);
const primary = () => `<button class="primary" data-action="add">
  ${icon("plus",19)}Add measurement</button>`;
const nav = () => Object.entries(tabs).map(([id, label]) =>
  `<button data-action="tab" data-page="${id}" ${page === id ? 'aria-current="page"' : ""}>${icon(id)}${label}</button>`).join("");
const emptyState = msg => `<div class="empty"><h3>${msg}</h3>
  ${primary()}</div>`;

let sync, vault, code, pending=[], saving=false, checkingRequests=false;
const linkFor = id => links.find(l=>l.id === id);
const without = id => links.filter(l=>l.id !== id);
let links = [], busy = false, checking = false;
let syncStatus = "";
let inviteURL = "";
let incoming = location.hash.startsWith("#join=") ? location.href : "";
if (incoming) history.replaceState(null,"",location.pathname);

function canReload() {
  if (document.hidden || modal.open || busy || saving || incoming || inviteURL || restoring || $(".access")) return false;
  // The first profile form is on the page itself, outside the dialog.
  const form = $(".welcome form");
  return !form || (!form.contains(document.activeElement) && [...form.elements].every(el =>
    el.type === "radio" ? el.checked === el.defaultChecked : !el.value));
}

let restoring = false;
const updates = "serviceWorker" in navigator && window.isSecureContext
  ? appUpdates(navigator.serviceWorker,canReload,()=>location.reload()) : null;

async function checkUpdates(manual = false) {
  if (!updates || document.hidden) return;
  if (manual) toast("Checking for updates…");
  try {
    await updates.check();
    if (!offline && page === "settings" && !modal.open) {
      const status = $("#offline-status");
      if (status) status.textContent = "Ready to use offline.";
    }
    offline = true;
    if (manual) toast("Cubby is up to date");
  } catch {
    if (manual) toast("Couldn’t check for updates. Try again when online.");
  }
}

let lastActive=Date.now(), hiddenAt=0;
function protectedNow() { return vault?.mode==="passkey"; }
function lockDue() {
  return protectedNow() && (Date.now()-lastActive>=300000 || (hiddenAt && Date.now()-hiddenAt>=60000));
}
function lockApp() {
  if (busy || saving) return;
  page="activity"; key="weight"; selected=null; mode="curves";
  vault=sync=family=child=series=pendingBackup=code=null;
  links=[]; pending=[]; inviteURL=""; incoming=""; message.textContent="";
  previousScroll=0;calendarMonth=null;syncStatus="";
  closeModal();
  document.body.classList.remove("shield");
  gate({root,raw:localStorage.getItem(storageKey),ready:openVault});
}
for (const event of ["keydown","pointerdown","input","scroll"]) {
  window.addEventListener(event,()=>{
    if (lockDue()) lockApp();
    else if (!document.hidden) lastActive=Date.now();
  },{passive:true});
}
setInterval(()=>{if (lockDue()) lockApp();},5000);
document.addEventListener("visibilitychange",()=>{
  if (!protectedNow()) return;
  if (document.hidden) {
    hiddenAt=Date.now();
    document.body.classList.add("shield");
  } else {
    if (lockDue()) lockApp();
    hiddenAt=0;
    document.body.classList.remove("shield");
  }
});
window.addEventListener("pagehide",()=>{if (protectedNow()) lockApp();});

async function openVault(active,stored,raw) {
  const fingerprintCode=await fingerprint(active.publicKey);
  if (localStorage.getItem(storageKey)!==raw) throw Error("The journal changed. Reload Cubby.");
  lastActive=Date.now(); hiddenAt=0;
  code=fingerprintCode;
  vault=active;
  sync=sharing(fetch,vault);
  family=stored.family;
  links=stored.links;
  pending=stored.pending || [];
  snapshot=raw;
  closeModal();
  render();
  openIncoming();
  checkRequests();
}

async function network(work) {
  if (busy || saving) return;
  if (snapshot !== localStorage.getItem(storageKey)) throw Error("Records changed in another tab. Reload to continue.");
  busy = true;
  const sheet = modal.querySelector(".sheet");
  if (sheet) sheet.inert = true;
  try { await work(); }
  finally {
    if (sheet) sheet.inert = false;
    busy = false;
  }
}

function setStatus(text) {
  syncStatus = text;
  const el = $("#sync-status");
  if (el) el.textContent = text;
}

async function refresh(manual = false) {
  const link = linkFor(child?.id);
  if (!link || (!manual && document.hidden) || modal.open || busy || saving || checking) return;
  const baseline = snapshot;
  checking = true;
  try {
    const update = await sync.read(link);
    if (snapshot !== baseline || modal.open || busy || saving || link.id !== child?.id) return;
    if (update) {
      const next = structuredClone(family);
      next.children[next.children.findIndex(c=>c.id===link.id)] = update.profile;
      await commit(next,"Journal updated",[...without(link.id),update.link]);
    } else if (manual) toast("Up to date");
    setStatus("Shared");
  } catch (e) {
    if (snapshot !== baseline || child?.id !== link.id) return;
    setStatus(e.status === 403 ? "Access ended" : "Offline copy");
    if (manual) toast(e.message);
  } finally { checking = false; }
}

function saveChange(next, id, message) {
  const link = linkFor(id);
  if (!link) return commit(next,message);
  const checked = validate(next);
  const before = family.children.find(c=>c.id===id);
  const i = checked.children.findIndex(c=>c.id===id);
  return network(async () => {
    const updated = await sync.write(link,before,checked.children[i]);
    checked.children[i] = updated.profile;
    setStatus("Shared");
    await commit(checked,message,[...without(id),updated.link]);
  });
}

function joinForm(value = "") {
  openModal("Join a journal",`<form id="join-form">
    <label>Invitation link<textarea name="invitation" autocomplete="off" autocapitalize="off" spellcheck="false" required placeholder="Paste the private link">${esc(value)}</textarea></label>
    <p class="hint">Paste the link in the app you’ll use. For new invitations, the owner will check your device code before you can view and edit records.</p>
    <button type="submit" class="primary">Request access</button></form>`);
}

function joinJournal(form) {
  const input = form.elements.invitation.value;
  return network(async () => {
    const joined = await sync.join(input,location.href,[...links,...pending]);
    page = "activity";
    if (!joined.profile) {
      await commit(family,"Request sent",links,[...pending,joined.link]);
      window.scrollTo(0,0);
      return;
    }
    await commit({...family,children:[...family.children,joined.profile],selected:joined.profile.id},
      "Journal joined",[...links,joined.link]);
    window.scrollTo(0,0);
  });
}

function waitingNotice() {
  if (!pending.length) return "";
  return `<section class="waiting panel"><h2>Waiting for approval</h2>
    <p>Compare this device code with the owner by phone or in person. They can approve it in Sharing.</p>
    <strong>${code}</strong>
    <button class="link" data-action="requests">Check access</button>
    ${pending.map((p,i)=>`<button class="link" data-action="cancel-request" data-id="${p.id}">Cancel request${pending.length>1 ? " "+(i+1) : ""}</button>`).join("")}</section>`;
}

async function checkRequests(manual=false) {
  if (!pending.length || busy || saving || checkingRequests || modal.open || document.hidden) return;
  checkingRequests=true;
  const before=snapshot;
  try {
    for (const request of pending) {
      let approved, ended=false;
      try { approved=await sync.read(request); }
      catch (e) { if (e.status!==403) throw e; ended=true; }
      if (!vault || before!==snapshot || modal.open || busy || saving || document.hidden) return;
      const rest=pending.filter(p=>p!==request);
      if (ended) return await commit(family,"Invitation expired or canceled",links,rest);
      if (approved) {
        page="activity";
        return await commit({...family,children:[...family.children,approved.profile],selected:approved.profile.id},
          "Journal joined",[...links,approved.link],rest);
      }
    }
    if (manual) toast("Waiting for the owner to approve this device");
  } catch (e) { if (manual) handleError(e); }
  finally { checkingRequests=false; }
}

async function cancelRequest(id) {
  const request=pending.find(p=>p.id===id);
  if (!request || !confirm("Cancel this request to join?")) return;
  await network(async()=>{
    try { await sync.disconnect(request); } catch(e) { if(e.status!==403) throw e; }
    await commit(family,"Request canceled",links,pending.filter(p=>p!==request));
  });
}

function sharePanel() {
  const link = linkFor(child.id);
  const title = link ? "Shared journal" : "Share journal";
  openModal(title, `<p class="hint">${esc(child.name)} · ${link ? (link.owner ? "You manage access" : "You can view and edit") :
    "This profile, check-ins and activities sync with editors. Records are encrypted before upload."}</p>
    ${link && link.version!==2 ? '<p class="hint">Legacy sharing is active. To use device approvals, the owner must stop sharing and send new invitations. Each device keeps its saved records.</p>' : ""}
    ${link?.owner ? '<div id="members">Loading access…</div><button class="link" data-action="share">Check requests</button>' : ""}
    ${!link || (link.owner && link.version===2) ? `<form id="invite-form">
      <label>Editor name<input type="text" name="label" placeholder="Name or device" required maxlength="36" autocomplete="off"></label>
      <p class="hint">One device per link. After you approve its code, that editor can view, edit and delete this baby’s records and notes.</p>
      <button type="submit" class="primary">Create invitation</button></form>` : ""}
    ${link ? `<button class="danger" data-action="disconnect">${link.owner ? "Stop sharing" : "Leave journal"}</button>` : ""}`);
  if (link?.owner) {
    const el = $("#members");
    sync.list(link).then(async members => {
      if (!el.isConnected) return;
      el.innerHTML="";
      if (!members.length) el.innerHTML="<small>No other devices yet.</small>";
      for (const m of members) {
        const waiting=m.expires && m.publicKey;
        const check=waiting && await fingerprint(m.publicKey);
        const row=document.createElement("div");
        row.className="member";
        row.innerHTML=`<div class="profile-row"><span class="stack">
          <b>${esc(m.label)}</b><small>${waiting ? "Check device code" : m.expires ? "Invitation sent" : "Editor"}</small></span>
          <button class="link" data-action="remove" data-id="${esc(m.id)}">${m.expires ? "Cancel" : "Remove"}</button></div>`;
        if (waiting) {
          row.insertAdjacentHTML("beforeend",`<strong>${check}</strong>
            <p class="hint">Compare this code with the other person by phone or in person.</p>
            <button type="button" class="primary">Approve matching code</button>`);
          row.querySelector(".primary").onclick=async()=>{
            if (!confirm("Did you verify "+check+" with the person you invited? This device will have full editing access.")) return;
            try { await network(async()=>{await sync.approve(link,m);sharePanel();toast("Editor approved");}); }
            catch(e) { handleError(e); }
          };
        }
        el.append(row);
      }
    }).catch(e=>el.textContent = e.message);
  }
}

function inviteEditor(form) {
  const label = form.elements.label.value.trim();
  if (!label) throw Error("Enter a label to identify this editor.");
  return network(async () => {
    let link = linkFor(child.id);
    if (!link) {
      link = await sync.start(child);
      // Persist the owner permission before issuing a link.
      await commit(family,null,[...links,link]);
      openModal("Creating invitation","<p>Preparing your private link…</p>");
    }
    inviteURL = await sync.invite(link,label,location.href);
    openModal("Invite ready",`<p>${["localhost","127.0.0.1"].includes(location.hostname)
      ? "Mac preview only. Publish Cubby before inviting another phone."
      : "Send this link privately to "+esc(label)+". Within 24 hours, open Manage access and approve their matching device code."}</p>
      <textarea readonly aria-label="Private invitation link" id="invite-url">${esc(inviteURL)}</textarea>
      ${navigator.share ? '<button class="primary" data-action="send">Share invitation</button>' : ""}
      <button class="soft" data-action="copy">Copy link</button>
      <button class="link" data-action="share">Manage access</button>`);
  });
}

function disconnect() {
  const link = linkFor(child.id);
  const warning = link.owner ? "Stop sharing for everyone and remove the server copy? Devices keep their last saved records." :
    "Leave this shared journal? Your last saved copy will stay on this device.";
  if (!confirm(warning)) return;
  return network(async () => {
    try { await sync.disconnect(link); }
    catch (e) { if (e.status !== 403) throw e; }
    await commit(family,"This copy is now local",without(child.id));
  });
}

function removeMember(id) {
  if (!confirm("Remove access? An editor can keep records already downloaded.")) return;
  return network(async () => {
    const updated=await sync.remove(linkFor(child.id),id,child);
    if (updated?.key) await commit(family,"Editor removed",[...without(child.id),updated]);
    sharePanel();
  });
}

async function shareAction(action) {
  if (action === "send") {
    try { await navigator.share({title:"Cubby invitation",url:inviteURL}); }
    catch (e) { if (e.name !== "AbortError") throw Error("Copy the invitation link to share it."); }
    return;
  }
  try {
    await navigator.clipboard.writeText(inviteURL);
    $('[data-action="copy"]').textContent = "Copied";
  } catch {
    $("#invite-url").select();
    throw Error("Select Copy to copy the link.");
  }
}

function openIncoming() {
  if (!incoming || !tables || !family || modal.open) return;
  joinForm(incoming);
  incoming = "";
}
window.addEventListener("hashchange",()=>{
  if (location.hash.startsWith("#join=")) {
    incoming = location.href;
    history.replaceState(null,"",location.pathname);
    openIncoming();
  }
});
modal.addEventListener("cancel",e=>{ if (busy) e.preventDefault(); });
modal.addEventListener("close",()=>{
  if (!modal.open) {
    inviteURL = "";
    modal.replaceChildren();
    openIncoming();
    updates?.apply();
    refresh();
  }
});
function resume() {
  if (document.hidden || !vault) return;
  if (lockDue()) return lockApp();
  checkUpdates();
  refresh();
  checkRequests();
}
window.addEventListener("online",resume);
document.addEventListener("visibilitychange",resume);
window.addEventListener("pageshow",e=>{ if (e.persisted) resume(); });
setInterval(()=>refresh(),20000);
setInterval(()=>checkRequests(),10000);


function toast(value) {
  clearTimeout(toastTimer);
  message.textContent = value;
  toastTimer = setTimeout(() => message.textContent = "", 3200);
}

async function commit(next, feedback, permissions = links, requests = pending) {
  if (saving || !vault) throw Error("Reopen the journal and try again.");
  const checked = validate(next);
  saving=true;
  try {
    snapshot=await storeLocal(vault,{...checked,links:permissions,pending:requests},snapshot);
  } finally { saving=false; }
  family = checked;
  links = permissions;
  pending=requests;
  selected = null;
  closeModal();
  render();
  if (feedback) toast(feedback);
}

function render() {
  const previousProfile = child?.id;
  child = family.children.find(c => c.id === family.selected);
  if (!child) {
    page = "activity";
    mode = "curves";
    selected = null;
    series = null;
    root.innerHTML = welcome();
    return;
  }
  series = Object.fromEntries(metrics.map(k => [k, historyFor(k)]));
  if (previousProfile !== child.id) {
    if (page === "chart") page = "growth";
    syncStatus = "";
    historyFilter = "all"; historyLimit = 50;
    key = metrics.find(k => series[k].length) || "weight";
    selected = null;
  }
  const shared = !!linkFor(child.id);
  const birthAge = age(child.birth,today());
  const header = `<header><div class="bar wrap">
    <button class="profile" data-action="profiles" aria-label="Profiles, ${esc(child.name)}">
      <img width="37" height="37" src="./assets/mark.svg" alt="Cubby">
      <span><b>${esc(child.name)} ${icon("down",17)}</b><small>${birthAge === "At birth" ? "Newborn" : birthAge}</small></span>
    </button>
    <nav aria-label="Main">${nav()}</nav>
    <button class="share-link" data-action="share">${icon("people",20)} ${shared ? "Sharing" : "Share"}</button>
  </div></header>`;
  const content = page==="chart" ? "" : page==="activity" ? dashboard() : page==="growth" ? growthList() :
    page==="history" ? historyView() : page==="settings" ? settings() : guide();
  root.innerHTML = page==="chart" ? chartView() : header+`<main class="wrap">
    ${waitingNotice()}${content}
    ${shared ? `<footer><span id="sync-status">${syncStatus || "Shared"}</span>
      <button class="link" data-action="sync">Refresh</button></footer>` : ""}
    </main>`;
  if (page==="chart") draw();
  if (previousProfile !== child.id) queueMicrotask(()=>refresh());
}

const growthNames = {weight:"Weight",length:"Height",head:"Head size"};
const groupAction = group => group==="growth" ? 'data-action="add"' : `data-action="new-activity" data-group="${group}"`;
const addCircle = group=> `<button class="add-circle" ${groupAction(group)} aria-label="${addLabels[group] || "Add measurement"}">${icon("plus",22)}</button>`;
const viewAll = group => `<button class="show-all" data-action="filter" data-group="${group}">Show all ${icon("right",15)}</button>`;
function growthCard() {
  return `<section class="tracker growth">
    <h2>Growth ${addCircle("growth")}</h2>
    ${metrics.map(k=>{
      const p=series[k].at(-1);
      return `<button class="tracker-row" data-action="metric" data-key="${k}">
        <span class="symbol">${icon(k,26)}</span>
        <span class="stack"><b>${growthNames[k]}</b><small>${p ? prettyDate(p.date) : "No measurements"}</small></span>
        ${p ? `<span class="tracker-value">${amount(p.raw,k)}<small>${p.label} percentile</small></span>` : ""}
        ${icon("right",17)}</button>`;
    }).join("")}
    ${child.entries.length ? viewAll("growth") : ""}
  </section>`;
}

function growthList() {
  return `<div class="growth-list">${growthCard()}
    <button class="guide-link" data-action="tab" data-page="guide">${icon("info",18)} Understanding WHO percentiles ${icon("right",16)}</button>
    ${child.entries.length ? `<h2>Latest check-in</h2><button class="panel history-row" data-action="visit" data-date="${child.entries.at(-1).date}">
      <span class="panel-head"><b>${prettyDate(child.entries.at(-1).date)}</b>${icon("right",17)}</span>
      ${details(child.entries.at(-1))}</button>` : ""}
  </div>`;
}

function activityRow(e,index) {
  return `<button class="event-row" data-action="activity" data-index="${index}">
    <span class="event-detail"><small>${eventDate(e.start)}</small><b>${logTitle(e.kind)}</b>
      <span>${esc(activitySummary(e))}</span>${e.note ? `<small>${esc(e.note)}</small>` : ""}</span>${icon("right",17)}</button>`;
}

function activityCard(group,records) {
  const event=records[0]?.event;
  const label=groupLabels[group];
  const title=event ? (group==="feeding" ? logTitle(event.kind) : {diaper:"Last diaper",sleep:"Last sleep",pump:"Last pump",vaccine:"Last vaccine",medical:"Medical"}[group]) : addLabels[group];
  const value=event && eventValue(event);
  const time=event ? when(event.start) : "No records yet";
  return `<section class="tracker ${group}">
    <h2>${label} ${addCircle(group)}</h2>
    <button class="tracker-row" ${event ? `data-action="filter" data-group="${group}"` : groupAction(group)}>
      <span class="symbol">${icon(group,26)}</span>
      <span class="stack"><b>${title}</b><small>${time}</small></span>
      ${value ? `<span class="tracker-value">${esc(value)}</span>` : ""}${icon("right",17)}
    </button>
    ${event ? `<details class="more-activity"><summary><span>Show more</span><span>Show less</span> ${icon("down",16)}</summary>
      ${records.slice(0,3).map(({event,index})=>activityRow(event,index)).join("")}
      ${viewAll(group)}</details>` : ""}
    </section>`;
}

function dashboard() {
  const logs={feeding:[],sleep:[],diaper:[],pump:[],vaccine:[],medical:[]};
  (child.events || []).forEach((event,index)=>logs[kinds[event.kind].group].push({event,index}));
  const card=group=>activityCard(group,logs[group]);
  return `<div class="activity-grid"><div>${card("feeding")}${card("sleep")}${card("diaper")}${card("pump")}</div>
    <div>${growthCard()}${card("vaccine")}${card("medical")}</div></div>`;
}

let chartTab = "graph", chartOrigin = "growth", previousScroll = 0, calendarMonth;
function calendarView(points) {
  const month=calendarMonth || points.at(-1)?.date.slice(0,7) || today().slice(0,7);
  const first=month+"-01", start=new Date(first+"T00:00:00Z");
  const monthTitle=start.toLocaleDateString("en-US",{year:"numeric",month:"long",timeZone:"UTC"});
  const next=addDays(first,32).slice(0,7), prev=addDays(first,-1).slice(0,7);
  const dates=new Map(points.map(p=>[p.date,p]));
  const buttons=Array.from({length:days(first,next+"-01")},(_,i)=>{
    const d=addDays(first,i), p=dates.get(d);
    return p ? `<button data-action="visit" data-date="${d}" aria-label="${prettyDate(d)}, ${p.label} percentile">${i+1}</button>` : `<span>${i+1}</span>`;
  });
  return `<div class="month">
    <div class="panel-head"><button data-action="month" data-date="${prev}" ${prev < child.birth.slice(0,7) ? "disabled" : ""} aria-label="Previous month">${icon("back")}</button>
    <h2>${monthTitle}</h2><button data-action="month" data-date="${next}" ${next>today().slice(0,7) ? "disabled" : ""} aria-label="Next month">${icon("right")}</button></div>
    <div class="month-days">${["S","M","T","W","T","F","S"].map(d=>`<b>${d}</b>`).join("")}
    ${"<span></span>".repeat(start.getUTCDay())}${buttons.join("")}</div>
    ${points.filter(p=>p.date.startsWith(month)).map(row).join("") || '<p class="hint">No measurements this month.</p>'}</div>`;
}
function chartView() {
  const points=series[key];
  const tabs = (items,action,active) => `<div class="chart-tabs">${Object.entries(items).map(([id,label])=>
    `<button data-action="${action}" data-key="${id}" aria-pressed="${id===active}">${label}</button>`).join("")}</div>`;
  const plotView = `<div class="chart-tools"><span>${mode==="curves" ? "WHO · "+(child.sex==="girls" ? "Girls" : "Boys")+" · "+unit(key,family.units) : "Percentile by age"}</span>
    <button class="link" data-action="mode" data-mode="${mode==="curves" ? "percentile" : "curves"}">${mode==="curves" ? "Percentile trend" : "WHO curves"} ${icon("growth",15)}</button></div>
    <div id="graphic"></div><div id="reading" aria-live="polite"></div>`;
  return `<main class="growth-chart">
    <div class="chart-heading">
      <button data-action="chart-back" aria-label="Back">${icon("back",24)}</button>
      <h1>${esc(child.name)}’s Growth</h1>
      <button data-action="add" aria-label="Add measurement">${icon("plus",23)}</button>
    </div>
    ${tabs(growthNames,"metric",key)}
    ${tabs({calendar:"Calendar",graph:"Graph",entries:"Entries"},"chart-tab",chartTab)}
    ${!points.length ? emptyState("No "+growthNames[key].toLowerCase()+" recorded") :
      chartTab==="calendar" ? calendarView(points) :
      chartTab==="entries" ? `<div class="all-visits">${points.slice().reverse().map(row).join("")}</div>` : plotView}
  </main>`;
}

function row(p) {
  return `<button class="visit-row" data-action="visit" data-date="${p.date}">
    <span class="stack"><b>${prettyDate(p.date)}</b><small>${age(child.birth,p.date)}</small></span>
    <strong>${amount(p.raw,key)}</strong><span class="badge">${p.label}</span>${icon("right",16)}</button>`;
}

function draw() {
  const target = $("#graphic");
  if (!target) return;
  const points = series[key];
  const p = points.find(p => p.date === selected) ?? points.at(-1);
  const width = Math.max(235, Math.floor(target.getBoundingClientRect().width));
  // The installed iPhone app draws behind the status bar and home indicator.
  const style = getComputedStyle($(".growth-chart"));
  const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const height = Math.max(350,Math.min(715,Math.floor(window.innerHeight-padding-269)));
  target.innerHTML = plot(width,points,tables[child.sex][key],key,family.units,mode,p.date,height);
  $("#reading").innerHTML = readout(p,child.birth,key,family.units)
    + (points.length===1 ? '<small class="single-point">Add another measurement to see a line connecting the two points.</small>' : "");
}

let historyFilter = "all", historyLimit = 50;

function historyView() {
  const events = child.events || [];
  const counts = {growth:child.entries.length};
  const rows = child.entries.map(visit=>({group:"growth",date:visit.date,visit}));
  events.forEach((event,index) => {
    const group = kinds[event.kind].group;
    counts[group] = (counts[group] || 0) + 1;
    rows.push({group,date:event.start,index});
  });
  if (!counts[historyFilter]) historyFilter = "all";
  const filtered = historyFilter === "all" ? rows : rows.filter(r=>r.group === historyFilter);
  filtered.sort((a,b)=>b.date.localeCompare(a.date));
  const controls = events.length ? `<select id="history-filter" aria-label="Filter history">
    ${Object.entries({all:"All records",...groupLabels}).filter(([k])=>k === "all" || counts[k]).map(([k,title])=>
      `<option value="${k}" ${historyFilter === k ? "selected" : ""}>${title} (${k === "all" ? rows.length : counts[k]})</option>`).join("")}</select>`
    : `<p class="sub">${esc(child.name)} · ${child.entries.length} check-ins</p>`;
  const items = filtered.slice(0,historyLimit).map(({visit,index}) => {
    if (visit) return `<button class="panel history-row" data-action="visit" data-date="${visit.date}">
      <span class="panel-head"><b>${prettyDate(visit.date)} <small>· ${age(child.birth,visit.date)}</small></b>${icon("right")}</span>
      ${details(visit)}</button>`;
    return activityRow(events[index],index);
  }).join("");
  const add = historyFilter==="all" || historyFilter==="growth" ? primary() :
    `<button class="primary" ${groupAction(historyFilter)}>${icon("plus",18)}Add</button>`;
  return `<section class="narrow"><div class="page-head"><h1>History</h1>${add}</div>
    ${controls}${items || emptyState("No measurements yet")}
    ${filtered.length > historyLimit ? '<button class="soft more" data-action="more">Show more</button>' : ""}</section>`;
}

function activityEditor(index,kind) {
  const original = index == null ? null : child.events[index];
  const event=original || {kind};
  const imperial=family.units==="imperial";
  openModal(original ? logTitle(original.kind) : addLabels[kinds[kind].group],activityForm(event,imperial));
  const form=$("#activity-form");
  function showDuration() {
    const output=$("#elapsed");
    if (!output) return;
    const {start,end}=form.elements;
    const seconds=elapsed(start.value,end.value);
    $(".manual-duration").hidden=!!end.value;
    output.textContent=!end.value ? "" : seconds ? "Duration · "+duration(seconds) : "Check the end time.";
  }
  form.addEventListener("change",e=>{
    if (e.target.name==="kind") $("#event-fields").innerHTML=activityInputs({kind:e.target.value},imperial);
    showDuration();
  });
  showDuration();
  async function save(remove) {
    if (busy) return;
    try {
      const next=structuredClone(family);
      const records=next.children.find(c=>c.id===child.id).events ??= [];
      if (remove) records.splice(index,1);
      else {
        const saved=makeEvent(event,Object.fromEntries(new FormData(form)));
        if (original) records[index]=saved;
        else {
          saved.sourceId="local-"+newId();
          records.push(saved);
        }
      }
      await saveChange(next,child.id,remove ? "Activity deleted" : "Activity saved");
    } catch (e) { handleError(e); }
  }
  form.onsubmit=e=>{e.preventDefault();save(false);};
  if (original) $("#remove-activity").onclick=()=>{if (confirm("Delete this activity?")) save(true);};
}

function details(e) {
  return `<span class="details">${metrics.filter(k => e[k] != null).map(k => {
    const p = read(tables,child,e,k);
    return `<span class="detail ${k}">${icon(k,20)}<span>${k === "length" ? (e.position === "lying" ? "Length" : "Height") : titles[k]}</span>
      <b>${amount(e[k],k)}</b><span class="badge">${p.label}</span></span>`;
  }).join("")}</span>${e.note ? `<span class="note">${esc(e.note)}</span>` : ""}`;
}

function guide() {
  return `<section class="narrow prose"><h1>Growth guide</h1><div class="panel">
    <h2>What’s a percentile?</h2>
    <p>At the 60th percentile for weight, about 60 of 100 children of the same age and sex in the WHO reference weigh less. The 50th is the middle of that group. Children grow along many different curves.</p>
    <h2>Reading the chart</h2>
    <p>Open Growth and pick a measurement. The dark line joins your baby’s measurements. Tap a point to see its date, age and percentile. Nine gold curves show WHO percentiles from 2% to 98%. The thicker middle curve is the median. Choose Percentile trend to see how the ranks change over time.</p>
    <h2>Length and height</h2>
    <p>Measure lying down through day 730 and standing from day 731. If measured the other way, Cubby adds 0.7 cm to standing height or subtracts 0.7 cm from lying length before plotting. History keeps your original value.</p>
    <h2>Head circumference</h2>
    <p>Use a non-stretch tape around the widest part of the head, just above the eyebrows and ears and across the fullest part at the back.</p>
    <h2>About the data</h2>
    <p>Cubby calculates percentiles using WHO’s daily LMS tables for birth through day 1,856. It uses chronological age without correcting for prematurity. It cannot diagnose health conditions. Ask a pediatrician about your child’s growth and suitable charts for premature babies.</p>
    <a href="https://www.who.int/tools/child-growth-standards/standards" target="_blank" rel="noopener noreferrer">WHO Child Growth Standards ↗</a>
    </div></section>`;
}

function unitsPicker() {
  return choices("units","Units",[["metric","kg & cm"],["imperial","lb & in"]],family.units);
}

function settings() {
  const installed = navigator.standalone || window.matchMedia("(display-mode: standalone)").matches;
  return `<section class="narrow prose"><h1>Settings</h1>
    ${privacySettings(vault.mode)}
    <div class="panel"><div class="panel-head"><h2>Baby profiles</h2><button data-action="new-profile" class="link">${icon("plus",16)} Add baby</button></div>
    ${family.children.map(profileRow).join("")}
    <div class="pref">${unitsPicker()}</div>
    <button class="soft nara-start" data-action="nara">${icon("import",18)} Import from Nara</button></div>
    <div class="panel"><h2>Sharing</h2>
      <p>${esc(child.name)} · ${linkFor(child.id) ? "Shared" : "Only on this device"}</p>
      <div class="actions"><button class="soft" data-action="share">${linkFor(child.id) ? "Manage access" : "Invite editor"}</button>
      <button class="soft" data-action="join">Join a journal</button></div></div>
    <div class="panel"><h2>${installed ? "Installed on this device" : "Install Cubby"}</h2>
      <p id="offline-status">${offline ? "Ready to use offline." : window.isSecureContext ? "Open online to finish preparing offline access." : "This preview needs an HTTPS address for offline access."}</p>
      ${installed ? "" : "<p>On iPhone, open the HTTPS link in Safari, tap Share, then Add to Home Screen. Enable Open as Web App if offered. Open Cubby from the new icon before adding records.</p>"}
      ${updates ? '<button class="link" data-action="check-updates">Check for updates</button>' : ""}
    </div>
    <button class="guide-link" data-action="tab" data-page="guide">${icon("info",18)} Growth guide ${icon("right",16)}</button>
    <div class="panel"><h2>Privacy & backups</h2>
      <p>Shared profiles sync online. Offline, you can view the last saved copy. Clearing site data removes local records and your access.</p>
      <p>Backups contain plain text records without sharing permissions. Keep them private.</p>
      <div class="actions"><button class="soft" data-action="export">${icon("export",18)} Export backup</button>
      <button class="soft" data-action="import">${icon("import",18)} Restore backup</button></div>
      <input type="file" accept=".json,application/json" hidden id="backup">
    </div></section>`;
}

function profileRow(c) {
  return `<div class="profile-row"><button data-action="choose" data-id="${c.id}">
    <span class="stack"><b>${esc(c.name)}</b><small>${prettyDate(c.birth)}</small></span>
    ${c.id===family.selected ? icon("check",19) : ""}</button>
    <button class="link" data-action="edit-profile" data-id="${c.id}">Edit</button></div>`;
}

function openModal(title, content) {
  modal.innerHTML = `<div class="sheet"><div class="panel-head"><h2 id="modal-title">${title}</h2>
    <button aria-label="Close" data-action="close" class="close">${icon("close")}</button></div>
    ${content}<p class="error" role="alert" id="error"></p></div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}

function closeModal() {
  modal.close();
  modal.innerHTML = "";
}

function choices(name,label,items,active) {
  return `<fieldset><legend>${label}</legend><div class="choices">${items.map(([v,title]) =>
    `<label><input type="radio" name="${name}" value="${v}" ${active === v ? "checked" : ""} required><span>${title}</span></label>`).join("")}</div></fieldset>`;
}

function welcome() {
  if (pending.length) return `<main class="welcome">
    <div class="intro"><div class="brand"><img width="30" height="30" alt="" src="./assets/mark.svg">Cubby</div></div>
    ${waitingNotice()}</main>`;
  return `<main class="welcome">
    <div class="intro">
      <div class="brand"><img width="30" height="30" alt="" src="./assets/mark.svg">Cubby</div>
    </div>
    <section class="setup">
      <h1>Add your baby</h1>
      ${profileForm()}
      <p id="setup-error" class="error" role="alert"></p>
      <div class="start-links"><button class="link" data-action="join">Join a journal</button>
      <button class="link" data-action="import">Restore backup</button></div>
      <input type="file" accept=".json,application/json" hidden id="backup">
    </section>
  </main>`;
}

function profileEditor(id) {
  const c = family.children.find(c => c.id === id);
  openModal(c ? "Edit profile" : "Add your baby", profileForm(c));
}

function profileFields(c) {
  return `<label>Name or nickname<input name="name" type="text" maxlength="48" required autocomplete="off" value="${esc(c?.name ?? "")}" placeholder="Baby’s name"></label>
    <label>Birthday<input name="birth" required type="date" value="${c?.birth ?? ""}" min="1900-01-01" max="${today()}"></label>
    ${choices("sex","WHO growth chart",Object.entries(sexes),c?.sex)}`;
}

function profileForm(c) {
  return `<form id="profile-form" data-id="${c?.id ?? ""}">
    ${profileFields(c)}
    ${!family.children.length ? unitsPicker() : ""}
    <p class="hint">${!window.isSecureContext ? "Preview only. Use HTTPS for personal data." :
      linkFor(c?.id) ? "Changes sync with all editors." : "Private until you share it."}</p>
    <button class="primary" type="submit">${c ? "Save changes" : "Create profile"}</button>
    ${!c ? `<button type="button" class="soft" data-action="nara-new">${icon("import",18)} Import from Nara</button>` : ""}
    ${c && !linkFor(c.id) ? `<button type="button" data-id="${c.id}" data-action="delete-profile" class="danger">Delete profile</button>` : ""}
  </form>`;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),n => n.toString(16).padStart(2,"0")).join("");

async function saveProfile(form) {
  const fields = Object.fromEntries(new FormData(form));
  const next = structuredClone(family);
  const old = next.children.find(c => c.id === form.dataset.id);
  const id = old?.id || newId();
  const c = {id, birth:fields.birth, name:fields.name, sex:fields.sex, entries:old?.entries ?? []};
  if (old) Object.assign(old,c);
  else next.children.push(c);
  next.units = fields.units ?? next.units;
  next.selected = id;
  validate(next);
  page = "activity"; key = c.entries.length ? metrics.find(k => c.entries.some(e => e[k])) : "weight";
  if (old) return saveChange(next,id,"Profile updated");
  await commit(next);
  window.scrollTo(0,0);
}

function entryEditor(originalDate) {
  const original = child.entries.find(e => e.date === originalDate);
  const end = [today(),addDays(child.birth,lastDay)].sort()[0];
  const date = original?.date || end;
  const pos = original?.position || positionAt(days(child.birth,date));
  openModal(original ? "Edit check-in" : "Add measurement", `<form id="entry-form" data-date="${original?.date || ""}">
    <label>Measurement date<input type="date" name="date" min="${child.birth}" max="${end}" value="${date}" required></label>
    <p id="date-status" class="hint"></p>
    ${end < today() ? `<small>WHO reference data ends on ${prettyDate(end)}. You can add earlier visits.</small>` : ""}
    <p class="hint">Enter any measurements you have.${family.units === "imperial" ? " Use decimal pounds, e.g. 7.5 for 7 lb 8 oz." : ""}</p>
    ${metrics.map(k => `<div class="measurement ${k}">
      <label class="field"><span class="mark">${icon(k)}</span>
      <span>${k === "length" ? "Length / height" : titles[k]}</span>
      <input type="text" name="${k}" inputmode="decimal" autocomplete="off" maxlength="12" placeholder="—"
      value="${original?.[k] ? display(original[k],k,family.units,true) : ""}"><small>${unit(k,family.units)}</small></label>
      ${k === "length" ? choices("position","Position",[["lying","Lying down"],["standing","Standing"]],pos) : ""}
      <output id="${k}-rank"></output>
    </div>`).join("")}
    <label>Notes (optional)<textarea name="note" maxlength="1000" placeholder="Anything to remember?">${esc(original?.note || "")}</textarea></label>
    <button type="submit" class="primary">${original ? "Save changes" : "Save measurement"}</button>
    ${original ? '<button class="danger" type="button" data-action="delete-entry">Delete check-in</button>' : ""}
  </form>`);
  const form = $("#entry-form");
  form.addEventListener("input", e => {
    if (e.target.name === "date" && !original && !form.querySelector('[name="length"]').value
      && form.elements.date.value) {
      form.elements.position.value = positionAt(days(child.birth,form.elements.date.value));
    }
    inspectEntry(form);
  });
  inspectEntry(form);
}

function inspectEntry(form) {
  const fields = Object.fromEntries(new FormData(form));
  const date = fields.date;
  const duplicate = child.entries.some(e => e.date === date && e.date !== form.dataset.date);
  const valid = date && date <= today() && date >= child.birth && days(child.birth,date) <= lastDay;
  const original = child.entries.find(e => e.date === form.dataset.date);
  const entry = {date, position:fields.position, note:fields.note.trim()};
  const status = $("#date-status");
  status.textContent = valid ? age(child.birth,date) : "Choose a date between birth and day 1,856, up to today.";
  if (duplicate) {
    status.innerHTML = `A check-in already exists on this day. ${!original ?
      `<button type="button" class="link" data-action="edit-entry" data-date="${date}">Edit saved check-in</button>` : "Choose a different date."}`;
  }
  let warning = false, invalid = !valid || duplicate;
  for (const k of metrics) {
    const output = $("#"+k+"-rank");
    output.textContent = "";
    const str = fields[k].trim();
    if (!str) continue;
    const raw = original?.[k];
    const v = raw && display(raw,k,family.units,true) === str ? raw : parseInput(str,k,family.units);
    entry[k] = v;
    const p = valid && read(tables,child,entry,k);
    if (!p) {
      output.textContent = valid ? "Check the value in " + unit(k,family.units) + "." : "";
      invalid = true;
    } else {
      output.textContent = p.label + " percentile" + (p.delta ? " · " + (p.delta > 0 ? "+" : "−") + "0.7 cm for position" : "")
        + (p.warn ? " · Check value and units" : "");
      warning ||= p.warn;
    }
    output.classList.toggle("alert", !p || p.warn);
  }
  form.querySelector('[type="submit"]').disabled = invalid || !metrics.some(k => entry[k]);
  return {entry, warning, invalid};
}

function saveEntry(form) {
  const {entry,warning,invalid} = inspectEntry(form);
  if (invalid) return;
  if (warning && !confirm("A value is unusually far from the WHO reference. Check the units, birthday and date. Save as entered?")) return;
  const next = saveVisit(family,entry,form.dataset.date);
  if (!entry[key]) key = metrics.find(k => entry[k]);
  return saveChange(next,child.id,"Measurement saved");
}

function visit(date) {
  const entry = child.entries.find(e => e.date === date);
  openModal(prettyDate(date), `<p class="hint">${esc(child.name)} · ${age(child.birth,date)}</p>
    ${details(entry)}
    ${entry.length ? `<p class="hint">Measured ${entry.position === "lying" ? "lying down" : "standing"}.${correction(entry.position,days(child.birth,date)) ? " WHO position adjustment applied on the chart." : ""}</p>` : ""}
    <button data-action="edit-entry" data-date="${date}" class="primary">${icon("edit",17)} Edit check-in</button>`);
}

function naraPicker(target) {
  openModal("Import from Nara", `<p>${target ? "Add records to <b>"+esc(target.name)+"</b>." : "Create a new baby profile from a Nara Baby CSV."}</p>
    <p class="hint">Choose your Nara Baby CSV from Files. Review growth, vaccines, medical records, diapers, sleep, feeding and pumping on this device before saving.</p>
    <input id="nara-file" type="file" hidden accept=".csv,text/csv">
    <button class="primary" id="nara-choose">Choose CSV file</button>
    <a class="link sample" download href="./assets/nara-example.csv">Download sample CSV</a>`);
  const input = $("#nara-file"), choose = $("#nara-choose");
  choose.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    choose.disabled = true;
    $("#error").textContent = "";
    try {
      if (file.size > 32*1024*1024) throw Error("Choose a CSV under 32 MB. Try a shorter date range.");
      const text = await file.text();
      if (!modal.open || !input.isConnected) return;
      const sources = parseNara(text);
      if (sources.length === 1) return naraProfile(sources[0],target);
      openModal("Choose a baby",`<p class="hint">Import one Nara profile at a time.</p>
        ${sources.map((s,i) => `<button class="soft" data-source="${i}">${esc(s.name || "Profile "+(i+1))}${s.birth ? " · "+prettyDate(s.birth) : ""}</button>`).join("")}`);
      for (const button of modal.querySelectorAll("[data-source]")) {
        button.onclick = () => {
          try { naraProfile(sources[button.dataset.source],target); }
          catch (e) { handleError(e); }
        };
      }
    } catch (e) {
      if (modal.open && input.isConnected) handleError(e);
    } finally { choose.disabled = false; }
  };
}

function naraProfile(source,target,fields = source,includeNotes = true) {
  if (target) return reviewNara(source,target,false,family.units);
  const units = $(".welcome [name=units]:checked")?.value ?? family.units;
  openModal("Check baby details",`<form id="nara-profile">
    ${profileFields(fields)}
    <p class="hint">Cubby uses the birthday and chart to calculate WHO percentiles.</p>
    <button class="primary" type="submit">Review records</button>
  </form>`);
  $("#nara-profile").onsubmit = e => {
    e.preventDefault();
    try {
      const profile = {...Object.fromEntries(new FormData(e.target)),id:newId(),entries:[]};
      profile.name = profile.name.trim();
      if (!profile.name || profile.name.length > 48) throw Error("Enter a name or nickname up to 48 characters.");
      reviewNara(source,profile,true,units,includeNotes);
    } catch (err) { handleError(err); }
  };
}

function reviewNara(source,profile,create,units,includeNotes = true) {
  const plan = planNara(source,profile,create);
  const {additions,events,skipped} = plan;
  const reasons = {invalid:"invalid date, value or unit", outside:"outside the supported dates",
    existing:"already recorded", duplicate:"duplicate in file", conflict:"conflicting values in file"};
  const skippedText = Object.entries(skipped).filter(([,n]) => n).map(([k,n]) => n+" "+reasons[k]).join(" · ");
  let warning = false;
  const rows = additions.map(entry => `<tr><th scope="row">${prettyDate(entry.date)}</th>${metrics.map(k => {
    if (entry[k] == null) return "<td>—</td>";
    const {warn} = read(tables,profile,entry,k);
    warning ||= warn;
    return `<td${warn ? ' class="alert"' : ""}>${display(entry[k],k,units)}${warn ? " *" : ""}</td>`;
  }).join("")}</tr>`).join("");
  const growthPreview = `<div class="nara-list"><table aria-label="New measurements"><thead><tr><th>Date</th><th>Weight<br>${unit("weight",units)}</th><th>Height<br>${unit("length",units)}</th><th>Head<br>${unit("head",units)}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${warning ? '<small class="alert">* Far from the WHO reference. Check the birthday, values and units.</small>' : ""}
    ${additions.some(e=>e.length) ? "<small>Length before age two, standing height from age two. Edit the position in History.</small>" : ""}`;
  const groups = {growth:additions};
  for (const e of events) (groups[kinds[e.kind].group] ??= []).push(e);
  const categories = Object.entries(groupLabels).map(([id,label]) => {
    const records = groups[id];
    if (!records?.length) return "";
    const preview = id === "growth" ? growthPreview : records.slice(0,3).map(e =>
      `<div class="event-detail"><b>${kinds[e.kind].label} · ${eventDate(e.start)}</b><span>${esc(activitySummary(e))}</span></div>`).join("");
    return `<div class="nara-group">
       <label class="check"><input name="category" type="checkbox" value="${id}" checked>${label} <span>${records.length}</span></label>
       <details ${id === "growth" && (!events.length || warning) ? "open" : ""}>
         <summary>${id !== "growth" && records.length > 3 ? "Latest 3" : "Preview"}</summary>${preview}
       </details></div>`;
  }).join("");
  const from = source.name && source.name !== profile.name ? "From "+esc(source.name)+" · " : "";
  openModal("Review import",`<div class="stack"><b>${from}${create ? "New profile" : "Add to"} · ${esc(profile.name)}</b>
      <small>${prettyDate(profile.birth)} · ${sexes[profile.sex]}${linkFor(profile.id) ? " · Shared with all editors" : ""}</small></div>
    ${categories ? `<div id="nara-groups">${categories}</div>` : "<p>No new records to import.</p>"}
    ${source.layout.skipped ? `<small class="alert">${esc(columnWarning(source.layout))}</small>` : ""}
    ${source.layout.adjusted ? `<small>Adjusted trailing blanks on ${source.layout.adjusted} CSV ${source.layout.adjusted === 1 ? "row" : "rows"}. Check the preview before saving.</small>` : ""}
    ${plan.notes.size || events.some(e=>e.note) ? `<label class="check"><input type="checkbox" id="nara-notes" ${includeNotes ? "checked" : ""}>Include notes</label>` : ""}
    ${skippedText ? `<small>Skipped · ${skippedText}. Existing records stay unchanged.</small>` : ""}
    ${source.other ? `<small>Other Nara activities left out · ${source.other}</small>` : ""}
    ${categories ? '<button class="primary" id="nara-save"></button>' : ""}
    ${create ? '<button class="link" id="nara-back">Edit baby details</button>' : '<button class="soft" data-action="close">Close</button>'}`);
  if (create) $("#nara-back").onclick = () => naraProfile(source,null,profile,$("#nara-notes")?.checked ?? includeNotes);
  if (!categories) return;
  const save = $("#nara-save");
  const selectedGroups = () => [...modal.querySelectorAll("[name=category]:checked")].map(el=>el.value);
  function updateCount() {
    const count = selectedGroups().reduce((sum,k) => sum + groups[k].length,0);
    save.disabled = !count;
    save.textContent = "Import "+count+" record"+(count===1 ? "" : "s");
  }
  $("#nara-groups").onchange = updateCount;
  updateCount();
  save.onclick = async () => {
    const selected = selectedGroups();
    const growth = selected.includes("growth");
    if (busy || !selected.length || (growth && warning && !confirm("Some measurements are unusually far from the WHO reference. Save as shown?"))) return;
    try {
      const imported = applyNara(profile,plan,selected,$("#nara-notes")?.checked);
      const children = create ? [...family.children,imported] : family.children.map(c => c.id === profile.id ? imported : c);
      await saveChange({...family,children,selected:profile.id,units},profile.id,"Records imported");
      if (growth) key = metrics.find(k => additions.some(e => e[k] != null));
      go("activity");
    } catch (e) { handleError(e); }
  };
}

function backup() {
  if (!family.children.length) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(family,null,2)],{type:"application/json"}));
  const button = document.createElement("a");
  button.href = url;
  button.download = "cubby-" + today() + ".json";
  document.body.append(button);
  button.click();
  button.remove();
  setTimeout(() => URL.revokeObjectURL(url),60000);
}

async function restore(file) {
  if (!file) return;
  if (links.length) return toast("Stop sharing or leave shared journals before replacing your profiles.");
  restoring = true;
  try {
    if (file.size > 8*1024*1024) throw Error("Backup is too large.");
    const value = validate(JSON.parse(await file.text()));
    if (!value.children.length) throw Error("This backup is empty.");
    pendingBackup = value;
    const count = value.children.reduce((sum,c)=>sum+c.entries.length+(c.events?.length || 0),0);
    openModal("Restore backup?",`<p>${value.children.length} profiles · ${count} records</p>
      <p>Restoring replaces all profiles and records on this device. Export your current journal first if you want to keep it.</p>
      <button class="primary" data-action="confirm-import">Restore and replace</button>
      <button class="soft" data-action="close">Cancel</button>`);
  } catch { toast("Couldn’t read this backup. No records changed."); }
  finally { restoring = false; }
}

function go(tab,filter = "all") {
  closeModal();
  historyLimit = 50;
  historyFilter = filter;
  page = tab;
  render();
  window.scrollTo(0,0);
}

async function act(button) {
  const {action,id,date} = button.dataset;
  switch (action) {
    case "lock": return lockApp();
    case "requests": return checkRequests(true);
    case "cancel-request": return cancelRequest(id);
    case "tab": return go(button.dataset.page);
    case "filter": return go("history",button.dataset.group);
    case "new-activity": return activityEditor(null,firstKind(button.dataset.group));
    case "chart-back":
      go(chartOrigin);
      window.scrollTo(0,previousScroll);
      return;
    case "chart-tab": chartTab=button.dataset.key; render(); return;
    case "month": calendarMonth=date; render(); return;
    case "close": return closeModal();
    case "profiles":
      return openModal("Baby profiles",`${family.children.map(profileRow).join("")}
        <button class="primary" data-action="new-profile">${icon("plus",18)} Add baby</button>
        <button class="soft" data-action="join">Join a journal</button>`);
    case "choose":
      page = "activity";
      await commit({...family,selected:id});
      window.scrollTo(0,0);
      return;
    case "new-profile": return profileEditor();
    case "edit-profile": return profileEditor(id);
    case "join": return joinForm();
    case "share": return sharePanel();
    case "disconnect": return disconnect();
    case "remove": return removeMember(id);
    case "send": case "copy": return shareAction(action);
    case "sync": return refresh(true);
    case "delete-profile": {
      if (linkFor(id)) throw Error("Disconnect this profile in Sharing first.");
      if (!confirm("Delete this baby’s profile, measurements and activities? This cannot be undone.")) return;
      const children = family.children.filter(c => c.id !== id);
      const chosen = family.selected === id ? children[0]?.id ?? null : family.selected;
      return commit({...family,children,selected:chosen},"Profile deleted");
    }
    case "add": return entryEditor();
    case "edit-entry": return entryEditor(date);
    case "delete-entry": {
      if (!confirm("Delete this check-in and its measurements?")) return;
      const next = structuredClone(family);
      next.children.find(c => c.id === child.id).entries = child.entries.filter(e => e.date !== $("#entry-form").dataset.date);
      return saveChange(next,child.id,"Check-in deleted");
    }
    case "visit": return visit(date);
    case "activity": return activityEditor(Number(button.dataset.index));
    case "more": historyLimit += 50; return render();
    case "metric":
      if (page!=="chart") {
        chartOrigin=page;
        previousScroll=window.scrollY;
        chartTab="graph";
        mode="curves";
      }
      key=button.dataset.key; selected=null; calendarMonth=null;
      return go("chart");
    case "mode": mode = button.dataset.mode; render(); break;
    case "export": return backup();
    case "check-updates": return checkUpdates(true);
    case "nara-new": return naraPicker(null);
    case "nara": return naraPicker(child);
    case "import": return $("#backup").click();
    case "confirm-import": {
      if (!pendingBackup || links.length) return;
      key = "weight"; page = "activity";
      await commit(pendingBackup,"Backup restored"); pendingBackup = null;
      window.scrollTo(0,0);
      return;
    }
  }
}

function handleError(e) {
  const target = modal.open ? $("#error") : $("#setup-error");
  if (target) target.textContent = e.message;
  else toast(e.message);
}

document.addEventListener("click",async event => {
  const button = event.target.closest("button[data-action]");
  if (button) {
    if (busy || saving || !vault) return;
    try { await act(button); } catch(e) { handleError(e); }
    return;
  }
  const svg = event.target.closest(".plot");
  if (svg) {
    const box = svg.getBoundingClientRect();
    const x = (event.clientX-box.left)*svg.viewBox.baseVal.width/box.width;
    const left=Number(svg.dataset.left);
    const day=(x-left)/(Number(svg.dataset.right)-left)*Number(svg.dataset.end);
    selected = series[key].reduce((a,b) => Math.abs(a.day-day) < Math.abs(b.day-day) ? a : b).date;
    draw();
  }
});

document.addEventListener("keydown", e => {
  if (!e.target.matches(".plot")) return;
  const points = series[key];
  const i = Number(e.target.getAttribute("aria-valuenow"))-1;
  const index = {ArrowLeft:i-1,ArrowDown:i-1,ArrowRight:i+1,ArrowUp:i+1,Home:0,End:points.length-1}[e.key];
  if (index == null) return;
  e.preventDefault();
  selected = points[Math.min(points.length-1,Math.max(0,index))].date;
  draw();
  $(".plot").focus({preventScroll:true});
});

document.addEventListener("submit",async e => {
  e.preventDefault();
  try {
    if (busy || saving || !vault) return;
    if (e.target.id === "profile-form") await saveProfile(e.target);
    if (e.target.id === "entry-form") await saveEntry(e.target);
    if (e.target.id === "invite-form") await inviteEditor(e.target);
    if (e.target.id === "join-form") await joinJournal(e.target);
  } catch (err) { handleError(err); }
});
root.addEventListener("change",async e => {
  if (e.target.name === "units" && !e.target.form) {
    try { await commit({...family,units:e.target.value},"Units updated"); }
    catch (err) { render(); handleError(err); }
  }
  if (e.target.id === "history-filter") {
    historyFilter = e.target.value;
    historyLimit = 50;
    render();
    $("#history-filter").focus({preventScroll:true});
  }
  if (e.target.id === "backup") { restore(e.target.files[0]); e.target.value = ""; }
});
window.addEventListener("resize",draw);
window.addEventListener("storage",async event => {
  if ((event.key !== storageKey && event.key!==null) || !tables) return;
  if (!vault || !event.newValue) return lockApp();
  if (modal.open || busy || saving) return;
  const active=vault;
  try {
    const data=await active.unpack(JSON.parse(event.newValue));
    if (active!==vault || localStorage.getItem(storageKey)!==event.newValue) return;
    const state=deviceState(data);
    snapshot=event.newValue;
    family=state.family; links=state.links; pending=state.pending || [];
    render();
  } catch { lockApp(); }
});

async function start() {
  try {
    const response = await fetch("./assets/standards.csv");
    if (!response.ok) throw Error("Missing data");
    tables = loadTables(await response.text());
    if (!window.isSecureContext || !crypto.subtle) throw Error("Use HTTPS or localhost.");
    gate({root,raw:localStorage.getItem(storageKey),ready:openVault});
  } catch (err) {
    console.error("Cubby failed to open",err.name);
    root.innerHTML = '<main class="wrap loading"><h2>Couldn’t open Cubby</h2><p>Use HTTPS or localhost for encryption. Check your connection and browser storage, then reload. Saved records have not been changed.</p><a href="./">Try again</a></main>';
    return;
  }
  checkUpdates();
}
start();
