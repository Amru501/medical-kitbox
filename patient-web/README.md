# My Family Health Records (patient-web)

Patient-facing web app for the household head (Vite, React, TypeScript, Tailwind).

- Sign in with Google (when `VITE_GOOGLE_CLIENT_ID` is configured) or request a one-time email sign-in link.
- Shows only visible family members, visit history, measurements with units, review status, and doctor notes.
- Measurements are shown without diagnosis labels or advice wording. Doctor-only fields are excluded by the backend.
- Sessions are kept in memory only (no `localStorage`) and time out after 10 minutes of inactivity or token expiry.

## Setup

```powershell
cd patient-web
npm install
Copy-Item .env.example .env
npm run dev
```

## Verify

```powershell
npm test
npm run build
```
