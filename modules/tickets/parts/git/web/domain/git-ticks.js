// Which of the changed files go into the commit. What's remembered is what you left out, so a new file starts ticked; a renamed file keeps
// what its old name had. On WB.tickets.git: ticked(files, out), toggled(files, out, path), allOrNone(files, out), stillOut(files, out)

(() => {
  const G = WB.tickets.git;
  if (!G) return;
  // Both names of a rename are left out: should git stop seeing it as one, neither half goes in alone.
  const namesOf = (file) => (file.old ? [file.path, file.old] : [file.path]);
  const isOut = (file, out) => out.includes(file.path) || Boolean(file.old && out.includes(file.old));

  G.ticked = (files, out) => files.filter((file) => !isOut(file, out));

  G.toggled = (files, out, path) => {
    const file = files.find((each) => each.path === path);
    if (!file) return out;
    return isOut(file, out) ? out.filter((each) => each !== file.path && each !== file.old) : [...out, ...namesOf(file)];
  };

  G.allOrNone = (files, out) => (G.ticked(files, out).length === files.length ? files.flatMap(namesOf) : []);

  // After a commit: what's no longer changed is forgotten, so it starts ticked when it changes again.
  G.stillOut = (files, out) => out.filter((path) => files.some((file) => file.path === path || file.old === path));
})();
