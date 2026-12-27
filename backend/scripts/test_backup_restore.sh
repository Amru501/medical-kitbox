#!/usr/bin/env sh
set -eu
umask 077

# Automated backup & restore verification test using synthetic data.
#
# Required environment variables:
#   SOURCE_DATABASE_URL  Temporary PostgreSQL source database URI
#   TARGET_DATABASE_URL  Temporary PostgreSQL restore database URI
#   BACKUP_PASSPHRASE    Synthetic test passphrase (never reuse a production passphrase)

: "${SOURCE_DATABASE_URL:?SOURCE_DATABASE_URL must be set}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL must be set}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE must be set}"

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
tmp_backup="$(mktemp)"
trap 'rm -f "$tmp_backup"' EXIT

src_pg="$(printf '%s' "$SOURCE_DATABASE_URL" | sed 's|^postgresql+psycopg://|postgresql://|')"
dst_pg="$(printf '%s' "$TARGET_DATABASE_URL" | sed 's|^postgresql+psycopg://|postgresql://|')"

marker="synthetic-restore-check-$(date -u +%s)"

psql "$src_pg" -v ON_ERROR_STOP=1 -c "
  CREATE TABLE IF NOT EXISTS backup_smoke_test (
    id serial PRIMARY KEY,
    marker text NOT NULL
  );
  DELETE FROM backup_smoke_test;
  INSERT INTO backup_smoke_test (marker) VALUES ('$marker');
"

DATABASE_URL="$SOURCE_DATABASE_URL" BACKUP_OUT_FILE="$tmp_backup" BACKUP_PASSPHRASE="$BACKUP_PASSPHRASE" \
  sh "$script_dir/backup_db.sh"

# Ensure output is encrypted (must not start with PostgreSQL custom-format magic PGDMP).
magic="$(head -c 5 "$tmp_backup")"
if [ "$magic" = "PGDMP" ]; then
  printf 'ERROR: backup file appears to be unencrypted PGDMP\n' >&2
  exit 1
fi

# Wrong passphrase must fail decryption.
if BACKUP_PASSPHRASE="wrong-synthetic-passphrase" openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -pass env:BACKUP_PASSPHRASE -in "$tmp_backup" >/dev/null 2>&1; then
  printf 'ERROR: decryption unexpectedly succeeded with wrong passphrase\n' >&2
  exit 1
fi

TARGET_DATABASE_URL="$TARGET_DATABASE_URL" BACKUP_FILE="$tmp_backup" BACKUP_PASSPHRASE="$BACKUP_PASSPHRASE" \
  sh "$script_dir/restore_db.sh"

restored="$(psql "$dst_pg" -t -A -v ON_ERROR_STOP=1 -c "SELECT marker FROM backup_smoke_test LIMIT 1;")"
if [ "$restored" != "$marker" ]; then
  printf 'ERROR: restored marker mismatch\n' >&2
  exit 1
fi

psql "$src_pg" -v ON_ERROR_STOP=1 -c "DROP TABLE IF EXISTS backup_smoke_test;"
psql "$dst_pg" -v ON_ERROR_STOP=1 -c "DROP TABLE IF EXISTS backup_smoke_test;"

printf 'Backup and restore verification passed.\n'
