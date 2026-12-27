#!/usr/bin/env sh
set -eu
umask 077

# Encrypted PostgreSQL backup using pg_dump piped directly to OpenSSL AES-256-CBC (PBKDF2).
# No plaintext dump is written to disk and the passphrase is never passed on the command line.
#
# Required environment variables:
#   DATABASE_URL       PostgreSQL connection URI
#   BACKUP_PASSPHRASE  Strong random passphrase stored outside the database host
# Optional:
#   BACKUP_OUT_FILE    Output file path (default: ./backup-YYYYMMDDTHHMMSSZ.dump.enc)

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE must be set}"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
out_file="${BACKUP_OUT_FILE:-backup-${timestamp}.dump.enc}"

# Strip SQLAlchemy driver prefix if present so pg_dump accepts the URI.
pg_url="$(printf '%s' "$DATABASE_URL" | sed 's|^postgresql+psycopg://|postgresql://|')"

pg_dump --format=custom --no-owner --no-acl --dbname="$pg_url" \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$out_file"

byte_size="$(wc -c < "$out_file" | tr -d ' ')"
printf 'Encrypted backup written: %s (%s bytes)\n' "$out_file" "$byte_size"
