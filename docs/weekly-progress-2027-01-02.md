# Smart Medical Kitbox — Weekly Project Progress

**Report prepared:** 2 January 2027  
**Scope:** Project overview from the beginning, recorded commits from 25–27 December 2026, and the current working tree. The working-tree changes have no recorded commit date.

## 1. Project objective

Smart Medical Kitbox is a community healthcare prototype for field workers who visit households, record member information and health readings, and share visit information with hospital staff. A patient-facing web app lets a verified household head view eligible family records.

The system consists of a central backend and three clients. The worker app targets Android and also has a browser development mode. Offline operation is an important project goal because field connectivity may be unreliable.

## 2. System components

| Component | Technology | Purpose |
| --- | --- | --- |
| `backend/` | FastAPI, Python, SQLAlchemy, Alembic, PostgreSQL | API, database records, validation and application workflows |
| `worker-app/` | React, TypeScript, Vite, Tailwind, Capacitor | Household registration, member forms, visits and local sync workflow |
| `hospital-web/` | React, TypeScript, Vite, Tailwind | Hospital dashboard, household views and visit review |
| `patient-web/` | React, TypeScript, Vite, Tailwind | Household-head family and visit views |
| `.github/workflows/` | GitHub Actions | Automated checks for changes |

## 3. Work completed from the beginning

### Backend foundation and workflows

- Created the FastAPI application, health endpoint, OpenAPI documentation and PostgreSQL connection layer.
- Added SQLAlchemy models and Alembic migrations for facilities, users, households, people and assignments.
- Added account sign-in and role-based application workflows for workers, doctors, hospital admins and system operators.
- Added household and member APIs, household-head selection, consent recording, email verification and dated member status changes. People and households are retained rather than hard-deleted.
- Added versioned health profiles, visits, visit members, person events, encounters, observations and devices. Observation corrections are stored as amendments.
- Added an offline sync endpoint with per-item results, duplicate handling and conflict records.
- Added doctor reviews, hospital dashboard and visit queries, person trends and worker follow-up views.
- Added a prototype cross-facility consent and access-grant workflow, plus audit records for relevant actions.
- Added patient-facing API views, report generation and related tests. The consent workflow remains a prototype.
- Added synthetic development data, setup instructions and automated test coverage.

### Worker Android application

- Built navigation, worker sign-in, household and member screens, and visit entry and review screens.
- Added typed API integration, English translations, and mobile-oriented forms.
- Added local database and app-lock components in the W4 work recorded in Git.
- Added queue ordering, retry/backoff, duplicate and conflict handling, and sync scheduling components.
- The recorded W4 changes include local household and visit work. The current working tree also contains changes to local household handling, pulling assigned data, sync status and retry UI.

### Hospital and patient web applications

- Built hospital screens for the dashboard, household and person views, visit queue and reviews, trends, users, audit views and access requests.
- Built patient screens for sign-in, family members and visit information.
- The current working tree contains further layout and styling changes across the worker, hospital and patient interfaces. These changes are uncommitted.

### Build and development experience

- Added GitHub Actions jobs, frontend API type generation and project setup documentation.
- Addressed missing test dependencies and worker test environment settings.
- Added a Ruff version pin and a baseline for existing lint findings. Baseline entries suppress existing findings per file and rule, and still need gradual cleanup.
- Documented local development for PostgreSQL, the three clients and Android builds.

## 4. Recorded milestones

| Date | Commit | Recorded milestone |
| --- | --- | --- |
| 25 Dec 2026 | `a7dd776` | Backend tasks 1–10 |
| 25 Dec 2026 | `9c8bbff`, `5cab374`, `2de51e8` | Worker app foundation and household/member work |
| 27 Dec 2026 | `c9e293e` | W4 local database and lock work, reports, hospital and patient apps |
| 27 Dec 2026 | `63b14da`, `1eef3d9` | CI dependencies, development setup and lint baseline |
| 27 Dec 2026 | `a896460` | W4c/W4d offline household and visit work |
| Current working tree | Uncommitted | UI refinements, local household changes, assigned-data pull and sync status work |

Commit titles describe the recorded scope. They do not establish that every feature has been verified on a device.

## 5. Example demonstration

Use synthetic records only.

1. Start the backend and the relevant client.
2. Open the worker app and use an existing development account.
3. Create a synthetic household and add members.
4. Start a visit, select people present and review the encounter details.
5. Open the hospital portal with an appropriate development account and review the relevant facility's visits.
6. Open the patient portal with a registered household head to view the eligible family information.

Clinical reading entry depends on doctor-approved units, ranges and MUAC eligibility. These values have not been supplied, so clinical readings may remain unavailable.

## 6. Verification performed for this report

| Check | Result |
| --- | --- |
| Worker app TypeScript/Vite build | Passed |
| Hospital web TypeScript/Vite build | Passed |
| Patient web TypeScript/Vite build | Passed |
| Selected worker queue, pull, status, household and sync UI tests | 21 passed across 6 files |

Builds used the existing generated API types. This report did not run the full backend suite, a live PostgreSQL integration run, or an Android device test. Passing these checks does not establish end-to-end offline operation.

## 7. Remaining work

- Verify the uncommitted UI and sync changes on a real Android device and in the browser.
- Exercise a complete synthetic workflow against PostgreSQL, including sync after reconnecting, replay, conflicts and retention.
- Confirm how existing online-created households and members are referenced by sync; the earlier API contract required sync receipts for parent references.
- Obtain doctor-approved observation units, plausible ranges and MUAC eligibility. Keep clinical thresholds unset until reviewed.
- Complete end-to-end testing of hospital review and patient report delivery with the required external services available.
- Review CI results and the lint baseline, and commit reviewed changes when ready.

## 8. Run and verify locally

From the project root, use separate PowerShell windows for each running service. These commands assume the backend virtual environment and local development database have already been set up. See `backend/README.md` for setup.

Backend

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
alembic upgrade head
python -m uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000/api/v1/health` and expect `{"status":"ok"}`.

Worker app

```powershell
cd worker-app
npm install
npm run dev -- --port 5175
```

Hospital web

```powershell
cd hospital-web
npm install
npm run dev -- --port 5173
```

Patient web

```powershell
cd patient-web
npm install
npm run dev
```

The development URLs are `http://localhost:5175`, `http://localhost:5173` and `http://localhost:5174`, respectively. Use the URL printed by Vite if a port is already occupied.

For frontend checks, run `npm test` and `npm run build` inside each app folder. For backend checks, run `pytest` from `backend/`. Database tests require a throwaway PostgreSQL database through `TEST_DATABASE_URL`.

## 9. Short presentation summary

> We built the foundation of Smart Medical Kitbox, including the backend, worker application, hospital portal and patient portal. The system covers household registration, visit workflows, review screens and sync components. The latest frontend builds and selected worker tests passed. Our next milestone is verifying the complete offline workflow on Android and completing clinician review of reading rules.
