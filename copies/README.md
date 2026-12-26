# A database is lost

Take a breath. The copies lie outside the clusters, and for seven days the store lets nobody delete or change one. The apps that do not need this database go on.

**One command takes all copies away: `./down --with-data`. Never type it on such a day.**

**Type this first,** on the machine, in the folder of this repository. It changes nothing:

```sh
copies/back
```

You see every database that has copies, and one word for each:

| It says | What it means | What you do |
|---|---|---|
| `lives` | it answers, and it is the one that the copies come from | nothing |
| `SILENT` | it does not answer, but its disk is there. **It is not lost** | find out why it does not start. Nobody takes its disk away because of a guess |
| `LOST` | neither the database nor its disk is there | the line behind it, see below |
| `NEW` | it was lost, and an empty one has taken its place already. For an app that takes less than a minute | the same |
| `begins` | an empty one is just starting there | ask again in a minute |
| `away` | the whole place was taken away, with the app or by hand | nothing, or call Platform |

Then type the line that stands behind the word, such as `copies/back platform pave pave-db`. It says **what comes back, from which minute on everything is lost,** and how to begin. Still nothing has changed. When you have read it, add `now`:

```sh
copies/back platform pave pave-db now
```

Is there a new one in its place? Then look at what is in it, because that is lost in turn. If nobody needs it: `now instead`.

## What you lose

What was written in the last minutes: changes leave the database after four minutes at the latest, so it is five at most. Nothing older is missing. Had the copies stopped before that day, it is everything since then: an alarm says so after a quarter of an hour. The command names the minute in both cases.

**Was it the database of the sign-in?** Then whoever was put out in the lost minutes is in again. Put them out once more.

## What it does, and how long it takes

About a minute for a small database, and then it answers under its old name. Nobody has to point an app to another place.

1. It holds the place free, so that no empty database can take it.
2. It takes away what stands there: an empty new one, or an object without a disk.
3. It brings the last whole copy back and plays every change after it.
4. It says what is in it now, and makes a new whole copy.

## What it never does

- **It never writes over a database that lives,** and it never takes a disk away that belongs to the lost one. It compares the number that each database gets at birth with the one in the copies.
- **It never lets a new, empty database write its copies beside the old ones.** The program that sends them refuses that by itself: a place that is not empty belongs to somebody else. Only the one that came back may go on there, and its files carry the number of its next life. So the old ones stay as they are.
- **When the store or the cluster does not answer, it does nothing.** Silence is no proof that something is lost.

## `./down` and `./up`

`./up` looks at the copies before it makes a database of ours. Are there some? Then it brings them back, and never makes an empty one in their place. If that fails, `./up` stops there and says why.

A database of an app comes back in two steps, because OpenRiti makes the empty one: first `./up`, then `copies/back` for each line with `NEW`.

## Only something in it is wrong

The database lives, and somebody deleted the wrong rows? Then nothing is lost, and `copies/back` does nothing. Put the copy beside it, and fetch what is missing: `copies/try CLUSTER NAMESPACE DATABASE keep`.

Without `keep` the same command is the exercise: it brings the copy back beside the first one, counts, and takes it away again. Do it once a month for one database of each kind. In the database of an app nobody may type a command, us neither. So there it counts in the second one, and compares the size of both.

## The copies stop, or you want one now

A whole copy comes each night by itself. `copies/now CLUSTER NAMESPACE DATABASE` makes one at once: when the last one failed, or before something risky. The database goes on working. When changes no longer leave, an alarm calls somebody after a quarter of an hour: [the copies of a database stop](https://pavedroads.github.io/company-handbook/alarms/copies-stopped/).

## Seen, on 25 December 2026

| What we did | Until it answered | What was lost |
|---|---|---|
| A database in a room like that of an app, 225,647 rows: the object, the program and the disk gone in one moment. Seven seconds later an empty one stood in its place | 50 seconds | 4 seconds |
| The same, nearly four minutes after the last change had left, and everything around it gone too, as after `./down`. Brought back as `./up` does it | 38 seconds | 3 minutes 51 seconds |
| The same database once more: the program and the disk gone, only the object left | 38 seconds | nothing, no row had come since its last copy |

Each time the command had named the moment before it began, right to within two seconds.

The databases that people need were never lost. Their copies were brought back beside them, while they went on working:

| Whose copy | Until it answered | What was in it |
|---|---|---|
| `ledger` and `payments` in production | 50 and 51 seconds | 5 entries and 5 payments. The payments of the last three minutes had not left yet |
| the sign-in | 49 seconds | every table, with as many rows as the first one |
