import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {journal} from "../server/journal.js";
import {localStore} from "../server/local.js";
import {sharing,deviceState,parseInvitation,random} from "../public/sharing.js";
import {vaultFormat,createVault} from "../public/vault.js";
import {empty,validate} from "../public/store.js";

const site = "https://example.test/";
const profile = {id:"testprofile",name:"Private name",birth:"2024-01-01",sex:"girls",entries:[]};
const entry = {date:"2024-01-05",weight:3.45,position:"lying",note:"Private notes"};
const status = n => err=>err.status === n;

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(),"cubby-test-"));
  const {store,stop} = await localStore(directory);
  t.after(async()=>{ await stop(); await rm(directory,{recursive:true}); });
  let now = Date.now();
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const vault=await createVault({format:vaultFormat,salt:random(),mode:"device"},key);
  const api = sharing(async (path,init)=>{
    // The server only receives opaque data. No profile, label, note or key.
    const message = JSON.parse(init.body);
    assert.ok(!init.body.includes(profile.name) && !init.body.includes(entry.note));
    assert.ok(!init.body.includes("Second parent") && !Object.hasOwn(message,"key"));
    return journal(new Request(new URL(path,site),init),store,now);
  },vault);
  const owner = await api.start(profile);
  return {api,owner,store,advance:ms=>now+=ms};
}

async function joinApproved(api,owner,url) {
  const request=await api.join(url,site,[]);
  const member=(await api.list(owner)).find(m=>m.expires && m.publicKey);
  await api.approve(owner,member);
  return api.read(request.link);
}

test("One device per invite, multiple editors, encrypted sync and owner controls",async t=>{
  const {api,owner,store} = await setup(t);
  const invite = await api.invite(owner,"Second parent",site);
  assert.equal(new URL(invite).search,"");
  assert.throws(()=>parseInvitation(invite,"https://other.test/"));
  const {link:editor,profile:copy} = await joinApproved(api,owner,invite);
  assert.equal(copy.name,profile.name);
  assert.notEqual(copy.id,profile.id);
  await assert.rejects(api.join(invite,site,[]),status(403));
  const otherURL = await api.invite(owner,"Third device",site);
  const {link:other} = await joinApproved(api,owner,otherURL);
  const saved = await api.write(editor,copy,{...copy,entries:[entry]});
  const updated = await api.read(owner);
  assert.deepEqual(updated.profile.entries,[entry]);
  assert.deepEqual((await api.read(other)).profile.entries,[entry]);
  assert.equal(await api.read(saved.link),null);
  const members = await api.list(owner);
  assert.equal(members.length,2);
  const persisted = JSON.stringify((await store.getWithMetadata(owner.room,{type:"json"})).data);
  for (const secret of [owner.token,owner.key,editor.token,profile.name,entry.note,"Second parent"])
    assert.equal(persisted.includes(secret),false);
  await assert.rejects(api.list(editor),status(403));
  await assert.rejects(api.invite(editor,"Another",site),status(403));
  await assert.rejects(api.disconnect({...editor,owner:true}),status(403));
  const rotated=await api.remove(updated.link,members.find(m=>m.label==="Second parent").id,updated.profile);
  await assert.rejects(api.read(editor),status(403));
  await assert.rejects(api.write(saved.link,saved.profile,copy),status(403));
  assert.equal((await api.list(rotated)).length,1);
  await api.disconnect(other);
  assert.equal((await api.list(owner)).length,0);
  await api.disconnect(owner);
  assert.deepEqual((await store.getWithMetadata(owner.room,{type:"json"})).data,{closed:true});
});

test("Canceled and expired links cannot be accepted",async t=>{
  const {api,owner,advance} = await setup(t);
  const link = await api.invite(owner,"First device",site);
  await api.remove(owner,(await api.list(owner))[0].id);
  await assert.rejects(api.join(link,site,[]),status(403));
  const expiring = await api.invite(owner,"Device",site);
  advance(86400001);
  await assert.rejects(api.join(expiring,site,[]),status(403));
  assert.deepEqual(await api.list(owner),[]);
});

test("Stale changes to separate dates merge, conflicting changes never overwrite",async t=>{
  const {api,owner} = await setup(t);
  const guest = await joinApproved(api,owner,await api.invite(owner,"Guest",site));
  const initial = await api.write(owner,profile,{...profile,entries:[entry]});
  const later = {...entry,date:"2024-02-04",weight:4.5};
  const both = await api.write(guest.link,guest.profile,{...guest.profile,entries:[later]});
  assert.deepEqual(both.profile.entries,[entry,later]);
  const update = await api.write(initial.link,initial.profile,{...initial.profile,entries:[{...entry,weight:3.6}]});
  assert.equal(update.profile.entries.length,2);
  await assert.rejects(api.write(both.link,both.profile,{...both.profile,entries:[later]}),status(409));
  assert.equal((await api.read(both.link)).profile.entries[0].weight,3.6);
});

test("A backup cannot grant access or enroll another profile",async t=>{
  const {owner} = await setup(t);
  const privateChild = {...profile,id:"second"};
  const value = {...empty(),children:[profile,privateChild],selected:profile.id,links:[owner]};
  const state = deviceState(JSON.stringify(value));
  assert.equal(state.links[0].id,profile.id);
  assert.equal(state.links.length,1);
  assert.equal(Object.hasOwn(state.family,"links"),false);
  assert.deepEqual(validate(value),state.family);
  assert.throws(()=>deviceState(JSON.stringify({...value,links:[{...owner,id:"nonexistent"}]})));
});

test("Different activities at the same time merge across editors and concurrent edits are protected",async t=>{
  const {api,owner} = await setup(t);
  const guest = await joinApproved(api,owner,await api.invite(owner,"Editor",site));
  const start = "2024-01-04 06:00:00";
  const vaccine = {kind:"vaccine",start,sourceId:"nara-v",vaccine:"Example vaccine",note:"Private notes"};
  const diaper = {kind:"diaper",start,sourceId:"nara-d",type:"Wet"};
  const first = await api.write(owner,profile,{...profile,events:[vaccine]});
  const second = await api.write(guest.link,guest.profile,{...guest.profile,events:[diaper]});
  assert.deepEqual(second.profile.events.map(e=>e.kind).sort(),["diaper","vaccine"]);
  const revised = await api.write(first.link,first.profile,{...first.profile,events:[{...vaccine,note:"Update"}]});
  assert.equal(revised.profile.events.length,2);
  await assert.rejects(api.write(second.link,second.profile,{...second.profile,events:[diaper]}),status(409));
  const copy = (await api.read(second.link)).profile;
  assert.equal(copy.events.find(e=>e.kind==="vaccine").note,"Update");
});
