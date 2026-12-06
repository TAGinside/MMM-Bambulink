# Changelog

All notable changes to MMM-Bambulink are listed here.

## [0.5.0] - 2026-12-06

### Security

- The module helper now reads the printer IP address, Access Code and serial number from `config.js` on the Raspberry Pi. The browser only sends the module configuration as written in `config.js`, which the helper uses to find the matching entry; a configuration that matches no entry is refused. A device on the local network can no longer make the helper connect to another address with your Access Code.
- One MQTT connection per printer, shared by every screen: opening the mirror on another screen no longer restarts the connection, and a client can no longer open connections in a loop.
- The browser only receives a short status code (`UNREACHABLE`, `AUTH_FAILED`…) instead of the raw error text (addresses, ports, system messages). The details stay in the MagicMirror² logs.
- README: new "Security" section, and the configuration example keeps the Access Code in `config/config.env` (`${SECRET_…}`).

### Changed

- **MagicMirror² 2.37.0 or later is required** (`requiresVersion`, in the module and its helper).
- Texts are translated: English and French, following the `language` of `config.js` (English for other languages).
- The display is only redrawn when a displayed value changes or when the graph gets a new point, and never while the module is hidden.
- Connection state changes are drawn without the 300 ms fade (a fade could put back an old "connecting…" screen).
- The helper logs through the MagicMirror² logger (`Log`), so errors show as errors and follow `logLevel`.
- The module code is wrapped in a function: its constants are no longer global and cannot clash with another module.
- `package.json`: lowercase package name, `"type": "commonjs"`, keywords fixed. `package-lock.json` is now versioned (mqtt 5.17.0).

## Earlier versions

See the git tags and commit history (v0.4.2 and before).
