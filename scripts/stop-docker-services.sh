#!/bin/bash
# Stop all Docker services

set -e

cd "$(dirname "$0")/.."

echo "🛑 Stopping Docker services..."
docker-compose -f docker/docker-compose.yml down

echo "✅ Docker services stopped"
