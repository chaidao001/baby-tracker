import "fake-indexeddb/auto";
import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {journal} from "../server/journal.js";
import {localStore} from "../server/local.js";
import {sharing,deviceState,random,encode} from "../public/sharing.js";
import {vaultFormat,passkeyKey,createVault,createUnlockedDevice,unlockVault,fingerprint} from "../public/vault.js";
import {empty} from "../public/store.js";
import {storeLocal,openLocal} from "../public/access.js";
import {createHash} from "node:crypto";

const profile={id:"child",name:"Fictional child",birth:"2023-03-04",sex:"boys",entries:[]};
const site="https://example.test/";
const denied=e=>e.status===403;
const bytes=()=>crypto.getRandomValues(new Uint8Array(32));

// Only the OS passkey prompt is simulated. Use the real Web Crypto API.
function authenticator(rawId=bytes(),output=bytes()) {
  const response=prf=>({rawId,getClientExtensionResults:()=>({prf})});
  return {
    rawId,
    get:async({publicKey:options})=>{
      assert.equal(options.userVerification,"required");
      assert.equal(options.extensions.prf.eval.first.byteLength,32);
      assert.ok(options.allowCredentials[0].id);
      return response({results:{first:output}});
    }
  };
}
async function install(passkey) {
  if (!passkey) return createUnlockedDevice();
  const header={format:vaultFormat,mode:"passkey",salt:random(),credential:encode(passkey.rawId)};
  return createVault(header,await passkeyKey(header,passkey));
}

test("Local encryption, migration and unlock keep existing sharing permissions and notes",async()=>{
  const auth=authenticator(), vault=await install(auth);
  const link={id:profile.id,room:random(),token:random(),key:random(),revision:1,owner:true};
  const event={kind:"vaccine",start:"2023-07-01",vaccine:"Test vaccine",note:"Sample text"};
  const legacy=JSON.stringify({...empty(),selected:profile.id,children:[{...profile,events:[event]}],links:[link]});
  const {family,links}=deviceState(legacy);
  const data={...family,links};
  const raw=await vault.pack(data);
  for (const s of [profile.name,profile.birth,link.token,link.key,link.room,event.note,vault.publicKey,"privateKey"])
    assert.ok(!raw.includes(s));
  const record=JSON.parse(raw);
  const opened=await unlockVault(record,auth);
  assert.deepEqual(deviceState(opened.state),deviceState(legacy));
  assert.equal(opened.vault.publicKey,vault.publicKey);
  assert.notEqual(raw,await vault.pack(data));
  await assert.rejects(unlockVault(record,authenticator()),/original Cubby passkey/);
  await assert.rejects(unlockVault(record,authenticator(auth.rawId)),/unlock/);
  await assert.rejects(unlockVault({...record,box:record.box.slice(0,-12)},auth),/unlock/);
  await assert.rejects(unlockVault({...record,salt:random()},auth),/unlock/);
  await assert.rejects(unlockVault(record,authenticator(auth.rawId,new Uint8Array(0))),/passkey provider/);
});

async function setup(t) {
  const directory=await mkdtemp(join(tmpdir(),"cubby-vault-test-"));
  const {store,stop}=await localStore(directory);
  t.after(async()=>{await stop();await rm(directory,{recursive:true});});
  let now=Date.now();
  const requests=[],responses=[];
  async function send(path,init) {
    requests.push(JSON.parse(init.body));
    const res=await journal(new Request(new URL(path,site),init),store,now);
    responses.push(await res.clone().json());
    return res;
  }
  const [first,second,third]=await Promise.all([install(),install(),install()]);
  const owner=sharing(send,first),guest=sharing(send,second),other=sharing(send,third);
  const link=await owner.start(profile);
  return {owner,guest,other,first,second,third,link,requests,responses,store,advance:ms=>now+=ms};
}

