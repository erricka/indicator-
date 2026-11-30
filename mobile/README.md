# KHCOLO Atten — React Native attendance app (Milestone 3)

iOS and Android staff attendance app built with Expo (SDK 58) and React Native 0.88.
Staff sign in with their employee ID, then check in and out with GPS on Google Maps.
Office check-ins are accepted only inside an allowed area; remote and field check-ins
still need a genuine GPS fix. Face ID or fingerprint confirms who is checking in.

The UI follows the team's design (`Attendance_App_UI_1.pdf`: sign-in, home, check-in,
history, monthly report), which builds on the
[Smart Attendance App Design](https://dribbble.com/shots/24893167-Smart-Attendance-App-Design) shot.

| Sign in | Home | Check in | Checked in | Outside the zone |
| --- | --- | --- | --- | --- |
| ![](docs/screenshots/1-sign-in.jpg) | ![](docs/screenshots/2-home.jpg) | ![](docs/screenshots/3-check-in.jpg) | ![](docs/screenshots/4-checked-in.jpg) | ![](docs/screenshots/5-outside-zone.jpg) |

| Remote work | History | Monthly report | Request leave | Profile |
| --- | --- | --- | --- | --- |
| ![](docs/screenshots/6-remote.jpg) | ![](docs/screenshots/7-history.jpg) | ![](docs/screenshots/8-report.jpg) | ![](docs/screenshots/9-request-leave.jpg) | ![](docs/screenshots/10-profile.jpg) |

<sub>Screenshots are from the web preview. It draws the map with SVG and has no Face ID, so the
tile reads "Identity · Signed in". On iOS and Android the map is Google Maps and the tile
reads "Face ID · Verified".</sub>

## Milestone checklist

| Sub-task | Where |
| --- | --- |
| Setup React Native project | Expo SDK 58, Expo Router, TypeScript (strict), Jest, ESLint, Expo build profiles (`eas.json`) |
| iOS & Android authentication | `src/app/sign-in.tsx`, `src/lib/auth`: sign-in by employee ID or email. "Remember me" keeps the token in Keychain / Keystore. Optional Face ID / fingerprint unlock, with re-lock after 60 s in the background. "Forgot password?" and "Contact HR" email HR |
| Staff profile & attendance screen | `(tabs)/index.tsx` (overview), `history.tsx` (week strip, monthly Present / Late / Absent, punches by date), `report.tsx` (attendance %, weekly hours, leave), `profile.tsx` |
| Check-in / Check-out | `src/app/(app)/check-in.tsx`: Office / Remote / Field, check in, break, check out. Statuses: on time, late, early leave, overtime |
| Require GPS location for check-in | `src/lib/location/useLiveLocation.ts`: foreground permission flow, GPS-off handling, a live position for the map, and a fresh high-accuracy reading for every punch |
| Integrate Google Maps API | `src/components/attendance/AttendanceMap.tsx`: `react-native-maps` with `PROVIDER_GOOGLE` and a custom style, showing the geofence circles / polygons and the live position with its accuracy halo. Also a Google Maps directions link, and street addresses for remote work |
| Validate staff location / allowed area | `src/lib/geo/geofence.ts`: circle and polygon areas, distance to the boundary, GPS-accuracy limit, mock-location rejection, rules per work mode. The demo backend runs the same checks on the "server" side |

Also from the design:
- Face ID / fingerprint confirmation before each punch.
- Monthly report with CSV export.
- Leave balance and leave requests.

## Run it

```bash
npm install
```

```bash
npx expo start
```

With no backend configured, the app runs in **demo mode**: a backend that runs on the device and
keeps its data in AsyncStorage, with six weeks of seeded history. Sign in with `KH-0241` /
`demo1234`, or tap **Use demo** on the sign-in screen.

The demo office is in a fixed place (Phnom Penh by default), so you will probably be outside it.
On the Check in screen, tap **Demo: move office here** to move it to you, or pick **Remote**.

### Which build to use

- **Expo Go** is enough for a quick look. Android shows Google Maps. iOS shows Apple Maps,
  because Expo Go cannot load the Google Maps SDK for iOS.
- A **development build** gives Google Maps on both platforms, plus Face ID with the app's own
  permission text. It needs the API keys below:

```bash
npx expo run:android
```

```bash
npx expo run:ios
```

  Or build in the cloud:

```bash
npx eas-cli@latest build --profile development --platform all
```

## Google Maps setup

1. In Google Cloud, enable **Maps SDK for Android** and **Maps SDK for iOS**.
2. Create two API keys. Restrict the Android key to your package name plus SHA-1 fingerprint,
   and the iOS key to your bundle ID.
3. Copy `.env.example` to `.env` and set `GOOGLE_MAPS_ANDROID_API_KEY`, `GOOGLE_MAPS_IOS_API_KEY`,
   `ANDROID_PACKAGE` and `IOS_BUNDLE_ID`. For cloud builds, set the same names with
   `npx eas-cli@latest env:create`.
4. Rebuild the native app. The keys are compiled into the binary by the `react-native-maps`
   config plugin (`app.config.ts`).

If a key is missing, the app degrades instead of crashing:

- iOS falls back to Apple Maps.
- Android shows a drawn map with a notice, because the Google Maps SDK will not start without a key.

## Configuration

| Variable | Used | Purpose |
| --- | --- | --- |
| `GOOGLE_MAPS_ANDROID_API_KEY` / `GOOGLE_MAPS_IOS_API_KEY` | build | Google Maps SDK keys |
| `APP_NAME` | build | Name under the app icon (default `KHCOLO Atten`) |
| `ANDROID_PACKAGE` / `IOS_BUNDLE_ID` | build | App identifiers (default `com.example.smartattendance`) |
| `EXPO_PUBLIC_API_URL` | runtime | Attendance REST API base URL. Empty means demo mode |
| `EXPO_PUBLIC_MAX_GPS_ACCURACY_M` | runtime | Largest accepted GPS accuracy radius (default 50 m) |
| `EXPO_PUBLIC_REQUIRE_BIOMETRIC_PUNCH` | runtime | `false` turns off Face ID / fingerprint before punches |
| `EXPO_PUBLIC_BRAND_NAME` | runtime | Name on the sign-in screen |
| `EXPO_PUBLIC_HR_EMAIL` | runtime | Where "Forgot password?" and "Contact HR" send email |
| `EXPO_PUBLIC_DEMO_OFFICE_LAT` / `_LNG` | runtime | Starting location of the demo office |

`EXPO_PUBLIC_*` values are embedded in the app bundle, so never put secrets in them.

## Check-in rules

| Mode | Location needed |
| --- | --- |
| Office | Inside an allowed area (circle or polygon) |
| Remote / Field | Anywhere; the position is recorded |

Every mode also requires:

- The mode is allowed for the staff member (`allowedModes`).
- The OS does not flag the position as mocked.
- The GPS accuracy radius is no larger than `EXPO_PUBLIC_MAX_GPS_ACCURACY_M`.
- Backend only: the reading is less than 2 minutes old, so an old position cannot be replayed.

The map uses a live position, but each punch takes a new high-accuracy reading. When the device
has Face ID or a fingerprint enrolled, the app asks for it first; the verification is valid for
2 minutes.

Timing rules:

| Event | Rule |
| --- | --- |
| Check-in | On time up to the grace period after shift start, late after |
| Check-out | Every minute after shift end counts as overtime; before the end is an early leave |
| Break | "Too early" if it starts before the break window |

> **A production backend must repeat these checks.** Anything on a phone can be tampered with.
> The app's own verdict, and its `verification` flag, are only for the user experience.

## Backend API contract

Set `EXPO_PUBLIC_API_URL` and implement these endpoints (`src/lib/api/httpApi.ts`). Types are
in `src/lib/api/types.ts`.

| Method & path | Body | Returns |
| --- | --- | --- |
| `POST /auth/login` | `{ login, password }` (`login` is employee ID or email) | `{ token, user: StaffProfile }` |
| `POST /auth/logout` | – | – |
| `GET /me` | – | `StaffProfile` (shift, allowed areas, allowed modes, leave balances) |
| `GET /attendance?from=YYYY-MM-DD&to=YYYY-MM-DD` | – | `AttendanceDay[]` (days on leave carry `leave`) |
| `POST /attendance/check-in` | `{ location, mode, verification }` | `AttendanceDay` |
| `POST /attendance/check-out` | `{ location, mode, verification }` | `AttendanceDay` |
| `POST /attendance/break/start` | – | `AttendanceDay` |
| `POST /attendance/break/end` | – | `AttendanceDay` |
| `GET /leave/requests` | – | `LeaveRequest[]` |
| `POST /leave/requests` | `{ type, from, to, reason? }` | `LeaveRequest` (`pending`) |

- Authenticated calls send `Authorization: Bearer <token>`.
- Errors are `{ "code": "...", "message": "..." }`, using the codes in `ApiErrorCode`
  (`OUTSIDE_AREA`, `LOW_ACCURACY`, `MOCK_LOCATION`, `MODE_NOT_ALLOWED`, `INSUFFICIENT_LEAVE`, …).
- A `401` signs the user out.

`src/lib/api/mock/mockApi.ts` is a working reference implementation of these rules.

## Project layout

```
app.config.ts                    native config: name, permissions, Google Maps keys, plugins
src/app/                         screens (Expo Router)
  _layout.tsx                    fonts + auth-gated stack: sign-in | unlock | (app)
  sign-in.tsx, unlock.tsx
  (app)/_layout.tsx              signed-in stack + attendance data provider
  (app)/check-in.tsx             full-screen map check-in / check-out / breaks
  (app)/(tabs)/index.tsx         home overview
  (app)/(tabs)/history.tsx       attendance history
  (app)/(tabs)/report.tsx        monthly report, leave, CSV export
  (app)/(tabs)/profile.tsx       staff profile and settings
src/components/                  UI kit, map, cards, charts, floating tab bar
src/lib/api/                     types, REST client, on-device demo backend
src/lib/auth/                    session, remember-me, biometrics
src/lib/attendance/              attendance rules, monthly report, state provider
src/lib/geo/geofence.ts          distance, circle and polygon checks, per-mode policy
src/lib/location/                GPS permission and tracking, address lookup
src/lib/export/                  CSV share (native share sheet, browser download on web)
```

## Checks

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npx expo-doctor
```

There are 57 tests. They cover the geofence maths and per-mode policy, the attendance rules, the
monthly report and CSV, and the demo backend (auth, punches, work modes, leave requests).

## Not included yet

- **QR-code check-in.** The Dribbble shot shows one; it would add `expo-camera` as a further factor.
- **Night shifts.** A shift that crosses midnight is not handled: punches belong to the calendar
  day of the check-in.
- **Background location.** None by design. Location is read only while the check-in screen is open.
- **Leave approval.** The app only creates requests; approving them is a backend or HR-tool job.
- **Web.** The web build exists for previews only. It keeps its session in `localStorage`.
