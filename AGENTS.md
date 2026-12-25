\# Smart Medical Kitbox: project rules



\## What we are building

A real-world community health product for field workers (ASHA and others) who visit homes about twice a year. Workers record household details and vitals on a dedicated Android device. Data syncs to a central cloud database. Hospital staff review it. Patients (via the household head) get a password-protected PDF by email.



\## Clients and backend

\- backend/: Python 3.11+, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, PostgreSQL. Tests with pytest and httpx.

\- worker-app/: React + TypeScript + Vite + Tailwind, wrapped with Capacitor for Android. Offline-first: encrypted local database (SQLCipher), automatic sync.

\- hospital-web/: React + TypeScript + Vite + Tailwind web app for hospital staff.

\- patient-web/: React + TypeScript + Vite + Tailwind web app. Login with Google for the household head.

\- Only backend/ is being built right now. Do not scaffold the other folders unless asked.



\## Roles

worker, doctor (hospital staff), hospital admin, patient (household head), system operator. Every protected endpoint checks role, facility, and assignment on the server. Hiding UI is not security.



\## Data model (core)

facilities, users, households, people (members of a household), health profiles (versioned: conditions, medicines, allergies, family history, habits, notes for doctor), visits, observations, reviews, consents, access\_grants, audit\_logs.

\- Never delete a person. Use a status (active, deceased, moved) with a date.

\- Never overwrite a clinical observation. Corrections are amendment records and the original stays.

\- Observation types: pulse, spo2, temperature, glucose (with context: fasting, random, post\_meal), muac. Blood pressure is optional and undecided. MUAC is only for age or pregnancy groups a doctor approves; keep that eligibility configurable, do not hard-code clinical rules.

\- Validate each type with strict Pydantic schemas, units, and plausible ranges. Never accept arbitrary client JSON.



\## Security rules

1\. UUID primary keys, foreign keys, UTC timestamps, Alembic migrations, transactions.

2\. Argon2id for password hashes. Never commit secrets or .env files.

3\. No patient names, phone numbers, or emails in URLs, filenames, or logs.

4\. Sync must be idempotent: client-generated IDs, no duplicates on retry.

5\. Cross-hospital access needs a consent record, scope, purpose, and expiry, and is logged.

6\. Audit-log access, exports, consent changes, failed logins, and admin actions.

7\. PDFs: one per person per visit, encrypted with AES-256, random password, never emailed.

8\. Patient-facing output shows values and units only. Do not add diagnosis, labels like "high" or "normal", or advice. Alert thresholds and report wording come from a doctor later; leave clear placeholders.



\## How to work

\- Small steps. Say which files you will change before changing them.

\- Write tests for permission boundaries and business rules.

\- Do not invent clinical thresholds or device capabilities. If a clinical or hardware detail is unknown, leave a TODO and ask me.

\- Do not add dependencies unless needed, and say why.

\- Use synthetic data only. Never use real patient data until the later stages where we are done testing and fixing all bugs.

\- Do not claim production readiness, regulatory approval, or leak-proof security.

\- Finish every task by listing commands to run and how to verify the result.

