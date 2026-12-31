import {validate, empty} from "./store.js";
import {activityKey} from "./activities.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export function encode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, "");
}
export function decode(s) {
  return Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")), c => c.charCodeAt(0));
}
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export const validToken = s => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const offlineMessage = "Connect to the internet to sync. Shared edits haven’t been saved.";

// New invitations only request access. The owner wraps the journal key
// separately for each approved editor. Old v1 links can still be redeemed.
async function aes(link) {
  return crypto.subtle.importKey("raw",decode(link.key),"AES-GCM",false,["encrypt","decrypt"]);
}
function params(link, iv, kind) {
  return {name:"AES-GCM",iv,additionalData:encoder.encode("cubby/1/"+link.room+"/"+kind)};
}
async function seal(link, value, kind="profile") {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(params(link,iv,kind),await aes(link),encoder.encode(JSON.stringify(value)));
  const bytes = new Uint8Array(12 + encrypted.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(encrypted),12);
  return encode(bytes);
}
async function open(link, box, kind="profile") {
  const bytes = decode(box);
  const raw = await crypto.subtle.decrypt(params(link,bytes.slice(0,12),kind),await aes(link),bytes.slice(12));
  return JSON.parse(decoder.decode(raw));
}

export function parseInvitation(input, base) {
  const address = new URL(base);
  let text = input.trim();
  if (text.includes("#")) {
    const url = new URL(text,address);
    if (url.origin !== address.origin) throw Error("Open the invitation on the Cubby site that sent it.");
    text = url.hash.slice(1);
  }
  const parts = text.replace(/^join=/,"").split(".");
  if (parts.length===3 && parts[0]==="2" && parts.slice(1).every(validToken))
    return {version:2,room:parts[1],invitation:parts[2]};
  if (parts.length !== 3 || !parts.every(validToken)) throw Error("Paste the complete invitation link.");
  return {room:parts[0], invitation:parts[1], key:parts[2]};
}

// Only locally loaded state may carry device permissions. Imported backups
// always go through validate() alone and have no authority over a shared journal.
export function deviceState(stored) {
  const data = typeof stored === "string" ? JSON.parse(stored) : stored ?? empty();
  const family = validate(data);
  const links = data.links ?? [];
  if (!Array.isArray(links) || links.some(l => !family.children.some(c=>c.id===l.id) ||
      ![l.token,l.room,l.key].every(validToken) || typeof l.owner !== "boolean" ||
      !Number.isSafeInteger(l.revision) || l.revision < 1)) throw Error("Invalid device settings.");
  if (!data.pending?.length) return {family,links};
  if (!Array.isArray(data.pending) || data.pending.some(p=>p.version!==2 || p.owner!==false ||
    ![p.room,p.token].every(validToken) || !/^[a-zA-Z0-9-]{1,60}$/.test(p.id) || p.revision!==0 ||
    family.children.some(c=>c.id===p.id))) throw Error("Invalid pending invitations.");
  return {family,links,pending:data.pending};
}

export class ShareError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function restored(id, value) {
  const child = {...value,id};
  return validate({...empty(),selected:child.id,children:[child]}).children[0];
}
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  // Visit fields are scalars. Imported JSON may use a different key order.
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);
}

// Apply edits to different visit dates independently. Never guess which edit
// to the same visit is correct, including when one person deleted that visit.
export function mergeChanges(base, local, remote) {
  const choose = (before, mine, theirs) => {
    if (same(before, mine)) return theirs;
    if (same(before, theirs) || same(mine, theirs)) return mine;
    throw new ShareError(409, "This record changed elsewhere. Close the form and refresh before editing it again.");
  };
  const mergeRows = (field,key) => {
    const rows = [base,local,remote].map(c => new Map((c[field] || []).map(e=>[key(e),e])));
    const ids = new Set(rows.flatMap(r=>[...r.keys()]));
    return [...ids].map(id=>choose(...rows.map(r=>r.get(id)))).filter(Boolean);
  };
  const out = {...remote};
  for (const k of ["name","sex","birth"]) out[k] = choose(base[k],local[k],remote[k]);
  out.entries = mergeRows("entries",e=>e.date);
  if (base.events || local.events || remote.events) out.events = mergeRows("events",activityKey);
  return restored(out.id,out);
}

