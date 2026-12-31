# heimdall-configurator

A browser-based configurator for Heimdall Suite devices: a PWA on GitHub
Pages, so there's no native app and no driver to install.

**Use it:** https://heimdall-suite.github.io/heimdall-configurator/ (Chrome
or Edge on a desktop computer). Plug the board in over USB, press Connect and
pick its port.

## Status

**v1, param editor for heimdall-helm** (#1): connect over USB (Web Serial),
show the board's identity, edit its settings and write them, with the board's
own accept/reject reason per field, and a reboot when a setting needs one.
English and Swedish.

**Pages with live data** (#4, in progress): one page per area (Receiver,
Outputs, Failsafe, Telemetry, Other), one per function (Pitch: inputs,
outputs with a response preview, PID; Failsafe has every output's
`out<N>.fs`/`fs_value` in one table and a live test: turn the
transmitter off and watch the outputs), and one per sensor (GPS,
Compass, IMU, Barometer), each with its settings and, beside or below
them, what the board reports live for that area: receiver channels,
output pulses, and telemetry/diagnostics cards (battery, GPS, temperatures,
...) built from the board's own field catalogue. The IMU page has an
artificial horizon from the attitude estimator (helm#49), next to the IMU
settings, with the `att.*` settings below, and a Calibrate button where the
firmware offers it (`cfg imu calibrate`, heimdall-helm#135). The live parts need firmware
that can stream
([heimdall-helm#71](https://github.com/heimdall-suite/heimdall-helm/issues/71),
not written yet), so for now they run against the simulated board.

It talks to helm's machine interface, `cfg`
([heimdall-helm `.docs/cli.md`](https://github.com/heimdall-suite/heimdall-helm/blob/main/.docs/cli.md#machine-interface-cfg)),
protocol version 2 (set, then save:
[heimdall-helm#149](https://github.com/heimdall-suite/heimdall-helm/issues/149)).
Boards on protocol 1 firmware are refused; update their firmware.

## Design

- **Validation lives in the firmware.** The UI renders the kinds, ranges,
  units and choices the board reports, and shows the board's `status`/`code`
  for every write. No limits are duplicated here, so new params show up
  without a configurator update. Live values work the same way: `cfg fields`
  lists each value's group, unit and decimals, and the pages lay out whatever
  the board lists: a group named like a settings group (`gps`) goes on that
  page, the rest on Telemetry. Only the page on screen streams.
- **Apply, then Save.** Apply sends the form's edits (`cfg set`): the board
  uses them at once but keeps them only in RAM. Save (`cfg save`) writes every
  pending change to flash, also ones made from a radio or the CLI; Discard
  (`cfg revert`) drops them. The board reports `unsaved` in its replies, and
  refuses to reboot while anything is unsaved, so Reboot saves first.
- **i18n by code.** The board sends English names and short codes (`range`,
  `port_claimed`, ...); the UI translates them. Catalogs are in `src/i18n/`;
  the compiler makes every locale define every English key.
- **Few dependencies, on purpose.** Runtime: React plus three small helpers
  that shadcn/ui needs (`class-variance-authority`, `clsx`, `tailwind-merge`).
  shadcn components are copied into `src/components/ui/`, using native
  `<select>`/checkbox instead of Radix. No i18n library, no PWA plugin (the
  service worker is `public/sw.js`), no test framework (Node's built-in runner
  runs the TypeScript directly). Versions are pinned; Dependabot opens one
  grouped PR a month.

## Boards on a bench server

Boards can also sit on a Raspberry Pi and be reached over the network: enter
its address on the start page and pick the board. The browser remembers both;
no address is built in. The server side is:

- `ser2net`, one TCP port per board's CLI;
- `websockify` in front of it, with a token file naming the boards `matek`,
  `nexus` and `naze` (the page connects to `<address>?token=<name>`);
- a reverse proxy with a certificate the browser trusts, since an https page
  can only open `wss://`. A plain `ws://` address works from `npm run dev`.

The CLI has no password. Keep the bridge on your own network, and have the
proxy check `Origin`, so other web sites can't reach the boards through your
browser.

## Layout

| Path | What |
|---|---|
| `src/lib/` | Framework-free core: `cfg.ts` (protocol client), `serial.ts` (Web Serial), `websocket.ts` and `bench.ts` (boards on a bench server), `model.ts` (grouping, drafts, write ordering), `live.ts` (stream session, live formatting), `pages.ts` (what goes on which page; function pages from `out<N>.src` functions), `i18n.ts` |
| `src/hooks/` | `useBoard.ts`: connect, load, write, reboot/reconnect. `useLive.ts`: stream what the page on screen shows |
| `src/components/` | Screens; `ui/` holds the copied shadcn components |
| `src/dev/` | The simulated board (`sim.ts`), used by the tests and by `npm run dev`; `extraParams.ts` brings the old capture up to current helm (plus the PID gains proposed for helm#50); not in the production build |
| `src/i18n/` | `en.ts`, `sv.ts` |
| `test/` | `node:test` suites against the simulated board, loaded with fixtures captured off a real matek_h743 |

## Develop

Needs Node 24+.

```sh
npm ci
npm run dev        # http://localhost:5173, Web Serial works on localhost
npm test
npm run build      # typecheck + production build into dist/
```

In VS Code, open this folder and press F5: it starts the dev server, opens
Chrome (or Edge, pick it under Run and Debug) and stops the server afterwards.

No board at hand? In dev, **Simulated board** in the header connects to a
simulated helm with live data (sweeping sticks, a GPS that gets its fix after
a few seconds, a failed baro chip, and now and then failsafe and a lost
link). `?sim` in the URL connects at load, and `?sim=live` also opens
Telemetry.

CI runs typecheck, tests and build on every PR, and deploys `main` to GitHub
Pages.

## Roadmap

1. **v1, param editor** (done).
2. **Live page** (#4): receiver channels, output pulses, telemetry and
   diagnostics over `cfg stream` ([heimdall-helm#71](https://github.com/heimdall-suite/heimdall-helm/issues/71)).
   Built against the simulator; waiting on the firmware.
3. Firmware flashing from the browser (WebUSB DFU on matek_h743).
4. Web Bluetooth for `heimdall-module`.
