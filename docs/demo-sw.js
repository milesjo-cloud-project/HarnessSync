// The HarnessSync website moved to milesjo-cloud-project.github.io/harnesssync-site/.
// Browsers that cached the old demo here pick up this worker on their next
// visit: it deletes the old cache and removes itself, so the pages above can
// forward visitors to the new address instead of replaying the cached site.
"use strict";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("harnesssync-presentation-")) await caches.delete(name);
    }
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({type: "window"})) {
      client.navigate(client.url);
    }
  })());
});
