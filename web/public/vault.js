// New journals use a device key kept in this browser's IndexedDB.
// Only installations protected in an earlier release need WebAuthn.
import {encode,decode,random,validToken} from "./sharing.js";

export const vaultFormat="cubby-vault-1";
const utf8 = new TextEncoder(), text = new TextDecoder();
const rsa = {name:"RSA-OAEP",hash:"SHA-256"};
const bytes = n => crypto.getRandomValues(new Uint8Array(n));
const address = h => utf8.encode(JSON.stringify([vaultFormat,h.mode,h.salt,h.credential || ""]));
const unsupported="This browser or passkey provider doesn’t support encrypted passkeys. Try Safari 18 or later with iCloud Keychain.";

export async function passkeyKey(header,credentials=navigator.credentials) {
  const {credential,salt}=header;
  if (!validToken(salt) || !credential) throw Error("Missing passkey details.");
  if (!credentials?.get) throw Error(unsupported);
  const response=await credentials.get({publicKey:{
    challenge:bytes(32),userVerification:"required",timeout:60000,
    allowCredentials:[{type:"public-key",id:decode(credential)}],
    extensions:{prf:{eval:{first:decode(salt)}}}
  }});
  if (!response || encode(new Uint8Array(response.rawId))!==credential) throw Error("Select the original Cubby passkey.");
  const material=response.getClientExtensionResults().prf?.results?.first;
  if (material?.byteLength!==32) throw Error(unsupported);
  return crypto.subtle.importKey("raw",material,"AES-GCM",false,["encrypt","decrypt"]);
}

// Never store a passkey-derived key here, or
// generate a replacement key if an existing vault can no longer be opened.
async function deviceKey(id,create=false) {
  if (!validToken(id)) throw Error("Missing device key ID.");
  const generated=create && await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  return new Promise((resolve,reject)=>{
    const db=indexedDB.open("cubby.device",1);
    db.onupgradeneeded=()=>db.result.createObjectStore("keys");
    db.onerror=()=>reject(Error("This browser can’t store a device key."));
    db.onsuccess=()=>{
      const tx=db.result.transaction("keys",create ? "readwrite" : "readonly");
      const store=tx.objectStore("keys");
      if (create) store.add(generated,id);
      const request=store.get(id);
      tx.oncomplete=()=>{
        db.result.close();
        if (!request.result) reject(Error("The device key is missing. The journal remains locked."));
        else resolve(request.result);
      };
      tx.onabort=()=>{db.result.close();reject(Error("Couldn’t open the device key."));};
    };
  });
}

async function encrypt(header,key,data) {
  const iv=bytes(12);
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:address(header)},key,utf8.encode(JSON.stringify(data)));
  const buffer=new Uint8Array(iv.length+cipher.byteLength);
  buffer.set(iv); buffer.set(new Uint8Array(cipher),iv.length);
  return JSON.stringify({...header,box:encode(buffer)});
}

async function decrypt(header,key,box) {
  const bytes=decode(box);
  const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData:address(header)},key,bytes.slice(12));
  return JSON.parse(text.decode(clear));
}

const envelope = room => ({name:rsa.name,label:utf8.encode("cubby/journal/2/"+room)});
async function session(header,key,identity) {
  const privateKey=await crypto.subtle.importKey("pkcs8",decode(identity.privateKey),rsa,false,["decrypt"]);
  const {publicKey}=identity;
  return {
    mode:header.mode,publicKey,
    async pack(state) {
      return encrypt(header,key,{identity,state});
    },
    async unpack(record) {
      const data=await decrypt(header,key,record.box);
      if (data.identity.publicKey!==publicKey) throw Error("This device’s key changed. Reopen Cubby.");
      return data.state;
    },
    // Only available on an already unlocked journal. Preserve the original
    // editor key pair so approved devices stay connected.
    useDeviceKey:()=>createUnlockedDevice(identity),
    async wrap(room,secret,recipient=publicKey) {
      const peer=await crypto.subtle.importKey("spki",decode(recipient),rsa,false,["encrypt"]);
      if (peer.algorithm.modulusLength!==3072) throw Error("Invalid editor key.");
      return encode(new Uint8Array(await crypto.subtle.encrypt(envelope(room),peer,decode(secret))));
    },
    async unwrap(room,box) {
      const value=encode(new Uint8Array(await crypto.subtle.decrypt(envelope(room),privateKey,decode(box))));
      if (!validToken(value)) throw Error("Invalid journal key.");
      return value;
    }
  };
}

export async function createVault(header,key) {
  if (header.format!==vaultFormat || !["device","passkey"].includes(header.mode)) throw Error("Invalid vault.");
  const pair=await crypto.subtle.generateKey({...rsa,modulusLength:3072,publicExponent:new Uint8Array([1,0,1])},true,["encrypt","decrypt"]);
  return session(header,key,{
    publicKey:encode(new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey))),
    privateKey:encode(new Uint8Array(await crypto.subtle.exportKey("pkcs8",pair.privateKey)))
  });
}

export async function createUnlockedDevice(identity) {
  const header={format:vaultFormat,mode:"device",salt:random()};
  await deviceKey(header.salt,true);
  const key=await deviceKey(header.salt);
  return identity ? session(header,key,identity) : createVault(header,key);
}

export async function unlockVault(record,credentials) {
  const {format,mode,salt,credential,box}=record;
  if (format!==vaultFormat || !validToken(salt) || !["device","passkey"].includes(mode)) throw Error("Unsupported Cubby vault.");
  const header={format,mode,salt,...(mode==="passkey" ? {credential} : {})};
  const key=mode==="passkey" ? await passkeyKey(header,credentials) : await deviceKey(salt);
  try {
    const {identity,state}=await decrypt(header,key,box);
    return {vault:await session(header,key,identity),state};
  } catch { throw Error("Couldn’t unlock this journal. Your saved data is unchanged."); }
}

// Compare through a trusted channel before approving a new editor.
export async function fingerprint(publicKey) {
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",decode(publicKey)));
  return Array.from(bytes.slice(0,6),v=>v.toString(16).padStart(2,"0")).join("").toUpperCase().match(/.{4}/g).join(" ");
}