export function sharing(send = fetch, vault = null) {
  async function request(link, op, fields = {}) {
    if (!globalThis.crypto?.subtle) throw Error("Open Cubby over HTTPS to use sharing.");
    const {room,token} = link;
    let res;
    try {
      res = await send("/api/journal", {method:"POST",cache:"no-store",credentials:"omit",
        redirect:"error",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({room,token,op,...fields}),signal:AbortSignal.timeout(15000)});
    } catch { throw new ShareError(0,offlineMessage); }
    if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) {
      const errors = {
        403:op==="join" ? "This invite expired, was used or was canceled. Ask for a new one." : "Access ended. This device has only its last saved copy.",
        404:"Sharing needs the Cubby server. Publish the full project to enable it.",
        405:"Sharing needs the Cubby server. Publish the full project to enable it.",
        409:"Another edit arrived. Refresh and try again.",
        413:"This journal is too large to sync.",
        429:"Sharing limit reached. Wait a minute or remove an old invitation."
      };
      throw new ShareError(res.status,errors[res.status] || "Sharing is unavailable. Check your connection or server.");
    }
    return res.json();
  }

  async function unpack(link, data) {
    if (link.version===2 && data.envelope) {
      link={...link,key:await vault.unwrap(link.room,data.envelope)};
    }
    const profile = restored(link.id,await open(link,data.box));
    return {profile,link:{...link,revision:data.revision}};
  }
  async function read(link) {
    const data = await request(link,"read",{revision:link.revision});
    return data.box ? unpack(link,data) : null;
  }
  return {
    read,
    async start(child) {
      if (!globalThis.crypto?.subtle) throw Error("Open Cubby over HTTPS to use sharing.");
      if (!vault) throw Error("Unlock Cubby before sharing.");
      const link = {id:child.id,room:random(),token:random(),key:random(),owner:true,revision:1,version:2};
      const envelope=await vault.wrap(link.room,link.key);
      const result=await request(link,"create",{box:await seal(link,child),version:2,envelope});
      if (result.version!==2) throw Error("Update the Cubby server to enable device approvals.");
      return link;
    },
    async invite(link, name, base) {
      if (!vault || link.version!==2) throw Error("Stop legacy sharing before issuing new invitations.");
      const invitation = random();
      const label = await seal(link,name,"label");
      await request(link,"invite",{invitation,label});
      const url = new URL("./",base);
      url.hash = "join="+["2",link.room,invitation].join(".");
      return url.href;
    },
    async join(input, base, links) {
      const {room,key,invitation,version} = parseInvitation(input,base);
      if (links.some(l=>l.room===room)) throw Error("This journal is already on this device.");
      const link = {id:crypto.randomUUID(),room,key,token:random(),owner:false};
      if (version===2) {
        if (!vault) throw Error("Set up a device key before joining.");
        const {expires}=await request(link,"join",{invitation,publicKey:vault.publicKey});
        if (!Number.isSafeInteger(expires)) throw Error("This invitation requires an updated Cubby server.");
        return {link:{...link,version,revision:0,expires}};
      }
      return unpack(link,await request(link,"join",{invitation}));
    },
    async list(link) {
      const {members} = await request(link,"list");
      return Promise.all(members.map(async m=>({...m,label:await open(link,m.label,"label")})));
    },
    async approve(link,member) {
      const envelope=await vault.wrap(link.room,link.key,member.publicKey);
      await request(link,"approve",{member:member.id,revision:link.revision,publicKey:member.publicKey,envelope});
    },
    async remove(link,member,profile) {
      if (link.version!==2) return request(link,"remove",{member});
      const {members}=await request(link,"list");
      const target=members.find(m=>m.id===member);
      if (!target || target.expires) return request(link,"remove",{member});
      // Rotate the key and reseal the latest snapshot for remaining members
      // in one version-checked write. Never rotate from an out-of-date copy.
      if (!profile || profile.id!==link.id) throw Error("Select the current journal before removing access.");
      const next={...link,key:random()};
      const remaining=await Promise.all(members.filter(m=>m.id!==member).map(async m=>({
        id:m.id,label:await seal(next,await open(link,m.label,"label"),"label"),
        ...(m.expires ? {} : {envelope:await vault.wrap(link.room,next.key,m.publicKey)})
      })));
      const data=await request(link,"rotate",{member,revision:link.revision,remaining,
        envelope:await vault.wrap(link.room,next.key),box:await seal(next,profile)});
      return {...next,revision:data.revision};
    },
    disconnect:link=>request(link,link.owner ? "stop" : "leave"),
    async write(link, before, profile) {
      for (let tries=0; tries<2; tries++) {
        try {
          const result = await request(link,"write",{revision:link.revision,box:await seal(link,profile)});
          return {profile,link:{...link,revision:result.revision}};
        } catch (e) {
          if (e.status !== 409 || tries) throw e;
          const latest = await read(link);
          if (latest) {
            profile = mergeChanges(before,profile,latest.profile);
            link = latest.link;
          }
        }
      }
    }
  };
}
