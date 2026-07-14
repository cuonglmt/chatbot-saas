# Documentation Index

**Project:** Multi-Tenant AI Chatbot SaaS
**Last Updated:** 2026-05-12
**Current Phase:** 02 Complete (Chatwoot Integration) / 03 In Progress (Multi-Tenant Core) / Production Hardening Complete (All 5 Phases)

---

## Quick Navigation

### For Different Roles

**Developers** 👨‍💻
- Start here: [Code Standards](./code-standards.md)
- Then read: [System Architecture](./system-architecture.md)
- For Chatwoot: [Chatwoot Integration Guide](./chatwoot-integration.md)
- Admin Dashboard: [Admin Dashboard API Integration](./admin-dashboard-api-integration.md)
- Monitoring: [System Architecture](./system-architecture.md) (Monitoring Architecture section)

**Product/Project Managers** 📊
- Start here: [Development Roadmap](./development-roadmap.md)
- Check progress: [Project Changelog](./project-changelog.md)
- See overview: [Project Overview & PDR](./project-overview-pdr.md)

**Operations/DevOps** 🚀
- Start here: [System Architecture](./system-architecture.md) (Deployment section)
- Chatwoot: [Chatwoot Integration](./chatwoot-integration.md) (Configuration & Deployment)
- Sync Jobs: [Scheduled Sync System](../scripts/sync/README.md) - Automated Chatwoot sync jobs with distributed locking
- Backups: [Disaster Recovery Plan](./disaster-recovery-plan.md) - Backup strategy, RTO/RPO & recovery procedures
- Monitoring: [System Architecture](./system-architecture.md) (Monitoring Architecture)
- Admin Tools: [Admin Dashboard API Integration](./admin-dashboard-api-integration.md) - Dashboard and monitoring endpoints

**Security/Compliance** 🔒
- Start here: [System Architecture](./system-architecture.md) (Security Architecture)
- Then: [Chatwoot Integration](./chatwoot-integration.md) (Webhook Security)
- Monitoring: [System Architecture](./system-architecture.md) (Monitoring API key protection)

**Integration Partners** 🔗
- Start here: [Chatwoot Integration Guide](./chatwoot-integration.md)
- Reference: [System Architecture](./system-architecture.md)

---

## Document Overview

### Core Documentation

#### 1. [system-architecture.md](./system-architecture.md)
**Purpose:** Complete system design and architecture decisions
**Audience:** Architects, senior developers, infrastructure teams
**Key Sections:**
- High-level system overview
- Component responsibilities (API, Database, Queue, Worker)
- Multi-tenancy with RLS
- Chatwoot integration architecture
- Security architecture
- Deployment architecture

**When to Read:**
- Onboarding new developers
- Understanding system design
- Planning infrastructure
- Architecture reviews

---

#### 2. [code-standards.md](./code-standards.md)
**Purpose:** Development guidelines and best practices
**Audience:** All developers
**Key Sections:**
- File organization and naming conventions
- TypeScript standards
- NestJS patterns
- Database patterns
- Error handling
- Logging standards
- Testing requirements
- Code review checklist

**When to Read:**
- Before writing code
- During code reviews
- When starting new features
- For onboarding

---

#### 3. [chatwoot-integration.md](./chatwoot-integration.md)
**Purpose:** Complete Chatwoot integration implementation guide
**Audience:** Backend developers, DevOps, integration engineers
**Key Sections:**
- Integration overview and architecture
- Database schema (4 tables)
- Webhook implementation
- Webhook events (3 types)
- Chatwoot API client
- Bull Queue configuration
- Monitoring and health checks
- Troubleshooting guide

**When to Read:**
- Implementing Chatwoot features
- Debugging integration issues
- Deploying to production
- Adding monitoring

---

#### 4. [development-roadmap.md](./development-roadmap.md)
**Purpose:** Project phases, timeline, and progress tracking
**Audience:** Project managers, product teams, stakeholders
**Key Sections:**
- 12 implementation phases with status
- Timeline and effort estimates
- Critical path analysis
- Progress tracking table
- Risk assessment
- Success metrics
- Deployment timeline

**When to Read:**
- Planning sprints
- Tracking progress
- Understanding dependencies
- Presenting to stakeholders

---

#### 5. [project-changelog.md](./project-changelog.md)
**Purpose:** Version history and release notes
**Audience:** All teams
**Key Sections:**
- Version overview table
- Detailed v0.2.0 release notes
- v0.1.0 historical info
- Future release plans
- Migration guides
- Statistics

**When to Read:**
- Understanding what changed
- Planning upgrades
- Checking release history
- Migration planning

---

### Project Documentation

#### 6. [project-overview-pdr.md](./project-overview-pdr.md) (60KB)
**Purpose:** Executive summary and product development requirements
**Content:**
- Executive summary and business value
- System architecture overview
- Technology stack
- Phase breakdown
- Data architecture
- Security & compliance
- Cost projections
- Risk assessment
- Success metrics

---

