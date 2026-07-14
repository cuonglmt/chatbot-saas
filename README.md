# Multi-tenant AI Chatbot SaaS

Vietnamese-optimized AI chatbot platform with RAG (Retrieval-Augmented Generation), SLA tracking, and multi-tenant support.

## Features

- **Multi-tenant Architecture**: Organization → Department → Role hierarchy
- **Vietnamese Optimization**: Self-hosted Vietnamese embedding model
- **RAG System**: Knowledge base with semantic search using pgvector
- **AI Integration**: Google Gemini 1.5 Flash for chat responses
- **SLA Tracking**: Automatic response time monitoring and metrics
- **Integrations**: Chatwoot, Notion, Zalo OA
- **Real-time**: WebSocket support for live conversations
- **Background Jobs**: Bull queue with Redis for async processing

## Tech Stack

### Backend
- **NestJS**: TypeScript framework with modular architecture
- **Prisma**: Type-safe ORM for PostgreSQL
- **PostgreSQL**: Database with pgvector extension
- **Redis**: Caching and job queue
- **Bull**: Background job processing

### AI & Embeddings
- **Google Gemini**: 1.5 Flash for chat, text-embedding-004 for embeddings
- **Vietnamese Embedding**: Self-hosted dangvantuan/vietnamese-embedding model
- **pgvector**: Vector similarity search in PostgreSQL

### Infrastructure
- **Docker Compose**: Local development environment
- **Husky**: Git hooks for code quality
- **ESLint + Prettier**: Code formatting and linting

## Prerequisites

- Node.js 20.x or higher
- npm 9.x or higher
- Docker Desktop
- Git

## Getting Started

### 1. Clone and Setup

```bash
# Clone the repository
git clone <repository-url>
cd chatbot-saas

# Run setup script (installs dependencies, starts Docker, runs migrations)
bash scripts/setup-local-development-environment.sh
```

### 2. Configure Environment

Update `.env` file with your API keys:

```env
# Required
GEMINI_API_KEY=your-gemini-api-key

# Optional (for integrations)
CHATWOOT_API_TOKEN=your-token
NOTION_API_KEY=your-key
ZALO_OA_APP_SECRET=your-secret
```

### 3. Start Development Server

```bash
npm run start:dev
```

Visit:
- **API**: http://localhost:3000
- **API Docs**: http://localhost:3000/api/docs
- **Health Check**: http://localhost:3000/api/v1/health

## Development Commands

### Application
```bash
npm run start:dev       # Start with hot reload
npm run start:debug     # Start in debug mode
npm run build          # Build for production
npm run start:prod     # Run production build
```

### Database
```bash
npm run prisma:generate  # Generate Prisma client
npm run prisma:migrate   # Run migrations
npm run prisma:seed      # Seed sample data
```

### Docker Services
```bash
npm run docker:up       # Start all services
npm run docker:down     # Stop all services

# Or use scripts directly
bash scripts/start-docker-services.sh
bash scripts/stop-docker-services.sh
```

### Code Quality
```bash
npm run lint           # Lint and fix code
npm run format         # Format with Prettier
npm run typecheck      # TypeScript type checking
npm run test           # Run tests
npm run test:cov       # Run tests with coverage
```

## Docker Services

The development environment includes three services:

### PostgreSQL (Port 5432)
- Image: `ankane/pgvector:latest`
- Database: `chatbot_dev`
- User: `postgres`
- Password: `postgres`
- Extensions: pgvector, uuid-ossp, pg_trgm

### Redis (Port 6379)
- Image: `redis:7-alpine`
- Used for caching and Bull job queue

### Vietnamese Embedding Service (Port 8080)
- Image: `ghcr.io/huggingface/text-embeddings-inference:cpu-1.2`
- Model: `dangvantuan/vietnamese-embedding`
- API: http://localhost:8080

## Project Structure

```
chatbot-saas/
├── apps/
│   └── api/                    # NestJS backend
│       ├── src/
│       │   ├── main.ts         # Application entry point
│       │   ├── app.module.ts   # Root module
│       │   ├── modules/        # Feature modules
│       │   │   ├── auth/
│       │   │   ├── organizations/
│       │   │   ├── knowledge-base/
│       │   │   ├── conversations/
│       │   │   ├── ai-engine/
│       │   │   ├── integrations/
│       │   │   └── sla/
│       │   └── common/         # Shared utilities
│       ├── test/               # E2E tests
│       └── prisma/             # Database schema
├── docker/                     # Docker configuration
│   ├── docker-compose.yml
│   └── postgres/
├── scripts/                    # Setup and utility scripts
├── .env.example                # Environment template
└── README.md
```

## API Documentation

Swagger documentation is available at http://localhost:3000/api/docs

API endpoints follow RESTful conventions with `/api/v1` prefix.

## Multi-tenant Context

The application uses `nestjs-cls` for request-scoped context management:

- Every request stores `org_id` and `user_id`
- Database queries automatically filter by tenant
- Row-Level Security (RLS) enforced at database level

## Development Workflow

1. **Create Feature Branch**
   ```bash
   git checkout -b feature/your-feature
   ```

2. **Implement Changes**
   - Write code following TypeScript strict mode
   - Add tests for new functionality
   - Update Prisma schema if needed

3. **Run Quality Checks**
   ```bash
   npm run typecheck
   npm run lint
   npm run test
   ```

4. **Commit Changes**
   - Pre-commit hooks automatically run linting
   - Follow conventional commit format

5. **Create Pull Request**

## Testing

```bash
# Unit tests
npm run test

# Watch mode
npm run test:watch

# Coverage report
npm run test:cov

# E2E tests
npm run test:e2e
```

## Troubleshooting

### Port Conflicts
If ports 3000, 5432, 6379, or 8080 are in use:
```bash
# Stop conflicting services
lsof -ti:3000 | xargs kill
docker-compose -f docker/docker-compose.yml down
```

### Database Connection Issues
```bash
# Check PostgreSQL is running
docker ps | grep chatbot-postgres

# Restart services
npm run docker:down
npm run docker:up
```

### Prisma Client Errors
```bash
# Regenerate Prisma client
cd apps/api
npx prisma generate
```

### Embedding Service Not Starting
The Vietnamese embedding service may take 1-2 minutes to download the model on first run. Check logs:
```bash
docker logs vietnamese-embedding
```

## Production Deployment

### Environment Variables
Update these for production:
- `NODE_ENV=production`
- `JWT_SECRET` - Strong 32+ character secret
- `DATABASE_URL` - Production database
- `CORS_ORIGIN` - Specific domains only

### Security Checklist
- [ ] Change all default passwords
- [ ] Enable HTTPS
- [ ] Configure CORS restrictively
- [ ] Set up database backups
- [ ] Enable rate limiting
- [ ] Add Helmet.js security headers
- [ ] Set up monitoring and logging

## License

MIT

## Support

For issues and questions, please open a GitHub issue.
