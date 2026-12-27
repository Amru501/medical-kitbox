# Smart Medical Kitbox API

## Setup

Use Python 3.11 or newer. From this directory, create and activate a virtual environment, then install the dependencies:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `DATABASE_URL` in `.env` to the connection string for a reachable PostgreSQL database. The example value is a local placeholder, not a credential.

## Database setup

Set `DATABASE_URL` in `.env` to a reachable PostgreSQL database. Apply the initial schema from `backend/`:

```powershell
alembic upgrade head
```

Reverse the baseline schema with `alembic downgrade base` when you intentionally want to remove these tables.

Set `AUTH_SIGNING_SECRET` in `.env` to a random value of at least 32 characters. Access tokens live for 15 minutes; refresh tokens rotate and live for 30 days. Login is rate-limited to 10 attempts per IP per minute, and five failed attempts lock an account for 15 minutes.

For synthetic development accounts, set `DEV_SEED_PASSWORD` in your environment, migrate the database, then run:

```powershell
$env:PYTHONPATH = "."
python -m scripts.seed_dev
```

The script uses `example.test` email addresses and synthetic facility details. It does not overwrite users that already exist.

Seeded accounts and facilities

| Email | Facility |
| --- | --- |
| `worker@example.test` | `DEV-CLINIC` |
| `doctor@example.test` | `DEV-CENTRAL` |
| `hospital-admin@example.test` | `DEV-CENTRAL` |
| `system-operator@example.test` | None |

## Audit logs

Authentication successes, failures, lockouts, logout, and audit-log reads are appended to `audit_logs`. Hospital admins can list their facility's events at `GET /api/v1/audit-logs?offset=0&limit=50`; the limit is capped at 100 rows. Event metadata is restricted to small approved values and does not contain names, email addresses, phone numbers, or readings.

The audit migration cannot be downgraded because that would delete audit history.

## Clinical data models

The current clinical migration adds versioned health profiles, visits and visit members, person events, encounters, observations, and devices. Health-profile versions and observations are append-only; corrections to observations link through `amends_id`. Type-specific Pydantic schemas are in `app/schemas/clinical.py`.

Clinical ranges, units, MUAC age/pregnancy eligibility, and blood-pressure enablement remain unset in `app/clinical_rules.py`. Observation input validation fails until required doctor-reviewed ranges and units are configured. No clinical values or eligibility rules were guessed.

## Visits and clinical records

Workers can create visits for households actively assigned to them, record people present and dated household events, and add one encounter per person present. Hospital doctors and admins can read records at their facility; workers are limited to assigned households. Observation amendments create a linked row and preserve the original. Health-profile updates create a new version.

The API routes are `POST /api/v1/visits`, `POST /api/v1/visits/{id}/encounters`, `GET /api/v1/visits/{id}`, `GET /api/v1/people/{id}/visits`, `POST /api/v1/observations/{id}/amend`, and `GET`/`PUT /api/v1/people/{id}/health-profile`. Because clinical policy has not been acquired yet, observation requests currently fail validation until doctor-approved units and ranges are configured. MUAC also remains unavailable until its eligibility rules are configured.

## Offline sync

`POST /api/v1/sync` accepts up to 100 typed queue items and a maximum 1 MiB request body. Send parents before children; child references use the earlier item's client UUID. Each item commits independently and returns `created`, `duplicate`, `rejected`, or `conflict` with a safe reason code. Replays return the original server UUID. The response includes the server receipt time and clock skew in seconds while preserving client timestamps; observation `measured_at` stays separate. Household/person edits include `target_id` and `base_updated_at`; a stale base is retained in `sync_conflicts` for later review and the server row is left unchanged. Workers can sync only households assigned to them. Clinical observation rules remain pending, so an observation item currently receives `clinical_policy_unconfigured` without blocking other items.

## Reviews and hospital views

Doctors can submit or update a visit review at `POST /api/v1/visits/{id}/review`. `GET /api/v1/hospital/dashboard` returns facility-scoped review counts. `GET /api/v1/hospital/visits` supports `status`, `worker_id`, `from_date`, `to_date`, `offset`, and `limit` filters. `GET /api/v1/people/{id}/trends?type=pulse` returns dated observation values for a worker's assigned household or a clinician's own facility. `GET /api/v1/worker/follow-ups` lists future follow-ups from reviews for assigned households. Hospital queries are filtered by facility in the database query.

## Consent workflow prototype

The consent endpoints are a prototype workflow, not a legally certified consent system. A recipient facility doctor or admin can request access for a person with a purpose, explicit scope, duration, consent text version, and method. A doctor or admin at the person's source facility can approve or reject; either participating facility can revoke an approved grant. Cross-facility person visit, health-profile, and trend queries check scope, facility, expiry, and revocation at query time.

## Households and people

Workers can create households, which are assigned to the caller and facility from the authenticated user. Workers can access actively assigned households; doctors and hospital admins are limited to their own facility. People are never deleted. `POST /api/v1/households/{id}/consent` records the household consent timestamp and each submitted adult's `visible_to_head` choice.

Email verification codes expire after 10 minutes, are stored as keyed hashes, and allow one request per person per minute plus at most five guesses per code. In development, the console email sender prints only the code, not the recipient address.

## Run

From `backend/`:

```powershell
uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000/docs`. `GET /api/v1/health` runs `SELECT 1` against PostgreSQL and returns `{"status":"ok"}` when the database is reachable.

## Testing

```powershell
pytest
```

The health test substitutes a test session. Database tests are skipped unless `TEST_DATABASE_URL` points to a throwaway PostgreSQL database. In PowerShell, set it for the current window with:

```powershell
$env:TEST_DATABASE_URL = "postgresql+psycopg://postgres:YOUR_PASSWORD@localhost:5432/smart_medical_kitbox_test"
pytest
```

Replace `YOUR_PASSWORD` locally. These tests create temporary schemas with synthetic rows and remove those schemas afterward.
