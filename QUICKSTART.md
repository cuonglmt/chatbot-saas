# Quick Start Guide

Get your Multi-tenant AI Chatbot development environment up and running in 5 minutes.

## Prerequisites Check

Ensure you have:
- ✅ Node.js 20.x or higher: `node --version`
- ✅ npm 9.x or higher: `npm --version`
- ✅ Docker Desktop installed and **running**
- ✅ Git

## Setup Steps

### 1. Start Docker Desktop

**IMPORTANT:** Open Docker Desktop application before running setup script.

```bash
# On macOS, you can start it from Applications
# Or verify it's running:
docker ps
```

### 2. Run Automated Setup

This script will:
- Install all npm dependencies
- Create `.env` file from template
- Start Docker services (PostgreSQL, Redis, Embedding)
- Run database migrations
- Seed sample data

```bash
cd /Users/thuclesy/chatbot-saas
bash scripts/setup-local-development-environment.sh
```

Expected output:
```
🚀 Setting up Chatbot SaaS Development Environment
✅ Node.js v24.14.0 detected
✅ npm 11.9.0 detected
✅ Docker ... detected
📦 Installing npm dependencies...
✅ Dependencies installed
🐳 Starting Docker services...
✅ PostgreSQL Ready
✅ Redis Ready
📊 Running database migrations...
✅ Migrations applied
🌱 Seeding database...
✅ Database seeded
✅ Development environment setup complete!
```

### 3. Configure API Keys

Edit `.env` file and add your API keys:

```bash
# Required for AI features
GEMINI_API_KEY=your-gemini-api-key-here

# Optional integrations
CHATWOOT_API_TOKEN=your-token
NOTION_API_KEY=your-key
ZALO_OA_APP_SECRET=your-secret
```

### 4. Start Development Server

```bash
npm run start:dev
```

### 5. Verify Everything Works

Open these URLs in your browser:

- **API Health Check**: http://localhost:3000/api/v1/health
- **Swagger API Docs**: http://localhost:3000/api/docs

Expected health check response:
```json
{
  "status": "ok",
  "timestamp": "2026-05-11T10:56:00.000Z",
  "uptime": 123.456,
  "environment": "development"
}
```

## Common Issues

### Docker Not Running

**Symptom:** `Cannot connect to Docker daemon`

**Solution:**
```bash
# Start Docker Desktop application manually
# Then restart setup
bash scripts/setup-local-development-environment.sh
```

### Port Already in Use

**Symptom:** `Port 3000/5432/6379 already in use`

**Solution:**
```bash
# Find and kill process using the port
lsof -ti:3000 | xargs kill
lsof -ti:5432 | xargs kill
lsof -ti:6379 | xargs kill

# Or stop Docker services and restart
npm run docker:down
npm run docker:up
```

### Prisma Client Not Found

**Symptom:** `Cannot find module '@prisma/client'`

**Solution:**
```bash
cd apps/api
npx prisma generate
```

## Next Steps

1. ✅ Environment setup complete
2. 🔨 Implement Phase 02: Database schema with multi-tenant models
3. 🔐 Implement Phase 03: Authentication & authorization
4. 📚 Implement Phase 04: Knowledge base with RAG

## Useful Commands

```bash
# Development
npm run start:dev      # Start with hot reload
npm run start:debug    # Start in debug mode
npm run typecheck      # Check TypeScript errors

# Database
npm run prisma:migrate # Run migrations
npm run prisma:seed    # Seed sample data

# Docker
npm run docker:up      # Start services
npm run docker:down    # Stop services
docker logs chatbot-postgres  # View PostgreSQL logs
docker logs chatbot-redis     # View Redis logs

# Code Quality
npm run lint           # Lint and fix
npm run format         # Format code
npm run test           # Run tests
```

## Project Status

**Phase 01: Development Environment** ✅ Complete

Ready to proceed with:
- Phase 02: Supabase Infrastructure & Database Models
- Phase 03: Multi-tenant Authentication
- Phase 04: Knowledge Base & RAG System

## Need Help?

- 📖 See [README.md](./README.md) for detailed documentation
- 🐛 Check [Docker logs](#useful-commands) for service issues
- 💻 Ensure Node.js version matches `.nvmrc` file

---

**Built with:** NestJS • TypeScript • Prisma • PostgreSQL • Redis • Docker