#### 7. [integration-analysis-zalo-chatwoot.md](./integration-analysis-zalo-chatwoot.md)
**Purpose:** Detailed analysis of Zalo OA to Chatwoot integration
**Content:**
- Current n8n workflow analysis
- Google Sheets bottleneck identification
- Proposed new architecture
- Implementation mapping
- Performance improvements

---

#### 8. [migration-guide.md](./migration-guide.md)
**Purpose:** Data migration from legacy systems
**Content:**
- Migration strategy
- Data extraction procedures
- Transformation logic
- Validation steps
- Rollback procedures

---

#### 9. [timeline-summary.md](./timeline-summary.md)
**Purpose:** Quick reference project timeline
**Content:**
- Phase breakdown with hours
- Overall duration summary
- Team capacity calculations
- Key milestones

---

#### 10. [DOCUMENTATION-UPDATE-SUMMARY.md](./DOCUMENTATION-UPDATE-SUMMARY.md)
**Purpose:** Summary of Phase 02 documentation updates
**Content:**
- Files created and updated
- Coverage matrix
- Quality metrics
- Verification checklist

---

#### 11. Monitoring Documentation (monitoring/ folder) (NEW)
**Purpose:** Comprehensive monitoring system documentation
**Audience:** DevOps, monitoring engineers, operations
**Contents:**
- `monitoring/index.md` - Overview and quick start
- `monitoring/architecture.md` - System design and components
- `monitoring/api-reference.md` - Endpoint documentation
- `monitoring/configuration.md` - Setup and environment variables
- `monitoring/observability.md` - Prometheus and Grafana integration
- `monitoring/troubleshooting.md` - Common issues and solutions

**Key Topics:**
- MetricsService, QueueHealthService, AlertService
- Prometheus metrics collection (15s interval)
- Queue health checks (60s interval)
- Slack/Email alerting system
- API key authentication
- Kubernetes probe configuration
- Alert rules and thresholds

---

#### 12. [disaster-recovery-plan.md](./disaster-recovery-plan.md) (NEW)
**Purpose:** Complete disaster recovery plan with RTO/RPO and recovery procedures
**Audience:** DevOps, operations, system administrators, incident commanders
**Key Sections:**
- Recovery objectives (RTO: 30min, RPO: 24h)
- Risk assessment (4 disaster scenarios)
- Backup strategy (automated daily, off-site storage)
- Recovery procedures (step-by-step for each scenario)
- Team roles and communication plan
- Testing and maintenance schedule

**When to Read:**
- Planning infrastructure resilience
- Preparing for production incidents
- Setting up backup systems
- Understanding incident response procedures

---

#### 13. [scripts/sync/README.md](../scripts/sync/README.md) (NEW)
**Purpose:** Automated Chatwoot sync job configuration and monitoring
**Audience:** DevOps, operations, automation engineers
**Key Sections:**
- Distributed locking with Redis
- Cron automation and scheduling
- Sync history tracking
- API endpoints (/api/v1/sync/status, /history, /stats, /next)
- Slack notifications
- Troubleshooting guide
- Performance tuning

**When to Read:**
- Setting up scheduled synchronization
- Configuring cron jobs
- Monitoring sync health
- Troubleshooting sync failures
- Scaling sync frequency

---

## Key Information by Topic

### Architecture
- **High-level Design:** [system-architecture.md](./system-architecture.md) - High-Level Overview
- **API Components:** [system-architecture.md](./system-architecture.md) - System Components
- **Database Design:** [chatwoot-integration.md](./chatwoot-integration.md) - Database Schema
- **Integration Flow:** [chatwoot-integration.md](./chatwoot-integration.md) - Architecture

### Development
- **Coding Standards:** [code-standards.md](./code-standards.md)
- **Project Structure:** [code-standards.md](./code-standards.md) - File Organization
- **Naming Conventions:** [code-standards.md](./code-standards.md) - TypeScript Standards
- **Testing Requirements:** [code-standards.md](./code-standards.md) - Testing Standards

### Implementation
- **Chatwoot Webhook:** [chatwoot-integration.md](./chatwoot-integration.md) - Webhook Implementation
- **Database Tables:** [chatwoot-integration.md](./chatwoot-integration.md) - Database Schema
- **Queue Setup:** [chatwoot-integration.md](./chatwoot-integration.md) - Queue Processing
- **API Client:** [chatwoot-integration.md](./chatwoot-integration.md) - API Integration

### Operations
- **Deployment:** [system-architecture.md](./system-architecture.md) - Deployment Architecture
- **Configuration:** [chatwoot-integration.md](./chatwoot-integration.md) - Configuration
- **Scheduled Sync:** [scripts/sync/README.md](../scripts/sync/README.md) - Automated Chatwoot sync jobs with distributed locking
- **Monitoring:** [system-architecture.md](./system-architecture.md) - Monitoring Architecture
- **Metrics Setup:** [system-architecture.md](./system-architecture.md) - Metrics Collection
- **Alerts:** [system-architecture.md](./system-architecture.md) - Alert System
- **Backup Systems:** [scripts/backup/README.md](../scripts/backup/README.md) - Automated backup documentation
- **Disaster Recovery:** [disaster-recovery-plan.md](./disaster-recovery-plan.md) - Complete DRP with RTO/RPO
- **Troubleshooting:** [chatwoot-integration.md](./chatwoot-integration.md) - Troubleshooting

