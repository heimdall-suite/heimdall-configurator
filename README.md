# heimdall-configurator

A browser-based configurator for Heimdall Suite devices. It's a plain HTML/JS
PWA hosted on GitHub Pages: no native app, no driver, no build step.

## Status

Not started. The first target is **heimdall-helm** over USB (Web Serial).
It depends on helm's machine-readable CLI mode
([heimdall-helm#69](https://github.com/heimdall-suite/heimdall-helm/issues/69)).

## Design

- **Transport:** Web Serial (Chrome or Edge on desktop) to the device's USB
  CLI. Web Bluetooth for `heimdall-module` comes later.
- **Protocol:** the firmware's machine-readable mode (`param meta`, JSON-lines
  replies, `reboot`), not scraped human CLI output.
- **Validation lives in the firmware.** The UI renders the ranges, units and
  allowed values the board reports, and shows the board's own accept/reject
  reasons. Limits are never duplicated here.
- **No build step:** ES modules, with libraries from pinned CDN URLs only if
  needed. Works offline after the first load (service worker).

Prior art: aoa-boat-controller's `web-monitor/` (same stack, live telemetry
over Web Serial).

## Roadmap

1. **v1, param editor:** connect, show board identity, edit params grouped by
   prefix (outputs/trim, servo rate, input, telemetry, GPS/mag ports), and
   prompt for a reboot when a param only applies after one.
2. Live views: RX channels, pipeline output and telemetry.
3. Firmware flashing from the browser (WebUSB DFU on matek_h743).
