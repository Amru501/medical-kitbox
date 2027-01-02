# Security Features

## Logging In Safely
- Passwords are never saved as plain text; they are scrambled before storage.
- Login passes expire quickly (15 minutes) and are replaced automatically while you work.
- Refresh passes are revoked immediately when you log out or when an admin turns off your account.
- After 5 wrong login attempts, an account is temporarily locked for 15 minutes.
- Attackers cannot easily guess which email addresses have accounts from how fast or how login responds.
- Doctors and hospital admins can turn on a second login step using a 6-digit code from an authenticator app. Those setup secrets are locked away encrypted, and accounts can be blocked from signing in until it is turned on.
- Patients (household heads) have their own separate sign-in using Google or a one-time email link that works for 10 minutes and only once.
- Requesting a patient sign-in link always shows the same message so no one can check if an email is registered.
- Email verification codes expire after 10 minutes, allow only 1 request per minute, and allow at most 5 guesses.

## Who Can See What
- Every request is checked on the server for the person's role, hospital/clinic, and assigned households.
- Staff can only see records belonging to their own hospital or clinic.
- Field workers can only open households assigned to them.
- Sharing a person's records with another hospital requires an approved, active, unexpired consent request for only the specific data requested.
- Hospital admins can only manage staff in their own hospital, cannot create system operators, and cannot turn off their own account.
- In the patient portal, the household head only sees themselves and family members who agreed to be visible, and never sees doctor-only notes or internal staff details.

## Protecting the API
- The server rejects unexpected extra fields in submitted forms.
- Ownership, hospital, and timestamps are always set by the server, not trusted from the device.
- Repeated requests to sensitive endpoints (login, refresh, MFA, admin actions, reports, patient login) are slowed down/blocked temporarily.
- Oversized uploads are rejected early before filling up memory.
- Standard browser security headers stop the API from being framed, misread, or loading untrusted content.
- Only approved web app addresses are allowed to talk to the API (wildcard access is blocked).
- Error messages stay clean and generic so internal server details and submitted data are never leaked.
- Sensitive responses (like MFA setup, report passwords, and PDFs) tell browsers not to cache them.

## Keeping Records Safe & Trackable
- Records use random unique IDs instead of predictable numbers, and related records cannot be accidentally deleted out from under each other.
- People are never deleted; they are marked as moved or deceased with a date.
- Medical readings and health profiles are never overwritten; corrections are saved as new linked entries while keeping the original.
- Offline uploads use unique IDs so retrying after a bad connection never creates duplicates, and conflicting edits are set aside for review instead of overwriting server data.
- An append-only activity log records logins, failed logins, lockouts, MFA events, record views/edits, consent changes, report creation/emailing, admin actions, and log views.
- Activity logs block personal details like names, emails, phone numbers, and readings.
- Patient names, phone numbers, emails, and passwords are kept out of web addresses, filenames, logs, and console email output.
- Patient-facing screens and PDFs show measurements and units only, clearly stating they are not a diagnosis.

## Password-Protected PDF Reports & Emails
- Each person's visit report is a separate PDF locked with strong AES-256 encryption.
- Each report gets a random 8-character password (avoiding look-alike letters/numbers), shown once to the worker and never saved in plain text (a new one can be generated anytime).
- Report files use random ID names, never a person's name or phone number.
- Report emails contain no names, health numbers, or passwords in the subject or message.
- Report emails are only sent to a verified household head email address, with automatic retries on temporary failures.

## Worker Android App Protection
- All local patient data on the phone is saved inside an encrypted database.
- The database uses a random encryption key created on first run and stored only in Android's secure hardware-backed Keystore.
- The app refuses to fall back to unsafe browser storage for keys or lock settings.
- A 6-digit app PIN is saved only as a slow scrambled hash, never as the actual digits.
- Workers can unlock with their fingerprint/face (when enabled), still obeying wrong-PIN wait times.
- The app locks automatically on restart and after 2 minutes in the background.
- Wrong PIN attempts add longer and longer wait times; after 10 wrong tries, the app wipes the database, keys, and login session.
- Logging out wipes local data, keys, and the login session—warning first if anything hasn't synced yet.
- If the database cannot be opened with the stored key, the app stops and asks for confirmation that unsynced data is lost instead of silently replacing it.
- Android cloud backups and device transfers are turned off for all app data.

## Web Portal Protection
- Both the hospital portal and patient portal keep login passes in memory only (never in browser storage).
- The hospital portal requires the two-step authenticator login and signs out anyone who isn't a doctor or hospital admin.
- The patient portal signs out automatically after 10 minutes of inactivity or when the pass expires.
- One-time email sign-in links are removed from the browser address bar as soon as they are used.

## Servers, Backups & Automated Checks
- The API container runs as a non-administrator user and leaves out secret/development files.
- Database and API ports in Docker Compose listen only on the local machine and require secret passwords to start.
- A readiness check verifies the database is reachable and required secrets are set before serving traffic.
- Database backups are encrypted directly while being created (no unencrypted backup file is ever written to disk), and restores decrypt directly back into the database, with an automated restore test script.
- Automated CI checks run linting, migrations, tests, dependency vulnerability scanning, and secret scanning on every code push and pull request.
