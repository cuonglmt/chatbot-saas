# Chatwoot SaaS API Documentation

Welcome to the API documentation for the multi-tenant AI Chatbot SaaS platform with Chatwoot integration.

## Quick Navigation

### Getting Started
- [System Architecture](./system-architecture.md) - Understand the overall system design
- [Code Standards](./code-standards.md) - Development guidelines and patterns
- [Development Roadmap](./development-roadmap.md) - Project timeline and progress

### Documentation by Topic

| Document | Purpose | Audience |
|----------|---------|----------|
| [System Architecture](./system-architecture.md) | Overall design, components, data models | Engineers, Architects |
| [Code Standards](./code-standards.md) | Coding patterns, naming conventions, best practices | Developers |
| [Project Overview & PDR](./project-overview-pdr.md) | Vision, features, requirements, acceptance criteria | Product, Engineering |
| [Development Roadmap](./development-roadmap.md) | Timeline, phases, progress tracking | Project Managers, Leads |
| [Project Changelog](./project-changelog.md) | Version history, changes, migration notes | All stakeholders |
| [Chatwoot Integration](./integrations/chatwoot-integration.md) | Webhook setup, API usage, troubleshooting | Integrations team |
| [Database Guide](./database/database-guide.md) | Schema, migrations, RLS policies, queries | Database engineers |

## Project Overview

**Multi-tenant AI Chatbot SaaS with Chatwoot Integration**

A scalable, Vietnamese-optimized customer service automation platform that:
- Receives customer messages from Chatwoot in real-time
- Processes them with AI to generate intelligent responses
- Routes responses based on confidence threshold (70%)
- Escalates uncertain cases to human agents
- Learns from conversations to improve over time

**Current Version**: 1.0.0 (MVP)
**Last Updated**: May 15, 2026
**Status**: Active Development

## Key Features

### ✅ Phase 1-3: Complete

1. **Multi-Tenant Foundation**
   - PostgreSQL with Row Level Security (RLS)
   - Automatic organization context isolation
   - Secure tenant data separation

2. **Chatwoot Integration**
   - Webhook-based real-time synchronization
   - HMAC signature validation
   - Contact, conversation, and message tracking
   - Direct API integration for sending responses

3. **AI Processing**
   - Async job queue with Bull + Redis
   - Conversation context loading
   - Confidence-based response routing
   - Automatic retry mechanism
   - Learning response tracking

### 🔄 Phase 4: In Progress

- Knowledge base document management
- Semantic search with pgvector
- Notion integration

### 📋 Phase 5-6: Planned

- SLA management and analytics
- Learning response system
- Real AI service integration

## Project Structure

```
docs/
├── README.md (this file)
├── system-architecture.md (design overview)
├── code-standards.md (development patterns)
├── project-overview-pdr.md (vision & requirements)
├── development-roadmap.md (timeline & progress)
├── project-changelog.md (version history)
├── integrations/
│   └── chatwoot-integration.md (webhook & API guide)
└── database/
    └── database-guide.md (schema & queries)

src/
├── main.ts
├── ai-engine/ (AI service layer)
├── integrations/chatwoot/ (Chatwoot integration)
├── queue/ (Bull job processing)
├── modules/ (business logic)
├── common/ (shared utilities)
└── config/ (configuration)
```

## Getting Started

### Prerequisites
- Node.js 18+
- PostgreSQL 14+ with uuid-ossp and pgvector extensions
- Redis 6+
- Chatwoot instance with webhook configuration

### Installation

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment**
   ```bash
   cp .env.example .env
   # Edit .env with your values
   ```

3. **Setup database**
   ```bash
   # Run migrations
   npx prisma migrate deploy

   # Seed development data (optional)
   npx prisma db seed
   ```

4. **Start development server**
   ```bash
   npm run start:dev
   ```

5. **Configure Chatwoot webhook**
   - Set webhook URL to: `https://your-api.com/webhooks/chatwoot`
   - Set webhook secret in CHATWOOT_WEBHOOK_SECRET env var
   - Enable events: message_created, conversation_status_changed

### Environment Configuration

**Essential Variables:**
```bash
# Database
DATABASE_URL=postgresql://user:password@localhost:5432/chatbot

# Chatwoot Integration
CHATWOOT_API_BASE_URL=https://chatwoot.example.com
CHATWOOT_WEBHOOK_SECRET=your-webhook-secret
CHATWOOT_ACCESS_TOKEN=your-api-token
CHATWOOT_INBOX_ORG_MAPPING={"inbox_1":"org-uuid-1"}

# Queue
REDIS_URL=redis://localhost:6379

# AI Processing
AI_CONFIDENCE_THRESHOLD=0.70
AI_MAX_CONTEXT_MESSAGES=10
```

See [project-overview-pdr.md](./project-overview-pdr.md) for full configuration details.

## Core Concepts

### Multi-Tenancy with RLS

The system uses PostgreSQL Row Level Security (RLS) to isolate tenant data:

```typescript
// All queries automatically filtered to user's organization
const contacts = await prisma.chatbotContact.findMany();
// Equivalent to: WHERE organization_id = 'user-org-id'
```

