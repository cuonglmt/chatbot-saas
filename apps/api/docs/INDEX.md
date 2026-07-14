# Documentation Index

Quick reference for all documentation files.

## Start Here

**New to the project?** → [README.md](./README.md)

## Main Documentation

| Document | Purpose | Audience | Lines |
|----------|---------|----------|-------|
| [README.md](./README.md) | Project overview & quick start | Everyone | 275 |
| [system-architecture.md](./system-architecture.md) | Technical design & components | Engineers | 430 |
| [code-standards.md](./code-standards.md) | Coding patterns & guidelines | Developers | 520 |
| [project-overview-pdr.md](./project-overview-pdr.md) | Vision, features, requirements | Product/Eng | 580 |
| [development-roadmap.md](./development-roadmap.md) | Timeline & progress tracking | PM/Leads | 520 |
| [project-changelog.md](./project-changelog.md) | Release notes & version history | Everyone | 780 |
| [DOCUMENTATION-SUMMARY.md](./DOCUMENTATION-SUMMARY.md) | Docs overview & structure | Everyone | 750 |

## Specialized Guides

| Document | Purpose | Read When |
|----------|---------|-----------|
| [integrations/chatwoot-integration.md](./integrations/chatwoot-integration.md) | Webhook setup & API usage | Integrating with Chatwoot |
| [database/database-guide.md](./database/database-guide.md) | Schema, RLS, migrations | Working with database |

## By Audience

### Frontend/UI Developers
1. [README.md](./README.md) - Quick start
2. [system-architecture.md](./system-architecture.md) - Understand API design
3. [project-overview-pdr.md](./project-overview-pdr.md) - Feature specifications

### Backend Developers
1. [README.md](./README.md) - Quick start
2. [code-standards.md](./code-standards.md) - **READ FIRST** - Coding patterns
3. [system-architecture.md](./system-architecture.md) - Architecture details
4. [database/database-guide.md](./database/database-guide.md) - Database queries
5. [integrations/chatwoot-integration.md](./integrations/chatwoot-integration.md) - If working on Chatwoot

### Database Engineers
1. [database/database-guide.md](./database/database-guide.md) - **START HERE**
2. [system-architecture.md](./system-architecture.md) - Data model context
3. [code-standards.md](./code-standards.md) - Prisma patterns section

### DevOps/Operations
1. [system-architecture.md](./system-architecture.md) - Architecture overview
2. [database/database-guide.md](./database/database-guide.md) - Database setup
3. [README.md](./README.md) - Deployment section

### Integration Engineers
1. [integrations/chatwoot-integration.md](./integrations/chatwoot-integration.md) - **START HERE**
2. [system-architecture.md](./system-architecture.md) - Integration context
3. [README.md](./README.md) - Quick reference

### Project Managers
1. [development-roadmap.md](./development-roadmap.md) - **START HERE**
2. [project-overview-pdr.md](./project-overview-pdr.md) - Requirements & features
3. [project-changelog.md](./project-changelog.md) - Version tracking

### QA/Testers
1. [project-overview-pdr.md](./project-overview-pdr.md) - Acceptance criteria
2. [integrations/chatwoot-integration.md](./integrations/chatwoot-integration.md) - Testing section
3. [system-architecture.md](./system-architecture.md) - System flow understanding

## By Task

### I need to...

**...set up the project**
→ [README.md](./README.md) - Getting Started section

**...understand the architecture**
→ [system-architecture.md](./system-architecture.md)

**...write code**
→ [code-standards.md](./code-standards.md) - MUST READ

**...work with the database**
→ [database/database-guide.md](./database/database-guide.md)

**...integrate Chatwoot**
→ [integrations/chatwoot-integration.md](./integrations/chatwoot-integration.md)

**...track project progress**
→ [development-roadmap.md](./development-roadmap.md)

**...understand requirements**
→ [project-overview-pdr.md](./project-overview-pdr.md)

**...see what's new**
→ [project-changelog.md](./project-changelog.md)

**...onboard a new team member**
→ Start with [README.md](./README.md), then role-specific docs above

**...troubleshoot an issue**
→ See troubleshooting sections in:
- [integrations/chatwoot-integration.md](./integrations/chatwoot-integration.md) - Webhook issues
- [database/database-guide.md](./database/database-guide.md) - Database issues
- [system-architecture.md](./system-architecture.md) - Architecture questions

## Document Details

### README.md
- Project overview
- Quick start guide
- Getting help
- Common tasks
- Technology stack
- Quick reference

### system-architecture.md
- Architecture diagram
- Component descriptions
- Data model
- RLS explanation
- Integration flows
- Security details
- Configuration
- Deployment notes

### code-standards.md
- Project structure
- Naming conventions
- NestJS patterns (Service, Controller, DTO, Guard)
- Chatwoot patterns
- Error handling
- Logging standards
- Testing
- Prisma practices

### project-overview-pdr.md
- Vision & goals
- Features (6 phases)
- Technical architecture
- Non-functional requirements
- Timeline
- Success metrics
- Risks & limitations
- Acceptance criteria

### development-roadmap.md
- Timeline overview
- Phase breakdown
- Dependencies
- Blockers
- Resource allocation
- Quality gates
- Progress tracking
- Communication plan

### project-changelog.md
- Semantic versioning
- Release v1.0.0
- Features added
- Changes made
- Known limitations
- Migration notes

### integrations/chatwoot-integration.md
- Webhook setup
- Event specifications
- API methods
- Data sync flows
- Error handling
- Best practices
- Troubleshooting
- Testing examples

### database/database-guide.md
- Database setup
- Schema overview
- RLS policies
- Migrations
- Query optimization
- Performance tips
- Maintenance
- Troubleshooting

## Key Concepts Quick Reference

**Multi-Tenancy**: [system-architecture.md](./system-architecture.md#core-components) + [database/database-guide.md](./database/database-guide.md#row-level-security-rls)

**Webhooks**: [integrations/chatwoot-integration.md](./integrations/chatwoot-integration.md#webhook-setup)

**AI Processing**: [system-architecture.md](./system-architecture.md#3-ai-message-processor)

**RLS Policies**: [database/database-guide.md](./database/database-guide.md#row-level-security-rls)

**Queue System**: [system-architecture.md](./system-architecture.md#2-queue-system-bull--redis)

**Code Patterns**: [code-standards.md](./code-standards.md#nestjs-module-architecture)

## File Locations in Code

**Services**: `src/integrations/chatwoot/` & `src/queue/`
**Database**: `prisma/schema.prisma` & `prisma/migrations/`
**Configuration**: `.env` file

See [code-standards.md](./code-standards.md#project-structure) for complete structure.

## Updates & Maintenance

**Last Updated**: May 15, 2026
**Next Review**: May 20, 2026
**Version**: 1.0.0

Documentation is maintained with each code change. See [DOCUMENTATION-SUMMARY.md](./DOCUMENTATION-SUMMARY.md) for maintenance plan.

## Help & Support

- **Quick questions**: Check README.md or relevant guide
- **Code questions**: See code-standards.md
- **Database questions**: See database-guide.md
- **Integration questions**: See chatwoot-integration.md
- **Project questions**: See development-roadmap.md

---

**Total Documentation**: 6,140+ lines across 9 files
**Total Time to Onboard**: 2-4 hours depending on role
**Last Verified**: May 15, 2026
