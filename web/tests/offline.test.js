import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
import {appUpdates} from "../public/updates.js";
const root = new URL("../public/",import.meta.url);
const browser = {URL,AbortController,setTimeout,clearTimeout};

test("Worker caches all resources at a nested HTTPS path and serves them without network",async()=>{
  const scope = "https://example.test/growth/";
  const events = {}, resources = new Map();
  class LocalRequest extends Request {
    constructor(url, init) { super(new URL(url,scope),init); }
  }
  const cache = {
    async addAll(requests) {
      for (const request of requests) {
        assert.ok(request.url.startsWith(scope));
        const path = request.url.slice(scope.length) || "index.html";
        resources.set(request.url,await readFile(new URL(path,root)));
      }
    },
    async match(req) { return resources.get(req.url.split("?")[0]); }
  };
  let claimed = false, complete = false;
  const self = {registration:{scope},clients:{claim:()=>{claimed=true;}},addEventListener:(id,cb)=>events[id]=cb,
    skipWaiting:()=>{ assert.ok(resources.has(scope+"updates.js")); complete = true; }};
  const caches = {open:async()=>cache, keys:async()=>["cubby-v0","another-app"],delete:async k=>assert.equal(k,"cubby-v0")};
  const offline = () => {throw Error("Network unavailable");};
  vm.runInNewContext(await readFile(new URL("sw.js",root),"utf8"), {...browser,self,caches,Request:LocalRequest,fetch:offline});
  let done;
  for (const id of ["install","activate"]) {
    events[id]({waitUntil:task=>{done=task;}});
    await done;
  }
  assert.equal(claimed,true);
  assert.equal(complete,true);
  const manifest = JSON.parse(resources.get(scope+"manifest.webmanifest"));
  assert.equal(manifest.display,"standalone");
  for (const url of [manifest.start_url,"./?home=1","./index.html","./assets/standards.csv","./app.css","./app.js","./chart.js",
    "./growth.js","./store.js","./icons.js","./assets/mark.svg","./sharing.js","./vault.js","./access.js", "./nara.js", "./activities.js", "./tracker.js", "./updates.js", "./assets/nara-example.csv",
    "./assets/icon-180.png",...manifest.icons.map(i=>i.src)]) {
    events.fetch({request:new LocalRequest(url),respondWith:request=>{done=request;}});
    assert.ok((await done).length > 0,url);
  }
  events.fetch({request:new LocalRequest("https://www.who.int/"), respondWith:()=>assert.fail("external interception")});
});

  const events = {};
test("A broken download cannot take over from the working offline version",async()=>{
  const self = {registration:{scope:"https://example.test/"},addEventListener:(id,cb)=>events[id]=cb,skipWaiting:()=>assert.fail("activated incomplete download")};
  const caches = {open:async()=>({addAll:async()=>{ throw Error("Interrupted"); }}),delete:()=>assert.fail("removed previous copy")};
  vm.runInNewContext(await readFile(new URL("sw.js",root),"utf8"), {...browser,self,caches,Request:class {}});
  let download;
  events.install({waitUntil:p=>{download=p;}});
  await assert.rejects(download,/Interrupted/);
});

test("First installation stays open. A later update waits for the user to finish editing and reloads once",async()=>{
  const workers = new EventTarget();
  let editing = false, reloads = 0, checks = 0;
  const registration = {active:{},update:async()=>{checks++;}};
  workers.register = async (script,options) => {
    assert.equal(script,"./sw.js");
    assert.equal(options.updateViaCache,"none");
    return registration;
  };
  const updates = appUpdates(workers,()=>!editing,()=>reloads++);
  const activate = () => {
    workers.controller = {};
    workers.dispatchEvent(new Event("controllerchange"));
  };
  await updates.check();
  activate();
  assert.equal(reloads,0);
  await Promise.all([updates.check(),updates.check()]);
  assert.equal(checks,1);
  editing = true;
  activate();
  updates.apply();
  assert.equal(reloads,0);
  editing = false;
  updates.apply();
  updates.apply();
  assert.equal(reloads,1);
});

test("Online check retries after a failed request and switches a running app to the new release",async()=>{
  const workers = new EventTarget();
  workers.controller = {};
  let reloads = 0;
  const updates = appUpdates(workers,()=>true,()=>reloads++);
  workers.register = async()=>{ throw Error("Offline"); };
  await assert.rejects(updates.check(),/Offline/);
  assert.equal(reloads,0);
  const worker = new EventTarget();
  worker.state = "installing";
  workers.register = async()=>({installing:worker,active:workers.controller});
  const checking = updates.check();
  await Promise.resolve();
  workers.controller = worker;
  worker.state = "activated";
  worker.dispatchEvent(new Event("statechange"));
  await checking;
  assert.equal(reloads,1);
});

test("A saved bear-era page cannot win over the online site. A failed connection keeps Cubby usable",async()=>{
  const scope = "https://example.test/journal/";
  const handlers = {};
  const self = {registration:{scope},addEventListener:(key,fn)=>handlers[key]=fn};
  let network = "online", cached = 0;
  const fetch = async (request, options) => {
    assert.equal(options.cache,"no-store");
    if (network === "failed") throw Error("Unable to connect");
    return new Response("green chart "+request.url,{status:network === "down" ? 503 : 200});
  };
  const caches = {open:async()=>({match:async()=>{ cached++; return new Response("bear"); }})};
  vm.runInNewContext(await readFile(new URL("sw.js",root),"utf8"),{...browser,self,caches,fetch});
  function visit(path,method = "GET") {
    let result;
    handlers.fetch({request:new Request(scope+path,{method}),respondWith:p=>result=p});
    return result;
  }
  for (const path of ["","?try=2","index.html","app.js","app.css","assets/mark.svg","nara.js","store.js"]) {
    assert.equal(await (await visit(path)).text(),"green chart "+scope+path);
  }
  assert.equal(cached,0);
  assert.equal(visit("api/journal","POST"),undefined);
  assert.equal(visit("api/journal"),undefined);
  assert.equal(visit("latest.html"),undefined);
  assert.equal(visit("latest.js"),undefined);
  network = "failed";
  assert.equal(await (await visit("app.js")).text(),"bear");
  network = "down";
  assert.equal(await (await visit("")).text(),"bear");
  network = "online";
  assert.equal(await (await visit("")).text(),"green chart "+scope);
  let policy;
  handlers.message({data:"cubby-load-policy",ports:[{postMessage:value=>policy=value}]});
  assert.equal(policy,"network-first");
});

test("Update page waits for a worker that confirms network-first loading",async()=>{
  const src = await readFile(new URL("latest.js",root),"utf8");
  const body = src.replace(/^import.*\n/,"");
  const targets = [];
  let answer;
  const controller = {postMessage:(msg,[port])=>{
    assert.equal(msg,"cubby-load-policy");
    answer = value => {port.postMessage(value); port.close();};
  }};
  const workers = Object.assign(new EventTarget(),{controller,
    register:async()=>({active:controller,update:async()=>{}})});
  const status = {};
  const context = {...browser,MessageChannel,appUpdates,
    window:{isSecureContext:true}, navigator:{serviceWorker:workers},
    location:{replace:url=>targets.push(url)},document:{querySelector:()=>status}};
  for (const policy of ["other","network-first"]) {
    const operation = vm.runInNewContext(body,context);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(targets,[]);
    answer(policy);
    await operation;
    if (policy === "other") assert.match(status.textContent,/couldn’t confirm/);
    else assert.deepEqual(targets,["./"]);
  }
});
