#!/bin/bash
# Seed database with sample data

set -e

cd "$(dirname "$0")/../apps/api"

echo "🌱 Seeding database..."
npx prisma db seed

echo "✅ Database seeded successfully"
