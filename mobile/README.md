# KHCOLO Atten — phone app (staff and HR)

Expo SDK 58 / React Native 0.88 with Expo Router. Styled after the *Employee Attendance
Tracker* design: a big round **Clock In / Clock Out** button per session with a progress ring,
shift start/end card, last activities, a clock-in-area map and a **Confirm Clock Out** sheet.
It talks to the Laravel API in [`../backend`](../backend).

![Home, check-in map, history and profile](docs/screenshots/home-checkin-history-profile.png)
![Clock-out flow](docs/screenshots/clock-out-flow.png)

## What staff can do

- **Sign in** with company code, employee ID and password — or scan the invite QR from HR.
  Optional Face ID / fingerprint unlock; the session token lives in the Keychain / Keystore.
- **Clock in / out** per session (e.g. Morning 8–12, Afternoon 1–5). The map shows the work
  site's geofence, whether you're inside, distance and walking time, and when clock-in opens.
  Office / Remote / Field modes, selfie and site-QR scanning appear when the company uses them.
- **History** — month calendar coloured by status, monthly totals, day details.
- **Leave** — balance ring, All / Pending / History, request full day, morning, afternoon or
  hours, with an optional document photo and the approver shown before sending.
- **Fix punch** (missed attendance) with reason and optional photo, and **Overtime** requests.
- **Notifications** — push and in-app: decisions, reminders, announcements.
- **English / ខ្មែរ (Khmer)** — switch on the sign-in screen or Profile; Khmer uses the Kantumruy Pro font.
- **My Team** (supervisors) — who's in today and one-tap approve / reject with a note.

## HR mode (admins and supervisors)

The same app shows a fifth tab, **Manage**, to anyone whose role can see other people
(`staff.create`, `staff.manage`, `checkin.control` or `reports.department`):

- **Team today** — checked in out of expected, late / on leave / absent / not yet, who has not
  checked in, latest check-ins.
- **Approvals** — leave, missed punches and overtime waiting for you (the My Team screen).
- **Attendance** — everyone's day, step back day by day, filter by status.
- **Employees** — search, then a person's last 7 days, call / email, an **invite QR** that
  fills in their sign-in, and a password reset.
- **Announce** (admins) — a push message to everyone or chosen units, with a preview.

Supervisors only see the people in the units they head.

## Run it

```bash
npm install
```

```bash
npx expo start
```

The app expects the API at `EXPO_PUBLIC_API_URL` (default `http://localhost:8000/api/v1`,
or `http://10.0.2.2:8000/api/v1` on the Android emulator). Seed demo data in the backend with
`php artisan demo:seed`, then tap **Try the demo company** (staff `KH-0241`, supervisor `KH-0242`,
password `demo1234`). On a real phone, point `EXPO_PUBLIC_API_URL` at your computer's LAN IP.

Firebase push notifications and the OpenStreetMap attendance map need a **development build**:

```bash
npx expo run:android
```

```bash
npx expo run:ios
```

## Test Android on a Mac

Start an emulator from Android Studio's **Device Manager**, then run these commands from `mobile/`:

```bash
npm ci
export ANDROID_HOME="$HOME/Library/Android/sdk"
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
npx expo run:android
```

Expo generates the `android/` project, compiles the debug app, installs it on the emulator, and starts Metro. To reopen the Android project in Android Studio, select the generated `mobile/android` folder. On later runs with JavaScript-only changes, use `npx expo start --dev-client`.

The emulator reaches the Mac at `10.0.2.2`. With the Laravel server on port 8000, the app uses its default API URL. With the repository's Docker stack on port 8080, add `EXPO_PUBLIC_API_URL=http://10.0.2.2:8080/api/v1` to `mobile/.env` before starting Metro. Seed the demo company in that backend to test staff sign-in, then use the attendance screen to check location permissions and the clock-in flow.

### Build a standalone test APK locally

With `ANDROID_HOME` and `JAVA_HOME` set as above, run these commands from `mobile/`:

