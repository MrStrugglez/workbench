// The order of a ticket's files, as the tree has them and the diff follows: folders first, then files, by name; a folder that
// holds only one folder is one row with it (lib/features). Files are the server's ({ path, … }).
//   WB.reviewPage.tree.rows(files, closed) → [{ folder, label, depth, files, closed } | { file, name, depth }], the rows to draw,
//   closed being the folders folded away; order(files) → the files in that order; pieces(name) → where a name may wrap

(() => {
  const R = WB.reviewPage = {};
  const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

  function nest(files) {
    const root = { folders: new Map(), files: [] };
    for (const file of files) {
      const parts = file.path.split('/');
      const name = parts.pop();
      let node = root;
      for (const part of parts) {
        if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), files: [] });
        node = node.folders.get(part);
      }
      node.files.push({ file, name });
    }
    return root;
  }

  // Through folders that hold nothing but one other folder.
  function joined(label, node) {
    if (node.files.length || node.folders.size !== 1) return { label, node };
    const [[name, only]] = node.folders;
    return joined(`${label}/${name}`, only);
  }

  function walk(node, prefix, depth, closed) {
    const rows = [];
    const files = [];
    for (const name of [...node.folders.keys()].sort(byName)) {
      const { label, node: inside } = joined(name, node.folders.get(name));
      const folder = prefix + label;
      const below = walk(inside, `${folder}/`, depth + 1, closed);
      const shut = closed.includes(folder);
      rows.push({ folder, label, depth, closed: shut, files: below.files }, ...(shut ? [] : below.rows));
      files.push(...below.files);
    }
    const own = [...node.files].sort((a, b) => byName(a.name, b.name));
    rows.push(...own.map((each) => ({ ...each, depth })));
    files.push(...own.map((each) => each.file));
    return { rows, files };
  }

  const rows = (files, closed = []) => walk(nest(files), '', 0, closed).rows;
  const order = (files) => walk(nest(files), '', 0, []).files;

  // A name wraps after underscores, slashes, dashes and dots, and before capitals; it's never cut.
  const pieces = (name) => name.split(/(?<=[_/\-.])|(?<=[a-z0-9])(?=[A-Z])/);

  R.tree = { rows, order, pieces };
})();
