#!/bin/bash
# Run Prisma database migrations

set -e

cd "$(dirname "$0")/../apps/api"

echo "📊 Running database migrations..."
npx prisma migrate dev

echo "✅ Migrations complete"