**How it works:**
1. Organization context extracted from request headers
2. Prisma middleware sets RLS context variable
3. Database enforces filtering at query level
4. No cross-tenant data access possible

### Webhook Processing

Chatwoot sends real-time events to your API:

```
Chatwoot Event → /webhooks/chatwoot → Signature Validation
  ↓
Event Router → Service Handler → Database (with RLS)
  ↓
Queue AI Job (if message) → Async Processing
  ↓
AI Response → Chatwoot API → Customer sees reply
```

**Supported Events:**
- `message_created`: Customer or agent message
- `conversation_status_changed`: Status update
- `conversation_updated`: Metadata change

### AI Processing Pipeline

```
1. Customer sends message in Chatwoot
2. Webhook triggers AI processing job
3. Job loads conversation history
4. AI service generates response with confidence
5. If confidence >= 70%: Send response back
6. If confidence < 70%: Mark for human review
```

## Common Tasks

### Deploy to Production

```bash
# Build
npm run build

# Test
npm run test

# Deploy (your deployment command)
npm run deploy
```

### Debug Issues

1. **Check logs**
   ```bash
   npm run start:dev
   # Look for ERROR or WARN messages
   ```

2. **Test webhook**
   ```bash
   curl -X POST http://localhost:3000/webhooks/chatwoot \
     -H "Content-Type: application/json" \
     -H "X-Chatwoot-Signature: <your-hmac>" \
     -d '{"event":"message_created","message_id":123}'
   ```

3. **Monitor queue**
   - Check Redis for pending jobs
   - Review job logs in application

4. **Database inspection**
   ```bash
   # Use Prisma Studio
   npx prisma studio
   ```

### Add New Feature

1. **Update schema** in `prisma/schema.prisma`
2. **Create migration**: `npx prisma migrate dev`
3. **Implement service** in `src/modules/` or `src/integrations/`
4. **Add tests** in `test/`
5. **Update documentation** in `docs/`
6. **Create PR** with detailed description

## Architecture Highlights

### 🏗️ Modular Design
- Feature-based modules
- Clear separation of concerns
- Easy to test and extend

### 🔒 Security First
- HMAC webhook validation
- Database-level RLS
- Secret management
- No sensitive data in logs

### ⚡ High Performance
- Async processing with queues
- Optimized database queries
- Efficient RLS policies
- Caching strategies

### 📊 Observable
- Comprehensive logging
- Performance metrics
- Error tracking
- Health checks

## Technology Stack

| Component | Technology |
|-----------|-----------|
| Framework | NestJS |
| Database | PostgreSQL |
| ORM | Prisma |
| Queue | Bull + Redis |
| Validation | class-validator |
| Testing | Jest |
| API | RESTful with DTOs |

## Support & Contributing

### Getting Help

1. **Check documentation**: Start with relevant docs in this folder
2. **Review examples**: Look at test files for usage examples
3. **Check changelog**: See project-changelog.md for recent changes
4. **Ask team**: Reach out to engineering team for complex issues

### Contributing

1. Read [Code Standards](./code-standards.md)
2. Follow project structure
3. Write tests for new features
4. Update documentation
5. Submit PR for review

### Reporting Issues

- **Bug Report**: Include steps to reproduce, expected vs actual
- **Feature Request**: Explain use case and benefit
- **Documentation**: Point out unclear or missing sections

## Resources

### Internal Documentation
- [System Architecture](./system-architecture.md)
- [Code Standards](./code-standards.md)
- [Chatwoot Integration Guide](./integrations/chatwoot-integration.md)
- [Database Guide](./database/database-guide.md)

### External References
- [NestJS Documentation](https://docs.nestjs.com)
- [Prisma Documentation](https://www.prisma.io/docs)
- [Chatwoot API Docs](https://developers.chatwoot.com)
- [Bull Queue Documentation](https://docs.bullmq.io)
- [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)

## Contact

**Project Lead**: [Team Lead Name]
**Engineering Team**: Development Team
**Product Manager**: [PM Name]

---

## Quick Reference

### Important Commands

```bash
# Development
npm run start:dev          # Start dev server with hot reload
npm run build              # Build production code
npm run test               # Run tests
npm run test:cov          # Test with coverage

# Database
npx prisma migrate dev     # Create and apply migration
npx prisma migrate deploy  # Apply migrations (production)
npx prisma db seed         # Seed development data
npx prisma studio         # Open database GUI

# Linting
npm run lint              # Check code style
npm run format            # Format code
```

### Important Endpoints

```
POST /webhooks/chatwoot          # Chatwoot webhook receiver
GET  /health                     # Health check
POST /api/conversations/:id      # Create conversation
GET  /api/conversations/:id      # Get conversation
POST /api/messages               # Create message
GET  /api/organizations/:id      # Get organization
```

### Database Tables (Chatwoot Integration)

- `chatwoot_contacts` - Contact information
- `chatwoot_conversations` - Conversation threads
- `chatwoot_messages` - Individual messages
- `attachments` - File attachments

All tables have RLS policies for tenant isolation.

---

**Documentation Version**: 1.0.0
**Last Updated**: May 15, 2026
**Next Review**: May 20, 2026
