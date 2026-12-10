# Specs: one file per screen

What each screen looks like, does and refuses to do, so it can be built without reading the mockup's code. `design.md` gives the whole;
when they disagree, the newest decision in `design.md` wins and the spec is corrected.

Every spec has the same parts:

1. **Looks like:** each state, its address in the mockup, and its picture in `screens/`.
2. **Shows:** every fact on it and where the fact comes from (git, GitLab, a file, Workbench's own data).
3. **Does:** each control: what exactly it does, when it's off or asks first, what follows, where focus goes, its key.
4. **Rules:** the logic, as plain sentences or a table, exact enough to become tests. These become `domain/`.
5. **When it goes wrong:** each failure, what is said, what is kept.
6. **Already there / new:** what today's code does already (file and function) and what must be written.
7. **Mockup only:** what the mockup fakes or gets wrong and must not be copied. Open questions.
