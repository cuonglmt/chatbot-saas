#!/bin/bash
# Setup local development environment for Multi-tenant AI Chatbot SaaS
# This script initializes Docker services, database, and dependencies

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}🚀 Setting up Chatbot SaaS Development Environment${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# Check prerequisites
echo -e "${YELLOW}📋 Checking prerequisites...${NC}"

if ! command -v node &> /dev/null; then
    echo -e "${RED}❌ Node.js is not installed. Please install Node.js 20.x or higher.${NC}"
    exit 1
fi
echo -e "${GREEN}✅ Node.js $(node --version) detected${NC}"

if ! command -v npm &> /dev/null; then
    echo -e "${RED}❌ npm is not installed.${NC}"
    exit 1
fi
echo -e "${GREEN}✅ npm $(npm --version) detected${NC}"

if ! command -v docker &> /dev/null; then
    echo -e "${RED}❌ Docker is not installed. Please install Docker Desktop.${NC}"
    exit 1
fi
echo -e "${GREEN}✅ Docker $(docker --version | cut -d' ' -f3 | tr -d ',') detected${NC}"

if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
    echo -e "${RED}❌ Docker Compose is not installed.${NC}"
    exit 1
fi
echo -e "${GREEN}✅ Docker Compose detected${NC}"

echo ""

# Navigate to project root
cd "$(dirname "$0")/.."

# Install dependencies
echo -e "${YELLOW}📦 Installing npm dependencies...${NC}"
npm install
echo -e "${GREEN}✅ Dependencies installed${NC}"
echo ""

# Copy environment file
if [ ! -f .env ]; then
    echo -e "${YELLOW}📝 Creating .env file from template...${NC}"
    cp .env.example .env
    echo -e "${GREEN}✅ Created .env file${NC}"
    echo -e "${YELLOW}⚠️  Please update .env with your API keys and configuration${NC}"
else
    echo -e "${GREEN}✅ .env file already exists${NC}"
fi
echo ""

# Start Docker services
echo -e "${YELLOW}🐳 Starting Docker services (PostgreSQL, Redis, Embedding Service)...${NC}"
docker-compose -f docker/docker-compose.yml up -d

# Wait for services to be ready
echo -e "${YELLOW}⏳ Waiting for services to be ready...${NC}"
sleep 5

# Check PostgreSQL
echo -n "Checking PostgreSQL... "
until docker exec chatbot-postgres pg_isready -U postgres &> /dev/null; do
    echo -n "."
    sleep 2
done
echo -e " ${GREEN}✅ Ready${NC}"

# Check Redis
echo -n "Checking Redis... "
until docker exec chatbot-redis redis-cli ping &> /dev/null; do
    echo -n "."
    sleep 2
done
echo -e " ${GREEN}✅ Ready${NC}"

echo ""

# Generate Prisma client
echo -e "${YELLOW}🔧 Generating Prisma client...${NC}"
cd apps/api
npx prisma generate
echo -e "${GREEN}✅ Prisma client generated${NC}"
echo ""

# Run database migrations
echo -e "${YELLOW}📊 Running database migrations...${NC}"
npx prisma migrate dev --name init
echo -e "${GREEN}✅ Migrations applied${NC}"
echo ""

# Seed database
echo -e "${YELLOW}🌱 Seeding database with sample data...${NC}"
npx prisma db seed
echo -e "${GREEN}✅ Database seeded${NC}"

cd ../..

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}✅ Development environment setup complete!${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo -e "${BLUE}📝 Next steps:${NC}"
echo -e "  1. ${YELLOW}Update .env with your API keys${NC}"
echo -e "  2. ${YELLOW}Run 'npm run start:dev' to start the development server${NC}"
echo -e "  3. ${YELLOW}Visit http://localhost:3000/api/docs for API documentation${NC}"
echo ""
echo -e "${BLUE}📚 Useful commands:${NC}"
echo -e "  ${YELLOW}npm run start:dev${NC}      - Start development server with hot reload"
echo -e "  ${YELLOW}npm run docker:up${NC}       - Start Docker services"
echo -e "  ${YELLOW}npm run docker:down${NC}     - Stop Docker services"
echo -e "  ${YELLOW}npm run prisma:migrate${NC}  - Run database migrations"
echo -e "  ${YELLOW}npm run test${NC}            - Run tests"
echo -e "  ${YELLOW}npm run lint${NC}            - Lint code"
echo ""
echo -e "${BLUE}🐳 Docker Services:${NC}"
echo -e "  ${YELLOW}PostgreSQL:${NC}  localhost:5432 (user: postgres, password: postgres)"
echo -e "  ${YELLOW}Redis:${NC}       localhost:6379"
echo -e "  ${YELLOW}Embeddings:${NC}  localhost:8080"
echo ""
