# Vizor's own CPU and memory use

Vizor runs all day next to games, so its own cost matters. This page has the measured numbers, before and after
the changes of the `light` branch, and how to measure them again.

## How it was measured

`node scripts/perf-probe.mjs` (after `pnpm build:app`). For each state it starts ONE safe-mode app from the build
with a throwaway data folder, the fake mic engine and the e2e fixtures (nothing on the PC is changed; the mic and
voice engines are not started), waits 20 s after the window has loaded, then measures for 120 s:

- **Job object**: the dev server is put in a Windows job right after it starts, before Electron starts, so every
  process the app ever starts is in it. The job's accounting keeps the CPU time of processes that have already
  ended, which is the only way to see the cost of programs that run for a fraction of a second (ping.exe,
  nvidia-smi, PowerShell). "Processes started / min" counts every process, console hosts included.
- **Process tree**: every 2 s, the working set, private bytes and CPU time of every process under the Electron
  main process (main, renderers, GPU, utility, overlay window, and helper programs that keep running such as
  typeperf). Memory figures are the sum of the tree, averaged over the samples.
- **Spawn log**: through the main process's inspector (loopback only, this run only),
  `ChildProcess.prototype.spawn` and the child_process sync calls are wrapped to log every program the app starts.
- `app.getAppMetrics()` per Electron process type, for the breakdown below.

States: **dashboard** (window open on the Dashboard), **tray** (window closed to the tray, as the close button
does), **game** (a dummy game, a copy of PING.EXE named like the demo profile's exe, is running and the stats
overlay is shown; the window is in the tray).

Machine: 12 logical cores, NVIDIA GPU (nvidia-smi present), no LibreHardwareMonitor. Six other agents were busy on
the same PC, so expect a few percent of noise; CPU times are per process and are not affected by the others.
"% of one core" = 100 % is one core busy; "% of PC" divides by the 12 cores (what Task Manager shows).

## Results (2 minutes per state)

| State | Run | Working set MB | Private MB | CPU, every process incl. short-lived: % of one core (% of PC) | CPU, long-lived processes avg / peak, % of one core | Processes started / min | Programs started by the app / min |
| --- | --- | --- | --- | --- | --- | --- | --- |
| dashboard | before | 360 | 304 | **36.6 % (3.0 %)** | 7.3 % / 95 % | 482 | 241.5 |
| dashboard | after | 352 | 312 | **10.7 % (0.9 %)** | 3.7 % / 91 % | 3.5 | 1.5 |
| tray | before | 356 | 297 | **39.9 % (3.3 %)** | 7.7 % / 72 % | 482 | 241.5 |
| tray | after | 365 | 290 | **8.2 % (0.7 %)** | 1.6 % / 72 % | 3.5 | 1.5 |
| game + overlay | before | 529 | 371 | **74.2 % (6.2 %)** | 18.5 % / 102 % | 607 | 304 |
| game + overlay | after | 569 | 386 | **22.4 % (1.9 %)** | 8.4 % / 96 % | 13.5 | 6.5 |

The remaining dashboard and tray cost in the window is mostly three one-off PowerShell reads of the start-up health
checks (disk reliability, event log counts, battery; about 1 s of CPU each) that happen 20-40 s after the start and
so fall inside the measured window. In a longer idle period the steady cost is lower. The peaks are those
PowerShell starts.

Memory did not change in a meaningful way (within the noise of a busy PC; the game state now keeps one nvidia-smi,
about 13 MB, running while the overlay is shown). Breakdown from `app.getAppMetrics()` (after, tray): main process
99 MB, GPU process 91 MB, network service 50 MB, the hidden window's renderer 69 MB.

### What started all those processes (before)

| Program | Per minute | Why |
| --- | --- | --- |
| ping.exe (+ conhost.exe) | 240 (+240) | the live ping: one ping.exe per target per second (4 targets), in every state, also with the window in the tray (the Dashboard stays mounted) |
| nvidia-smi.exe (+ conhost.exe) | 58 (+58) | the overlay's GPU load, temperature and clocks, a new nvidia-smi every second |
| PowerShell `[bool](Get-CimInstance ... LibreHardwareMonitor)` | 2 | the overlay checks every 30 s whether LibreHardwareMonitor is running (about 1 s of CPU each) |
| typeperf `GPU Engine` | 2 | the lag detective restarts it every 30 s on purpose (new programs get a column) |
| powercfg /getactivescheme | 1 | the throttle check |

A bare PowerShell start costs about 0.8-1.0 s of CPU on this PC, a ping.exe about 35 ms, an nvidia-smi about 70 ms
(each plus its console host).

## What was changed

1. **The live ping is in-process** (`src/main/network/icmp-win.ts`, `ping.ts`). An IPv4 target is pinged with
   Windows' ICMP API (`IcmpSendEcho2`, asynchronous with an event checked every 10 ms), the same 32-byte echo with the
   same timeout as ping.exe; the round-trip time comes from Windows' reply, so the reading is unchanged, and the
   rate is unchanged (once a second per target). A name is resolved the way ping.exe does (the system's first
   address); a name whose first address is IPv6 still uses ping.exe. A lost echo, an unreachable reply and a name
   that does not resolve are lost samples, as before. Effect: about 480 processes a minute fewer in every state where
   the ping runs (window open, overlay shown, game running).
2. **The Dashboard and Network pages stop watching the ping while the window is hidden** (`hooks.ts`
   `useNetworkSamples`, on `visibilitychange`). They watch again, with the kept history, when the window is shown.
   The overlay now subscribes to the ping itself while it is shown (`app.ts`); before, its Ping row only stayed live
   by accident when the window was open on a page that pinged. The lag detective keeps its own subscription during a
   game, so the game state keeps its once-a-second ping.
3. **One nvidia-smi in its loop mode** (`src/main/overlay/nvidia-stream.ts`, `-lms 1000`) while the overlay reads,
   instead of a new nvidia-smi every second. A read gives the newest line (at most about a second old, the overlay's
   own rate). It is ended with the other counter programs when the overlay is hidden; a stall (no line for 4 s) or an
   exit is reported in words and the next read starts a new one.

Not changed, and why:
- The 30 s LibreHardwareMonitor check (PowerShell, about 3 % of one core during a game here) and, on a PC that runs
  LibreHardwareMonitor, the temperature read every 5 s (also a PowerShell start, so about 20 % of one core): both
  should move to one long-running PowerShell or a native WMI read. Not done here because it could not be measured on
  this PC (no LibreHardwareMonitor) and the change is larger.
- The typeperf restarts of the lag detective: on purpose, so a program that starts later gets a column.
- No timers were found running for hidden windows in the main process: the quick panel and soundboard overlay poll
  only while shown, the mixer and OBS only while they have work, the status update is event-driven. No overlay or
  panel window is created before it is needed (the tray state has 4 Electron processes: main, GPU, network service,
  the main window). The main window keeps Electron's default background throttling.

## Debug line

Settings (Debug details on) shows "Vizor uses X MB memory, Y% CPU (last minute)", from `app.getAppMetrics()`:
the working set of all of Vizor's Electron processes and their CPU time over about the last minute, as a share of the
whole PC. Helper programs are not in it. The main process takes a sample only when the line asks (every 10 s while
the window can be seen); see `src/main/self-usage.ts` and `src/shared/self-usage.ts`.

## Measure again

```
pnpm build:app
node scripts/perf-probe.mjs --label after --out after.json        # all three states, 2 min each
node scripts/perf-probe.mjs --states game --seconds 60             # one state, shorter
```
