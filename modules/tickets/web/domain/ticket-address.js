// A ticket's address: #t/<project id>/<iid>/<tail>. The tail is the open screen's id, or what the centre shows (a level of
// the diff, its comments). WB.tickets.address.read(hash) → { key, projectId, iid, tail } or null; write(key, tail) → the hash.

(() => {
  const ADDRESS = /^#?t\/(\d+)\/(\d+)(?:\/([\w-]+))?$/;

  const read = (hash) => {
    const found = ADDRESS.exec(hash || '');
    return found && { key: `${found[1]}-${found[2]}`, projectId: Number(found[1]), iid: Number(found[2]), tail: found[3] || '' };
  };
  const write = (key, tail) => `#t/${key.replace('-', '/')}${tail ? `/${tail}` : ''}`;

  WB.tickets.address = { read, write };
})();
