#!/bin/bash
# Start all Docker services for local development

set -e

cd "$(dirname "$0")/.."

echo "🐳 Starting Docker services..."
docker-compose -f docker/docker-compose.yml up -d

echo "✅ Docker services started"
echo ""
echo "Services running:"
echo "  - PostgreSQL: localhost:5432"
echo "  - Redis: localhost:6379"
echo "  - Embedding Service: localhost:8080"