test("Invite carries no journal key. Each device must be individually approved by the owner",async t=>{
  const {owner,guest,other,second,link,requests,responses,store}=await setup(t);
  const invite=await owner.invite(link,"Sample editor",site);
  assert.match(invite,/#join=2\./);
  assert.ok(!invite.includes(link.key));
  const {link:pending,profile:missing}=await guest.join(invite,site,[]);
  assert.equal(missing,undefined);
  assert.equal(pending.key,undefined);
  assert.deepEqual(Object.keys(responses.at(-1)),["expires"]);
  assert.equal(await guest.read(pending),null);
  assert.deepEqual(responses.at(-1),{waiting:true});
  await assert.rejects(other.join(invite,site,[]),denied);
  await assert.rejects(guest.list(pending),denied);
  const [request]=await owner.list(link);
  assert.equal(await fingerprint(request.publicKey),await fingerprint(second.publicKey));
  await assert.rejects(guest.approve({...pending,key:link.key},request),denied);
  await owner.approve(link,request);
  const joined=await guest.read(pending);
  assert.equal(joined.profile.name,profile.name);
  assert.equal(joined.link.key,link.key);
  const stored=(await store.getWithMetadata(link.room,{type:"json"})).data;
  assert.notEqual(stored.envelope,stored.members[0].envelope);
  for (const s of [profile.name,profile.birth,link.key,"Sample editor","privateKey"]) {
    assert.ok(!JSON.stringify([requests,responses,stored]).includes(s));
  }
});

test("Owner removal rotates the journal key for remaining editors and preserves concurrent records",async t=>{
  const {owner,guest,other,link}=await setup(t);
  async function add(api,label) {
    const waiting=await api.join(await owner.invite(link,label,site),site,[]);
    const request=(await owner.list(link)).find(m=>m.label===label);
    await owner.approve(link,request);
    return {...await api.read(waiting.link),id:request.id};
  }
  const a=await add(guest,"Test A"), b=await add(other,"Test B");
  const entry={date:"2023-03-05",weight:3.4,position:"lying",note:""};
  const saved=await guest.write(a.link,a.profile,{...a.profile,entries:[entry]});
  await assert.rejects(owner.remove(link,a.id,profile),e=>e.status===409);
  const current=await owner.read(link);
  const rotated=await owner.remove(current.link,a.id,current.profile);
  assert.notEqual(rotated.key,link.key);
  await assert.rejects(guest.read(saved.link),denied);
  const later=await other.read(b.link);
  assert.deepEqual(later.profile.entries,[entry]);
  assert.equal(later.link.key,rotated.key);
  assert.equal((await owner.list(rotated))[0].label,"Test B");
  const edited=await other.write(b.link,b.profile,{...b.profile,name:"Updated"});
  assert.equal(edited.profile.entries[0].weight,3.4);
  assert.equal((await owner.read(rotated)).profile.name,"Updated");
});

test("An approval request can be canceled or expire without ever releasing journal data",async t=>{
  const {owner,guest,link,advance}=await setup(t);
  const request=async()=>guest.join(await owner.invite(link,"Editor",site),site,[]);
  const first=await request();
  await guest.disconnect(first.link);
  assert.equal((await owner.list(link)).length,0);
  const next=await request();
  const [member]=await owner.list(link);
  advance(86400001);
  await assert.rejects(owner.approve(link,member),denied);
  await assert.rejects(guest.read(next.link),denied);
});

test("A failed upgrade or concurrent tab never erases the original local journal",async t=>{
  const vault=await install();
  const previous=JSON.stringify({...empty(),selected:profile.id,children:[profile]});
  let saved=previous, full=true;
  globalThis.localStorage={
    getItem(){return saved;},
    setItem(_,next){if(full)throw Error("Quota");saved=next;}
  };
  t.after(()=>delete globalThis.localStorage);
  const data=JSON.parse(previous);
  await assert.rejects(storeLocal(vault,data,previous),/storage/);
  assert.equal(saved,previous);
  full=false;
  await assert.rejects(storeLocal(vault,data,null),/another tab/);
  assert.equal(saved,previous);
  const current=await storeLocal(vault,data,previous);
  assert.equal(saved,current);
  assert.equal(saved.includes(profile.name),false);
  assert.deepEqual(await vault.unpack(JSON.parse(saved)),data);
});

test("Legacy permissions still sync but cannot create new key-bearing invitations",async t=>{
  const {owner,store}=await setup(t);
  const old={owner:true,token:random(),room:random(),key:random(),id:profile.id,revision:1};
  await store.setJSON(old.room,{owner:createHash("sha256").update(old.token).digest("base64url"),
    revision:1,box:"fixture",members:[]},{onlyIfNew:true});
  const edited={...profile,name:"Legacy update"};
  await owner.write(old,profile,edited);
  assert.deepEqual((await owner.read(old)).profile,edited);
  await assert.rejects(owner.invite(old,"Editor",site),/legacy/);
  await owner.disconnect(old);
  await assert.rejects(owner.read(old),denied);
});

function mockStorage(t,initial) {
  let stored=initial;
  globalThis.localStorage={
    getItem:()=>stored,
    setItem:(_,next)=>{stored=next;}
  };
  t.after(()=>delete globalThis.localStorage);
  return ()=>stored;
}

test("New installations and old plain journals open and reopen without any credential prompt",async t=>{
  const credentials={get:()=>assert.fail("unexpected device verification")};
  for (const start of [null,JSON.stringify({...empty(),children:[profile],selected:profile.id})]) {
    const read=mockStorage(t,start);
    const opened=await openLocal(start,{credentials});
    assert.equal(opened.vault.mode,"device");
    assert.equal(opened.stored.family.children.length,start ? 1 : 0);
    assert.equal(read(),opened.raw);
    assert.ok(!read().includes(profile.name));
    const again=await openLocal(read(),{credentials});
    assert.deepEqual(again.stored,opened.stored);
    assert.equal(again.vault.publicKey,opened.vault.publicKey);
  }
});

test("Turning off an existing lock needs one successful unlock and preserves device permissions",async t=>{
  const credentials=authenticator();
  const original=await install(credentials);
  const link={id:profile.id,version:2,room:random(),key:random(),token:random(),revision:1,owner:true};
  const encryptedKey=await original.wrap(link.room,link.key);
  const state={...empty(),selected:profile.id,children:[profile],links:[link]};
  const raw=await original.pack(state);
  const read=mockStorage(t,raw);
  await assert.rejects(openLocal(raw,{turnOff:true,credentials:authenticator()}));
  assert.equal(read(),raw);
  assert.equal((await openLocal(raw,{credentials})).vault.mode,"passkey");
  assert.equal(read(),raw);
  const changed=await openLocal(raw,{turnOff:true,credentials});
  assert.equal(changed.vault.mode,"device");
  assert.equal(changed.vault.publicKey,original.publicKey);
  assert.ok(!read().includes(link.key) && !read().includes(profile.name));
  const reopened=await openLocal(read());
  assert.deepEqual(reopened.stored,deviceState(state));
  assert.equal(await reopened.vault.unwrap(link.room,encryptedKey),link.key);
});