```bash
npx expo prebuild --platform android
cd android
EXPO_PUBLIC_API_URL=https://att-dev.khcolo.com/api/v1 ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -Pandroid.enableMinifyInReleaseBuilds=false
```

Share `android/app/build/outputs/apk/release/app-release.apk` with testers. This APK uses the generated Android test signing key, bundles the app code, and installs directly on ARM Android phones without Metro or an Expo account.

The test build disables R8 minification to preserve AndroidX WorkManager's reflective database initialization.

## Attendance map

The Android and iOS apps show OpenStreetMap using MapLibre, with work-site boundaries,
GPS accuracy, and the current position. The default tiles are from OpenStreetMap.
For a deployment with its own OpenStreetMap tile provider, set
EXPO_PUBLIC_OSM_TILE_URL to its HTTPS raster tile template with {z}/{x}/{y} placeholders.
The browser preview uses a schematic map.

## Firebase Cloud Messaging

1. Enable the Firebase Cloud Messaging API in your Firebase project. Register the Android
   package and iOS bundle ID that match the app build.
2. Set GOOGLE_SERVICES_JSON and GOOGLE_SERVICES_PLIST to the paths of the downloaded
   Android and iOS Firebase app configuration files. Use EAS file variables for cloud builds.
   For iOS, add an APNs authentication key to the Firebase project and enable Push
   Notifications on the app's Apple identifier and provisioning profile.
3. On the backend, set FCM_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS. Mount the service
   account JSON read-only for both the API and scheduler, with permission to send Firebase
   messages. Keep that JSON out of the mobile app and Git.
4. Rebuild the native app and sign in on a device. Send an announcement from HR and check
   delivery and navigation with the app in the foreground, background, and closed.

## Configuration

| Variable | Used | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | runtime | API base URL ending in `/api/v1` |
| `EXPO_PUBLIC_DEMO_COMPANY` | runtime | Company code for “Try the demo company” |
| `EXPO_PUBLIC_REQUIRE_BIOMETRIC_PUNCH` | runtime | `false` turns off Face ID / fingerprint before punches |
| `EXPO_PUBLIC_BRAND_NAME` | runtime | Name on the sign-in screen |
| `EAS_PROJECT_ID` | build | Optional EAS build project ID |
| `GOOGLE_SERVICES_JSON` / `GOOGLE_SERVICES_PLIST` | build | Paths to the Android and iOS Firebase app configuration files |
| `EXPO_PUBLIC_OSM_TILE_URL` | runtime | Optional OpenStreetMap raster tile template |
| `APP_NAME`, `ANDROID_PACKAGE`, `IOS_BUNDLE_ID` | build | App name and identifiers |

`EXPO_PUBLIC_*` values are embedded in the app bundle — never put secrets in them.

## Check-in rules (enforced by the server)

The company chooses GPS, office Wi-Fi/IP, either, both, or a site QR code. GPS fixes are
rejected when they are older than 2 minutes, less accurate than the company limit, or flagged
as mocked. Each session has a check-in window, a late grace period and a check-out window;
outside a window the app shows when it opens. The app shows the same reasoning on the map,
but the server's answer is final.

## Project layout

```
src/app/                    screens (Expo Router)
  sign-in, unlock, scan     signed-out screens and the QR scanner
  (app)/(tabs)/             Home, Manage (HR only), Notifications, History, Profile
  (app)/check-in            map + clock in/out
  (app)/leave, missed, overtime, team, password
  (app)/hr/                 attendance by day, employees, employee profile, announcements
src/components/             ClockButton, map, pickers, HR rows, UI kit
src/lib/api/                API client (tokens, refresh), types, React Query hooks
src/lib/auth/               session, biometric lock
src/lib/push.ts             push registration
src/lib/dialog.tsx          alerts / confirmations that also work in the browser
src/lib/geo/, location/     geofence maths, live GPS
```

## Checks

```bash
npx tsc --noEmit
```

```bash
npx expo lint
```

```bash
npx jest
```
