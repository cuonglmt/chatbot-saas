#!/bin/bash
# Reset database completely (WARNING: destroys all data)

set -e

cd "$(dirname "$0")/../apps/api"

echo "⚠️  WARNING: This will delete all data in the database!"
read -p "Are you sure? (yes/no): " confirm

if [ "$confirm" != "yes" ]; then
    echo "❌ Aborted"
    exit 0
fi

echo "🗑️  Resetting database..."
npx prisma migrate reset --force

echo "✅ Database reset complete"
