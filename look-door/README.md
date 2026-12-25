# look-door

Somebody may look inside a running app for an hour, after somebody else agreed ([how it feels](https://pavedroads.github.io/handbook/do/look-inside-production/)). The platform cluster can't open anything in production, and that stays so. This small program stands in the cluster of the apps instead, one in `nonprod` and one in `production`, and fetches such orders from Pave. Nobody can call it.

Every second it asks Pave: who may look where? Then, for each look:

1. **It checks the permit itself**, with the public key of the approval machine: this app, this place, this person, this record, our tool, and an end within the hour. In production somebody else has to have agreed. Pave carries the permit and can't write one.
2. **It starts exactly our tool** (`look/`) beside one copy of the app that answers. The last check of the cluster asks the same questions again.
3. **It hangs on to the tool** (`attach`), sends in the words that Pave has written into the record, and brings the lines back. What goes to a terminal is plain text: no code that moves a cursor, no sign that turns words round.
4. **It ends the look**: at its time, at the word `end`, when Pave takes it back, and when Pave is silent for a minute. The tool has a clock of its own, so a look also ends when this program is gone.

**What it may do** (`programs/look-door.yaml`): find a cell and its copies, add this one tool to a copy, and hang on to it. It can't start a command in an app (`exec`), read a secret, or read the lines of an app. A rule of the cluster holds it to the cells of apps, to this one image and to names like `look-1798170000`.

**What it does not do:** it doesn't change the password of the database afterwards. The tool shows no password and can't open a database, so nobody has learned one.

Try it: `npm ci && npm test`. The tests run the real tool beside a small app.
