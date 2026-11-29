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

It talks to helm's machine interface, `cfg`
([heimdall-helm `.docs/cli.md`](https://github.com/heimdall-suite/heimdall-helm/blob/main/.docs/cli.md#machine-interface-cfg)),
protocol version 1.

## Design

- **Validation lives in the firmware.** The UI renders the kinds, ranges,
  units and choices the board reports, and shows the board's `status`/`code`
  for every write. No limits are duplicated here, so new params show up
  without a configurator update.
- **Writes are explicit** (a "Write to board" button), because every write
  erases a flash page on the board.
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

## Layout

| Path | What |
|---|---|
| `src/lib/` | Framework-free core: `cfg.ts` (protocol client), `serial.ts` (Web Serial), `model.ts` (grouping, drafts, write ordering), `i18n.ts` |
| `src/hooks/useBoard.ts` | Connect, load, write, reboot/reconnect |
| `src/components/` | Screens; `ui/` holds the copied shadcn components |
| `src/i18n/` | `en.ts`, `sv.ts` |
| `test/` | `node:test` suites against a simulated board (`sim.ts`) built from fixtures captured off a real matek_h743 |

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

CI runs typecheck, tests and build on every PR, and deploys `main` to GitHub
Pages.

## Roadmap

1. **v1, param editor** (this).
2. Live views: RX channels, output values, GPS, link and system stats, over
   `cfg stream` ([heimdall-helm#71](https://github.com/heimdall-suite/heimdall-helm/issues/71)).
3. Firmware flashing from the browser (WebUSB DFU on matek_h743).
4. Web Bluetooth for `heimdall-module`.
