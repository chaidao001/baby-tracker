import {appUpdates} from "./updates.js";

// This URL was never precached by older releases. Let the new worker
// take control before returning to the usual address on the same origin.
async function openLatest() {
  if ("serviceWorker" in navigator && window.isSecureContext) {
    const workers = navigator.serviceWorker;
    const updates = appUpdates(workers,()=>false,()=>{});
    await updates.check();
    if (workers.controller) {
      // Check that the active worker really fetches current files first.
      await new Promise((resolve,reject) => {
        const channel = new MessageChannel();
        const timeout = setTimeout(reject,5000);
        channel.port1.onmessage = e => {
          clearTimeout(timeout);
          channel.port1.close();
          if (e.data === "network-first") resolve();
          else reject();
        };
        workers.controller.postMessage("cubby-load-policy",[channel.port2]);
      });
    }
  }
  location.replace("./");
}
openLatest().catch(() => {
  document.querySelector('[role="status"]').textContent =
    "Cubby couldn’t confirm the update. Check your connection and try again. Your records are unchanged.";
});
