#!/usr/bin/env sh
set -eu
umask 077

# Restore an encrypted PostgreSQL backup created by backup_db.sh.
# Decrypts in a stream directly into pg_restore (no plaintext dump written to disk).
#
# Required environment variables:
#   TARGET_DATABASE_URL  Destination PostgreSQL connection URI
#   BACKUP_FILE          Path to the encrypted .dump.enc file
#   BACKUP_PASSPHRASE    Passphrase used when creating the backup

: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL must be set}"
: "${BACKUP_FILE:?BACKUP_FILE must be set}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE must be set}"

if [ ! -f "$BACKUP_FILE" ]; then
  printf 'Backup file not found: %s\n' "$BACKUP_FILE" >&2
  exit 1
fi

pg_url="$(printf '%s' "$TARGET_DATABASE_URL" | sed 's|^postgresql+psycopg://|postgresql://|')"

openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$BACKUP_FILE" \
  | pg_restore --clean --if-exists --no-owner --no-acl --dbname="$pg_url"

printf 'Backup restored successfully from %s\n' "$BACKUP_FILE"
