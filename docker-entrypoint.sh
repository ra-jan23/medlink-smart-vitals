#!/bin/sh
# Entrypoint for the MedLink IPMS app container.
# 1. Ensures the SQLite database file exists and matches the Prisma schema.
# 2. Starts the Next.js standalone server (build output copied to /app).
# 3. First-run seeding: POST /api/admin/seed {confirm:true} is allowed without
#    a session while the Clinician table is empty — open the app and sign in
#    with the seeded credentials documented in the README.
set -e

echo "[entrypoint] applying Prisma schema to SQLite…"
bunx prisma db push --accept-data-loss --skip-generate

echo "[entrypoint] starting MedLink IPMS on port ${PORT:-3000}"
exec bun server.js
