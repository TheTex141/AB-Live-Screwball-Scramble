# AB LIVE — Screwball Scramble Controller

A live leaderboard controller for Screwball Scramble, in the AB LIVE design. It replaces the `Screwball_Scramble_Controller.xlsx` spreadsheet and serves a **live JSON feed that vMix reads as a Data Source**.

![Controller](docs/screenshot.png)

## Online: scramble.thetex.uk

The controller is a web page on GitHub Pages. Anyone with the link can run the show from any browser, and every open copy stays in sync. Live data is kept in a Firebase Realtime Database (in the AB Live Timesheets Firebase project), which is also where vMix reads the feed:

```
https://ab-live-timesheets-default-rtdb.europe-west1.firebasedatabase.app/scramble/output.json   ← vMix (flat rows, see columns below)
https://ab-live-timesheets-default-rtdb.europe-west1.firebasedatabase.app/scramble/data.json     ← nested JSON for overlays / Companion
```

The exact URLs are listed on the page's **vMix** tab.

**One-time setup**
1. **Firebase:** open the *AB Live Timesheets* project → **Build → Realtime Database → Create database**. Pick **europe-west1 (Belgium)** and start in **locked mode**. On the **Rules** tab, paste in `database.rules.json` and **Publish**. The database URL is already set in `public/config.js`. *(Done 3 Dec 2026.)*
2. **DNS (GoDaddy, thetex.uk):** add a `CNAME` record with host `scramble` pointing to `thetex141.github.io`.
3. Every push to `main` redeploys the site (Actions → *Deploy site*).

The rules let anyone read or write the `scramble` branch of the database and nothing else, which matches the "anyone with the link" setup. The Timesheets data in Firestore isn't affected.

## Run it locally (offline fallback)

You need [Node.js](https://nodejs.org) 16 or newer. There is nothing to install: the app has no dependencies.

| Windows | Mac | Any |
|---|---|---|
| double-click `start.bat` | double-click `start.command` | `node server.js` |

The control panel opens at **http://localhost:8088**. In this mode the page uses the local server instead of Firebase, so it works with no internet connection. To use another port, run `PORT=9000 node server.js`.

Any phone, tablet or laptop on the same network can open `http://<this-pc-ip>:8088/` as a second controller. All controllers stay in sync.

## vMix

1. In vMix, go to **Settings → Data Sources → Add → JSON**.
2. Enter the URL `http://localhost:8088/output.json`. If vMix runs on a different PC from this server, use the LAN address shown in the console or on the vMix tab.
3. Keep the data path at the root array and set the refresh interval to 1 second.
4. In your GT title's **Data Source** bindings, bind each field to a column and row.

The server also writes the same JSON to `data/output.json` on every change, so vMix can read it as a local file if you prefer.

### Columns in `output.json`

The output is a fixed-length array (the larger of leaderboard rows and feed attempts; 10 by default), so empty slots clear in vMix. The leaderboard columns come first, in the order position, time, name, and are sorted fastest first. They're numbered (`1_`, `2_`, `3_`) because Firebase always returns fields in alphabetical order, and the numbers keep them first.

| Column | Rows | Meaning |
|---|---|---|
| `1_LB_POS` | 1…N | Position (`1st`, `2nd`…). Tied times share a position. DNF shows `-` |
| `2_LB_TIME` | 1…N | That player's best time, or `DNF` |
| `3_LB_NAME` | 1…N | Player name in that slot |
| `C_NAME` | 1 | Current player |
| `C_TIME` | 1…N | Current player's best attempts, fastest first (then DNFs). N is set in **Settings → Attempts in vMix feed** (default 5; 0 = every attempt) |
| `C_ATTEMPT` | 1…N | Which attempt number each of those was |
| `C_ATTEMPTS`, `C_LAST` | 1 | How many attempts they've had, and their most recent time |
| `C_BEST`, `C_POS` | 1 | Current player's best time and live position |
| `C_CLOCK`, `C_RUNNING` | 1 | Stopwatch text and `TRUE`/`FALSE` (updated at the vMix refresh rate) |
| `NEXT_NAME`, `TITLE` | 1 | Next player up and the event title |

`/data.json` gives the same information as nested JSON (current, next, leaderboard, clock) for HTML overlays, Companion and similar tools.

## Running a show

- Tick the **On** radio button to put a player on screen.
- **Space** starts and stops the clock. Every stop adds a new attempt. There's no limit: attempts keep being added until you press **Done** or **Next player**. The page and the feed show each player's best 5 (fastest first), and their best time counts on the leaderboard.
- **D** records a DNF, **R** resets the clock and **N** marks the current player done and moves to the next player.
- To add a time by hand, type it into the table's **Add time** box as `12.34`, `1:02.5` or `DNF`, then press Enter. You can edit any of the best times in place, or clear one to delete that attempt.
- Ranking puts the fastest valid time first, then DNFs. Each player's best attempt counts.
- **Settings** controls how many best attempts are shown (1–5), leaderboard rows, the time format and decimals, and whether the leaderboard lists only players with a result or everyone. Settings also has backup and restore.

State is saved to `data/state.json`, so a restart picks up where you left off.

## Changes from the spreadsheet

- The spreadsheet's `HELPER` column sorted N/A (0) and DNF above real times. The controller ranks the fastest time first, then DNF, then players with no result.
- Players can have any number of attempts. `C_TIME` rows 1–5 hold the current player's best five.
- The stopwatch and the attempt slots are new.

## Tests

```
node test/run.js
```
