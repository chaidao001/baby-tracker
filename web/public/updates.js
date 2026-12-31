// An app launched from an iPhone icon can stay open across deployments.
// Keep the previous version usable until the next one is fully downloaded.
export function appUpdates(workers, canReload, reload) {
  let current = workers.controller;
  let pending = false, reloading = false, request;

  function apply() {
    if (!pending || reloading || !canReload()) return;
    reloading = true;
    reload();
  }

  function changed() {
    const next = workers.controller;
    if (!next || next === current) return;
    // Taking control on the very first install doesn't require a reload.
    if (current) pending = true;
    current = next;
    apply();
  }
  workers.addEventListener("controllerchange", changed);

  async function checkVersion() {
    const registration = await workers.register("./sw.js", {updateViaCache:"none"});
    if (current && !registration.installing && !registration.waiting) await registration.update();
    const installing = registration.installing || registration.waiting;
    if (installing) {
      await new Promise((resolve,reject) => {
        function progress() {
          if (!["activated","redundant"].includes(installing.state)) return;
          installing.removeEventListener("statechange",progress);
          if (installing.state === "activated") resolve();
          else reject(Error("Update did not finish."));
        }
        installing.addEventListener("statechange",progress);
        progress();
      });
    }
    if (!registration.active) throw Error("Offline copy unavailable.");
    changed();
  }

  function check() {
    apply();
    if (pending) return Promise.resolve();
    request ??= checkVersion().finally(() => { request = null; });
    return request;
  }
  return {check,apply};
}
