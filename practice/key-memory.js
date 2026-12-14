// key-memory.js: keeps the assistant's AI key in this page's memory only.
//
// The runtime saves keys in localStorage and sessionStorage, under names that start with
// "nsweb-byok". This page is served from montbaga.github.io, which every page of that GitHub
// account shares, so a saved key could be read by any of them. Loaded before site.js, this
// keeps those entries in a Map for as long as the page is open, and removes any that earlier
// versions saved. Everything else in storage works as usual.

const PREFIX = "nsweb-byok";
const memory = new Map();
const proto = globalThis.Storage?.prototype;

const isKeyEntry = (name) => String(name).startsWith(PREFIX);
const where = (storage) => {
  try { return storage === globalThis.sessionStorage ? "session" : "local"; } catch { return "local"; }
};

if (proto) {
  const { getItem, setItem, removeItem } = proto;
  for (const name of ["localStorage", "sessionStorage"]) {
    try {
      const storage = globalThis[name];
      for (let i = storage.length - 1; i >= 0; i -= 1) {
        const entry = storage.key(i);
        if (entry && isKeyEntry(entry)) removeItem.call(storage, entry);
      }
    } catch { /* storage blocked: nothing was saved */ }
  }
  proto.getItem = function (name) {
    return isKeyEntry(name) ? memory.get(`${where(this)}:${name}`) ?? null : getItem.call(this, name);
  };
  proto.setItem = function (name, value) {
    if (isKeyEntry(name)) memory.set(`${where(this)}:${name}`, String(value));
    else setItem.call(this, name, value);
  };
  proto.removeItem = function (name) {
    if (isKeyEntry(name)) memory.delete(`${where(this)}:${name}`);
    else removeItem.call(this, name);
  };
}