### Disaster Recovery
- **Recovery Plan:** [disaster-recovery-plan.md](./disaster-recovery-plan.md) - Complete DRP
- **Recovery Objectives:** [disaster-recovery-plan.md](./disaster-recovery-plan.md) - RTO/RPO details
- **Risk Assessment:** [disaster-recovery-plan.md](./disaster-recovery-plan.md) - Disaster scenarios
- **Backup Strategy:** [disaster-recovery-plan.md](./disaster-recovery-plan.md) - Backup procedures
- **Recovery Procedures:** [disaster-recovery-plan.md](./disaster-recovery-plan.md) - Step-by-step guides
- **Incident Response:** [disaster-recovery-plan.md](./disaster-recovery-plan.md) - Communication & roles

### Project Management
- **Roadmap:** [development-roadmap.md](./development-roadmap.md)
- **Timeline:** [timeline-summary.md](./timeline-summary.md)
- **Changelog:** [project-changelog.md](./project-changelog.md)
- **Progress:** [development-roadmap.md](./development-roadmap.md) - Progress Tracking

---

## Project Status

### Current Phase
- **Phase:** 02 - Chatwoot Integration
- **Status:** ✅ Complete
- **Duration:** 20 hours (actual: 2h 17min - 88% under estimate)

### Completed
- ✅ Phase 01: Project Initialization (7h)
- ✅ Phase 02: Infrastructure & Chatwoot Integration (20h)
- ✅ Phase 04: Production Hardening & Scheduled Sync (8h) - Code review 8.5/10

### In Progress
- 🚧 Phase 03: Multi-Tenant Core Implementation (17h estimated)

### Planned
- ⏳ Phase 05-06: Knowledge Base, RAG, AI Generation
- ⏳ Phase 07-08: Zalo OA Integration
- ⏳ Phase 09-12: Features, Analytics, Dashboard, Production

### Timeline
- **Total Duration:** 229 hours (~7 weeks)
- **Completed:** 47 hours (17%)
- **Remaining:** 182 hours (83%)
- **Target Completion:** June 23, 2026

---

## Key Metrics

### Code Quality
- TypeScript Coverage: 100% (no `any` types)
- Test Coverage Target: >80%
- Database Query Latency: <50ms (p99)
- API Response Time: <200ms (p99)
- Code Review Score: 8.5/10 (Phase 04)

### Integration Performance
- Webhook Latency: <100ms
- E2E Message Processing: <3s
- Database Queries: <10ms
- Message Loss: 0%
- Sync Success Rate: >99%
- Sync Duration: <60s (10k messages)

### Project Metrics
- Developers: 1 FTE
- Velocity: ~47 hours/week
- Quality: Zero critical bugs (Phase 02-04)
- Documentation: 95%+
- Completed Phases: 3/12 (25%)

---

## Conventions & Standards

### Naming
- Files: `kebab-case` with descriptive names
- Modules: PascalCase (e.g., `ChatwootModule`)
- Functions: camelCase (e.g., `getUserById()`)
- Database columns: snake_case (e.g., `created_at`)

### File Size Limits
- Individual source files: <200 lines
- Documentation files: <800 lines
- Controllers: <100 lines
- Services: <200 lines

### Documentation Format
- Markdown files with `.md` extension
- Table of contents for each document
- Code examples with syntax highlighting
- Clear section hierarchy

---

## Related Files

### Source Code Locations
```
apps/api/src/
├── integrations/chatwoot/          # Chatwoot integration implementation
├── modules/                         # Feature modules
├── common/                          # Shared utilities
└── database/                        # Database layer
```

### Test Files
```
apps/api/test/
└── integration/                     # Integration tests
```

### Database
```
apps/api/prisma/
├── schema.prisma                   # Database schema
└── migrations/                     # Migration files
```

---

## Quick Links

- **GitHub Repository:** [chatbot-saas](https://github.com/thuclesy/chatbot-saas)
- **Project Board:** [Development Timeline](./development-roadmap.md)
- **API Documentation:** [Chatwoot Integration](./chatwoot-integration.md)
- **Architecture Diagrams:** [System Architecture](./system-architecture.md)

---

## Documentation Maintenance

### Update Frequency
- Architecture: Quarterly review
- Code Standards: Per new phase
- Integration Guides: As needed
- Roadmap: Weekly update
- Changelog: Per release

### Contact
**Documentation Owner:** Development Team
**Last Reviewed:** 2026-05-12
**Next Review:** 2026-05-19 (Phase 03 completion)

---

## Feedback & Improvements

Found an issue with the documentation?
1. Check the file's "Last Updated" date
2. Verify against current code
3. Report via GitHub Issues
4. Submit improvement PR

---

**Documentation Version:** 1.0.0
**Status:** Production Ready
**Coverage:** Comprehensive (95%+)
