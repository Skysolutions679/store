# Capacitor mobile wrapper

The checked-in config targets `www/`, a generated allowlist-only web bundle. Do
not set `webDir` to the repository root: that could package backend code and
local database files into the native app.

## Install and create platforms

```bash
npm install
npm install --save-dev @capacitor/cli @capacitor/android @capacitor/ios
npm run cap:add:android
npm run cap:add:ios
```

Run the iOS command on macOS with Xcode installed. Platform creation is a
one-time step; afterwards use `npm run cap:sync` after web/native changes, then
open the generated project in Android Studio or Xcode to build and sign.

## API configuration

The app needs an HTTPS-reachable self-hosted API when syncing from a device.
Set `OTARAFILES_API_BASE` before generating the web bundle, for example:

```powershell
$env:OTARAFILES_API_BASE = "https://inventory.example.com/api"
npm run cap:sync
```

The API hostname must be reachable from the device. Do not use `localhost` for
a deployed phone. The web app stores inventory locally in IndexedDB; queued
mutations sync after connectivity returns and the user has a server account.
Native SQLite, native background execution, camera/barcode plugins, push
notifications and signed app-store releases are not configured yet.
