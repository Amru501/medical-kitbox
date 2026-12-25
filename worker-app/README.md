# Smart Medical Kitbox worker app

This project contains the worker navigation shell, English translations, a typed API client setup, and Capacitor configuration. The household, visit, and follow-up pages are placeholders.

## Setup

Install Node.js 22 or newer and Android Studio for Android development. From `worker-app/` run

```powershell
npm install
Copy-Item .env.example .env
npm run gen:api
npm run dev
```

Set `VITE_API_URL` in `.env` to the backend address for your environment. API types are generated from `openapi.json`. Replace that file with a current backend OpenAPI export when the API changes, then run `npm run gen:api`.

## Android development

Connect your Android device with USB and enable USB debugging. Chrome on the phone is not the same as the app: Chrome can open `http://…` directly, but the bundled WebView is HTTPS and will treat a failed `fetch` as a network error.

For a backend on your PC at port 8000, either:

1. Keep `VITE_API_URL=http://localhost:8000` and forward that port to the PC:

```powershell
adb reverse tcp:8000 tcp:8000
```

2. Or set `VITE_API_URL` to the same `http://<pc-lan-ip>:8000` URL that already returns `{"status":"ok"}` in Chrome, and run the API with `--host 0.0.0.0`.

Then:

```powershell
npx cap add android
npm run android:sync
npx cap open android
```

Run the app from Android Studio. Repeat `adb reverse` after reconnecting the device if you use localhost. Development builds allow cleartext HTTP and send API calls through Capacitor’s native HTTP client so mixed content and CORS do not block login. That allowance is not a production configuration.

## Verification

```powershell
npm test
npm run build
```

## Online visit flow

Open a household and choose **Start visit**. Select people present, add dated changes, enter encounter details, and review the readings before saving. The confirmation shows each reading's unit and measurement time.

The backend currently has no approved observation units, ranges, or MUAC eligibility rules. Reading entry is disabled until matching doctor-approved settings are supplied in `src/visits/clinicalPolicy.ts`. Urgent thresholds are empty. The backend currently rejects MUAC even if the app's eligibility settings are populated, so its implementation must be updated before MUAC can be saved.

The backend creates members, visits, and encounters through separate requests. The app keeps acknowledged IDs in memory during the flow. If a connection fails while saving, check whether that step was saved before retrying. Leaving the flow or closing the app loses the in-memory progress.

For Android, run `npm run android:sync`, then use **Run** in Android Studio. Test with synthetic household data. The component tests use synthetic clinical rules exclusively in tests.
