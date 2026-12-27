# Smart Medical Kitbox — Hospital Web

Hospital staff portal (Vite, React, TypeScript, Tailwind) with a typed OpenAPI client, two-step TOTP login for `doctor` and `hospital_admin` roles, role-based navigation, a review-status dashboard, and a household list with search and village/status filters.

## Setup

```powershell
cd hospital-web
npm install
Copy-Item .env.example .env
npm run gen:api
npm run dev
```

Tokens and temporary credentials are kept in memory only (no `localStorage`). Real authorization is enforced by the backend API.

## Verification

```powershell
npm test
npm run build
```
