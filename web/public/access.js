import {createUnlockedDevice,unlockVault,vaultFormat} from "./vault.js";
import {deviceState} from "./sharing.js";
import {storageKey} from "./store.js";

export function privacySettings(mode) {
  if (mode!=="passkey") return "";
  return `<div class="panel"><h2>App lock</h2>
    <p>This installation still uses its original passkey. To switch to automatic opening, lock Cubby and select “Turn off app lock” when you unlock.</p>
    <button class="soft" data-action="lock">Lock now</button></div>`;
}

export async function storeLocal(vault,state,before) {
  const raw=await vault.pack(state);
  const replace=()=>{
    if (localStorage.getItem(storageKey)!==before) throw Error("Records changed in another tab. Reload to continue.");
    // Replace the old value in a single write. A quota error leaves it intact.
    try { localStorage.setItem(storageKey,raw); }
    catch { throw Error("Couldn’t save. Check the free storage on this device."); }
  };
  if (navigator.locks) await navigator.locks.request("cubby-save",replace);
  else replace();
  return raw;
}

// New devices open directly. A previous passkey must successfully decrypt the
// existing records before the user can move them to a new device key.
export async function openLocal(raw,{turnOff=false,credentials}={}) {
  const record=raw && JSON.parse(raw);
  if (record?.format===vaultFormat) {
    const {vault,state}=await unlockVault(record,credentials);
    const stored=deviceState(state);
    if (vault.mode!=="passkey" || !turnOff) return {vault,stored,raw};
    const next=await vault.useDeviceKey();
    return {vault:next,stored,raw:await storeLocal(next,state,raw)};
  }
  const stored=deviceState(record);
  const vault=await createUnlockedDevice();
  const state={...stored.family,links:stored.links,pending:stored.pending || []};
  return {vault,stored,raw:await storeLocal(vault,state,raw)};
}

export function gate({root,raw,ready}) {
  const record=raw && JSON.parse(raw);
  const locked=record?.format===vaultFormat && record.mode==="passkey";
  const screen=document.createElement("main");
  screen.className="welcome";
  screen.innerHTML=`<div class="intro"><div class="brand"><img width="30" height="30" alt="" src="./assets/mark.svg">Cubby</div></div>
    <section class="setup access">
      ${locked ? `<h1>Journal locked</h1><p>Use the passkey you previously set up for Cubby.</p>
        <label class="check"><input type="checkbox" id="turn-off-lock">Turn off app lock</label>
        <p class="hint">If you turn it off, anyone using this device can open Cubby without verifying.</p>
        <button class="primary" type="button">Unlock Cubby</button>` :
        '<p role="status">Opening your journal…</p>'}
      <p role="alert" class="error"></p>
    </section>`;
  if (locked) root.replaceChildren(screen);
  const panel=screen.querySelector("section");
  const error=panel.querySelector(".error");
  async function enter() {
    if (panel.inert) return;
    panel.inert=true;
    error.textContent="";
    try {
      const opened=await openLocal(raw,{turnOff:panel.querySelector("#turn-off-lock")?.checked});
      if (localStorage.getItem(storageKey)!==opened.raw) throw Error("Saved records changed. Reload Cubby.");
      await ready(opened.vault,opened.stored,opened.raw);
    } catch (err) {
      if (raw!==localStorage.getItem(storageKey) && !screen.isConnected) return;
      if (!locked) {
        panel.querySelector("p").textContent="Couldn’t open the journal.";
        panel.insertAdjacentHTML("beforeend",'<a class="link" href="./">Try again</a>');
        root.replaceChildren(screen);
      }
      error.textContent=["NotAllowedError","AbortError"].includes(err.name) ?
        "Verification canceled. Your journal is unchanged." : err.message || "Check your browser storage and try again.";
    } finally { panel.inert=false; }
  }
  if (locked) panel.querySelector("button").onclick=enter;
  else enter();
}
