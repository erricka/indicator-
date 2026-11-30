# Smart Attendance — React Native app (Milestone 3)

iOS and Android staff attendance app built with Expo (SDK 58) and React Native 0.88.
Staff sign in, then check in and out with GPS. A check-in is accepted only inside an
allowed work area, which is shown on Google Maps. The UI follows the
[Smart Attendance App Design](https://dribbble.com/shots/24893167-Smart-Attendance-App-Design) shot.

| Sign in | Home | Check in | Checked in |
| --- | --- | --- | --- |
| ![](docs/screenshots/1-sign-in.jpg) | ![](docs/screenshots/2-home.jpg) | ![](docs/screenshots/3-check-in.jpg) | ![](docs/screenshots/4-checked-in.jpg) |

| Outside the area | History | Profile |
| --- | --- | --- |
| ![](docs/screenshots/5-outside-area.jpg) | ![](docs/screenshots/6-history.jpg) | ![](docs/screenshots/7-profile.jpg) |

<sub>Screenshots are from the web preview, which draws the geofence with SVG. On iOS and Android the map is Google Maps.</sub>

## Milestone checklist

| Sub-task | Where |
| --- | --- |
| Setup React Native project | Expo SDK 58, Expo Router, TypeScript (strict), Jest, ESLint, Expo build profiles (`eas.json`) |
| iOS & Android authentication | `src/lib/auth`: email/password sign-in, token in Keychain / Keystore (`expo-secure-store`), session restore, optional Face ID / Touch ID / fingerprint unlock with re-lock after 60 s in background, sign-out |
| Staff profile & attendance screen | `src/app/(tabs)/profile.tsx`, `index.tsx` (overview), `history.tsx` (week strip, daily summary, punch list) |
| Check-in / Check-out | `src/app/(tabs)/check-in.tsx`: check in, start/end break, check out; on time, late, early and overtime statuses |
| Require GPS location for check-in | `src/lib/location/useLiveLocation.ts`: foreground permission flow, GPS-off handling, live watch, and a fresh high-accuracy reading taken for every punch |
| Integrate Google Maps API | `src/components/attendance/AttendanceMap.tsx`: `react-native-maps` with `PROVIDER_GOOGLE`, a custom map style, geofence circles and polygons, live position with an accuracy halo; Google Maps directions link |
| Validate staff location / allowed area | `src/lib/geo/geofence.ts`: circle and polygon areas, distance to the boundary, GPS-accuracy limit, mock-location rejection. The demo backend runs the same checks on the "server" side |

## Run it

```bash
npm install
```

```bash
npx expo start
```

With no backend configured, the app runs in **demo mode**: a backend that runs on the device and
keeps its data in AsyncStorage, with three weeks of seeded history. Sign in with
`staff@demo.app` / `demo1234`, or tap **Use** on the sign-in screen.

The demo office is in a fixed place, so you will be outside it. On the Check in screen,
tap **Demo: move office here** to move it to where you are.

### Which build to use

- **Expo Go** works for a quick look. Android shows Google Maps. iOS shows Apple Maps,
  because Expo Go cannot load the Google Maps SDK for iOS.
- A **development build** gives Google Maps on both platforms. It needs the API keys below:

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

The profile screen shows which map provider is active.

## Configuration

| Variable | Used | Purpose |
| --- | --- | --- |
| `GOOGLE_MAPS_ANDROID_API_KEY` / `GOOGLE_MAPS_IOS_API_KEY` | build | Google Maps SDK keys |
| `ANDROID_PACKAGE` / `IOS_BUNDLE_ID` | build | App identifiers (default `com.example.smartattendance`) |
| `EXPO_PUBLIC_API_URL` | runtime | Attendance REST API base URL. Empty means demo mode |
| `EXPO_PUBLIC_MAX_GPS_ACCURACY_M` | runtime | Largest accepted GPS accuracy radius (default 50 m) |
| `EXPO_PUBLIC_DEMO_OFFICE_LAT` / `_LNG` | runtime | Starting location of the demo office |

`EXPO_PUBLIC_*` values are embedded in the app bundle, so never put secrets in them.

## Location rules

A punch is allowed only if all of these hold. The order is the same on the device and in the demo backend:

1. The staff member has at least one allowed area (a circle with a radius, or a polygon).
2. The OS does not flag the position as mocked. Expo reports this on both Android and iOS.
3. The GPS accuracy radius is no larger than `EXPO_PUBLIC_MAX_GPS_ACCURACY_M`.
4. The point is inside an allowed area.
5. Backend only: the reading is less than 2 minutes old, so an old position cannot be replayed.

The map uses a live position, but every check-in and check-out takes a new high-accuracy
reading (`getCurrentPositionAsync`, highest accuracy, 15 s timeout).

> **A production backend must repeat these checks.** Anything on a phone can be tampered
> with; the app's own verdict is only for the user experience.

## Backend API contract

Set `EXPO_PUBLIC_API_URL` and implement these endpoints (`src/lib/api/httpApi.ts`). Types are
in `src/lib/api/types.ts`.

| Method & path | Body | Returns |
| --- | --- | --- |
| `POST /auth/login` | `{ email, password }` | `{ token, user: StaffProfile }` |
| `POST /auth/logout` | – | – |
| `GET /me` | – | `StaffProfile` (includes `shift` and `allowedAreas`) |
| `GET /attendance?from=YYYY-MM-DD&to=YYYY-MM-DD` | – | `AttendanceDay[]` |
| `POST /attendance/check-in` | `{ location: LocationFix }` | `AttendanceDay` |
| `POST /attendance/check-out` | `{ location: LocationFix }` | `AttendanceDay` |
| `POST /attendance/break/start` | – | `AttendanceDay` |
| `POST /attendance/break/end` | – | `AttendanceDay` |

- Authenticated calls send `Authorization: Bearer <token>`.
- Errors are `{ "code": "...", "message": "..." }`, using the codes in `ApiErrorCode`
  (`OUTSIDE_AREA`, `LOW_ACCURACY`, `MOCK_LOCATION`, `ALREADY_CHECKED_IN`, …).
- A `401` signs the user out.

`src/lib/api/mock/mockApi.ts` is a working reference implementation of these rules.

## Project layout

```
app.config.ts                 native config: permissions, Google Maps keys, plugins
src/app/                      screens (Expo Router)
  _layout.tsx                 fonts + auth-gated stack: sign-in | unlock | (tabs)
  sign-in.tsx, unlock.tsx
  (tabs)/index.tsx            home overview
  (tabs)/check-in.tsx         GPS check-in / check-out / breaks
  (tabs)/history.tsx          attendance history
  (tabs)/profile.tsx          staff profile and settings
src/components/               UI kit, map, cards, floating tab bar
src/lib/api/                  types, REST client, on-device demo backend
src/lib/auth/                 session + biometrics
src/lib/attendance/           attendance rules + state provider
src/lib/geo/geofence.ts       distance, circle and polygon checks, validation policy
src/lib/location/             GPS permission and tracking hook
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

The tests cover the geofence maths and policy, the attendance rules, and the demo
backend's state machine (43 tests).

## Not included yet

- **QR-code check-in.** The design shows one; it would add `expo-camera` as a second factor
  next to GPS.
- **Night shifts.** A shift that crosses midnight is not handled: punches belong to the
  calendar day of the check-in.
- **Background location.** None by design. Location is read only while the check-in screen
  is open.
- **Web.** The web build exists for previews only. It keeps its session in `localStorage`.
