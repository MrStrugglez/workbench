// Lets Chrome install Workbench as its own app. It caches nothing: every request goes to the local server.
self.addEventListener('fetch', () => {});
