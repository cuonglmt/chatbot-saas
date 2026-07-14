# Project Overview & Product Development Requirements (PDR)

## Project Vision

Build a multi-tenant AI Chatbot SaaS platform optimized for Vietnamese customer service teams. The platform integrates with Chatwoot to provide intelligent, confidence-based message routing, automatic customer context understanding, and knowledge base augmentation.

## High-Level Goals

1. **Intelligent Message Handling**: AI-powered responses with 70%+ confidence routing
2. **Multi-Tenant Isolation**: Database-level security with PostgreSQL RLS
3. **Chatwoot Integration**: Seamless webhook-based synchronization
4. **Scalable Architecture**: Async job processing with Bull + Redis
5. **Vietnamese Optimization**: Native support for Vietnamese language processing

## Core Features

### Phase 1: Multi-Tenant Foundation (COMPLETE)

**Status**: Implemented

**Features**:
- PostgreSQL with uuid-ossp and pgvector extensions
- Row Level Security (RLS) for tenant isolation
- Prisma ORM with custom RLS middleware
- Organization and Department models
- User management with role-based access

**Database Tables**:
- `organizations`
- `departments`
- `users`
- `knowledge_base`

**Success Criteria**:
- ✅ Multi-tenant queries enforce organization context
- ✅ RLS policies prevent cross-tenant access
- ✅ All tables have proper indexes and constraints

### Phase 2: Chatwoot Integration (COMPLETE)

**Status**: Implemented

**Features**:
- Webhook endpoint with HMAC signature validation
- Contact synchronization from Chatwoot
- Conversation and message tracking
- Attachment handling
- Chatwoot API integration for sending responses

**Database Tables**:
- `chatwoot_contacts`: Store Chatwoot contact identities
- `chatwoot_conversations`: Link Chatwoot conversations to internal system
- `chatwoot_messages`: Message history with AI metadata
- `attachments`: File attachment tracking

**Webhook Events Supported**:
- `message_created`: Incoming customer/agent messages
- `conversation_status_changed`: Status updates (open, resolved, etc.)
- `conversation_updated`: Metadata changes

**Success Criteria**:
- ✅ All webhook events processed without data loss
- ✅ HMAC signature validation prevents unauthorized access
- ✅ Contact synchronization maintains referential integrity
- ✅ Conversation history tracks correctly
- ✅ Tenant isolation enforced on all operations

### Phase 3: AI Processing (COMPLETE)

**Status**: Implemented

**Features**:
- Bull + Redis queue for async message processing
- AI Message Processor with conversation context loading
- Confidence-based routing (70% threshold)
- Mock AI service with Vietnamese responses
- Learning response tracking

**Architecture**:
- Queue name: `ai-response`
- Job type: `process-message`
- Configurable concurrency and retries
- Max context: 10 recent messages

**Processing Pipeline**:
1. Webhook receives customer message
2. AiMessageProcessor queued asynchronously
3. Load conversation history (up to 10 messages)
4. Call AI service with context
5. If confidence >= 70%: Send response via Chatwoot API
6. If confidence < 70%: Mark for human review
7. Store learning response for future training

**Success Criteria**:
- ✅ Messages processed without blocking webhook
- ✅ Confidence threshold correctly filters responses
- ✅ Conversation context properly loaded
- ✅ AI responses sent back to Chatwoot successfully
- ✅ Learning responses captured for analytics
- ✅ Job retries handle temporary failures

### Phase 4: Knowledge Base (PLANNED)

**Status**: Schema prepared, implementation pending

**Planned Features**:
- Knowledge base document management
- Semantic search with pgvector embeddings (768 dimensions)
- Category and tag organization
- Notion integration for content sync
- Access control (organization, department, private)

**Success Criteria**:
- KB documents searchable by semantic similarity
- Notion sync maintains content freshness
- Access policies prevent unauthorized access

### Phase 5: SLA & Analytics (PLANNED)

**Status**: Schema prepared, implementation pending

**Planned Features**:
- SLA policy management
- Response time tracking
- Conversation analytics
- Agent performance metrics
- First response time (FRT) monitoring
- Resolution time (RT) tracking

**Success Criteria**:
- SLA violations detected and reported
- Analytics dashboard populated accurately
- Real-time metrics available

### Phase 6: Learned Responses (PLANNED)

**Status**: Schema prepared, implementation pending

**Planned Features**:
- Q&A pair extraction from conversations
- Vector embeddings for semantic matching
- Manual knowledge base curation
- Conversation-based learning

**Success Criteria**:
- Learned responses improve AI accuracy over time
- Similar questions matched to known answers
- Agent feedback captured for model refinement

## Technical Architecture

### Technology Stack

| Component | Technology | Purpose |
|-----------|-----------|---------|
| Framework | NestJS | API server, dependency injection, modules |
| Database | PostgreSQL | Data persistence with RLS |
| ORM | Prisma | Database access, migration management |
| Queue | Bull | Async job processing |
| Cache/Queue | Redis | Bull queue backend, session storage |
| AI | MockAiService | Response generation (replaceable) |
| Validation | class-validator | Input validation and DTO support |
| Auth | JWT (future) | User authentication |
| API Client | Axios | Chatwoot API calls |

### Key Architectural Decisions

#### 1. PostgreSQL Row Level Security (RLS)

**Decision**: Use database-level RLS for tenant isolation

**Rationale**:
- Prevents accidental cross-tenant data access
- Works across all queries regardless of application code
- Database enforces security at lowest level
- Minimal performance overhead

**Implementation**:
- RLS policies on all tenant-scoped tables
- Prisma middleware sets `app.current_user_id` for context
- Organization context extracted from request headers

#### 2. Bull + Redis for Async Processing

**Decision**: Use Bull job queue instead of synchronous processing

**Rationale**:
- Webhooks respond quickly (no blocking)
- AI processing happens asynchronously
- Automatic retries for transient failures
- Scalable with multiple workers
- Message persistence via Redis

**Configuration**:
- Configurable concurrency per deployment
- Dead letter queue for failed jobs
- Exponential backoff retry strategy

#### 3. Confidence-Based Routing

**Decision**: Only send AI responses when confidence >= 70%

**Rationale**:
- Prevents low-quality automated responses
- Reduces customer frustration
- Escalates uncertain cases to humans
- Configurable threshold per organization

**Implementation**:
- AI service returns confidence score (0-1)
- Processor checks threshold before sending
- Low-confidence cases logged for review

#### 4. Chatwoot Webhook Architecture

**Decision**: Webhook-driven sync instead of polling

**Rationale**:
- Real-time data synchronization
- Reduced API calls and latency
- Event-driven architecture is maintainable
- HMAC signature validation ensures security

**Events Handled**:
- Customer messages → Queue AI processing
- Agent messages → Update conversation metadata
- Status changes → Track conversation lifecycle

#### 5. NestJS Module Organization

**Decision**: Organized modules by feature domain

**Rationale**:
- Clear separation of concerns
- Chatwoot integration isolated in dedicated module
- Queue processing as global module
- Easy to test individual modules

**Module Structure**:
```
root
├── ChatwootModule (integrations/chatwoot)
├── QueueModule (global)
├── AiEngineModule
└── Feature modules (auth, conversations, etc.)
```

## Non-Functional Requirements

### Performance

| Metric | Target | Implementation |
|--------|--------|-----------------|
| Webhook response time | < 100ms | Async queue processing |
| AI processing latency | < 5s | Configurable context limit |
| Database query | < 50ms | Proper indexes, RLS policies |
| API availability | 99.5% | Health checks, monitoring |

### Scalability

- **Horizontal**: Stateless NestJS services
- **Vertical**: Redis-backed queue distribution
- **Database**: RLS scales linearly with organization count
- **Concurrent users**: Limited by connection pool

### Reliability

- **Message loss**: Zero - Bull persists jobs in Redis
- **Duplicate processing**: Idempotent job handlers
- **Failure recovery**: Automatic retries with backoff
- **Data integrity**: Transactions for multi-table operations

### Security

- **Tenant isolation**: RLS at database level
- **Webhook validation**: HMAC-SHA256 signatures
- **Secret management**: Environment variables
- **Data encryption**: TLS for API, Redis ACLs
- **Error handling**: No sensitive data in error messages

### Monitoring & Observability

- Logger output for all significant operations
- Health check endpoints
- Queue job metrics
- Database performance monitoring
- Error tracking and alerting

## Development Phases & Timeline

### Timeline Overview

```
Phase 1 ✓ Foundation & Multi-Tenancy (May 1-5)
Phase 2 ✓ Chatwoot Integration (May 6-12)
Phase 3 ✓ AI Processing (May 12-15)
Phase 4 → Knowledge Base (May 16-25)
Phase 5 → SLA & Analytics (May 26-31)
Phase 6 → Learning System (June 1-10)
```

### Definition of Done (Per Phase)

1. **Code Complete**: All files implemented per spec
2. **Tests Passing**: Unit + integration tests >= 80% coverage
3. **Documentation**: Code comments, API docs, README
4. **Code Review**: Peer reviewed and approved
5. **Deployed**: To staging environment
6. **Validated**: Feature acceptance criteria met

## Success Metrics

### Phase 2 (Chatwoot Integration)

- ✅ 100% webhook event processing (no loss)
- ✅ < 2ms database operation latency
- ✅ Zero cross-tenant data leaks
- ✅ HMAC validation prevents unauthorized calls

### Phase 3 (AI Processing)

- ✅ AI responses sent for 70%+ confident messages
- ✅ 0 duplicate message processing
- ✅ < 5s average AI response latency
- ✅ Queue job success rate > 99%

### Phase 4+ (Future)

- Knowledge base search latency < 200ms
- SLA violations detected within 1 minute
- Learned responses improve accuracy by 10%+

## Known Limitations & Future Work

### Current Limitations

1. **Mock AI Service**: Placeholder implementation
   - Replace with real AI model when available
   - Add vector embedding support
   - Implement context-aware summarization

2. **Webhook Retries**: Not yet implemented
   - Need exponential backoff strategy
   - Track webhook failure rates
   - Manual retry mechanism

3. **File Storage**: Attachments tracked but not stored
   - Need S3/cloud storage integration
   - Implement file size limits
   - Add virus scanning

4. **Knowledge Base**: Schema ready but feature incomplete
   - Need semantic search implementation
   - Notion sync pending
   - Access control policies needed

### Future Enhancements

1. **Real AI Service Integration**
   - LLM API integration (OpenAI, Claude, etc.)
   - Multi-model support
   - Fine-tuning on learned responses

2. **Advanced Analytics**
   - Conversation sentiment analysis
   - Agent productivity metrics
   - Customer satisfaction tracking

3. **Customization**
   - Per-organization AI model
   - Custom knowledge base per department
   - Branded customer portal

4. **Multi-Channel**
   - WhatsApp integration
   - Facebook Messenger support
   - Custom channel APIs

## Risk Assessment

### Technical Risks

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Redis failure | Queue jobs lost | Persistent storage, backups |
| RLS policy bugs | Data leakage | Comprehensive testing, audit queries |
| AI latency | User experience | Configurable timeout, graceful fallback |
| Database scaling | Query performance | Proper indexes, partitioning strategy |

### Operational Risks

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Chatwoot API downtime | Messages not sent | Exponential backoff, offline queue |
| Knowledge base gaps | Low confidence | Manual curation, feedback loop |
| Webhook event loss | Missing data | Delivery confirmation, audit logs |

## Acceptance Criteria Summary

### Chatwoot Integration Feature

**Feature**: Receive Chatwoot webhooks and synchronize conversation data

**Acceptance Criteria**:
1. Webhook endpoint receives all event types
2. HMAC signature validation passes
3. Contact data stored with no loss
4. Conversation history maintained accurately
5. Multi-tenant isolation enforced
6. Attachment metadata captured
7. API calls to Chatwoot succeed
8. Errors logged appropriately
9. Database queries optimized
10. No performance degradation

### AI Processing Feature

**Feature**: Process customer messages with AI and send responses to Chatwoot

**Acceptance Criteria**:
1. Messages queued asynchronously
2. Conversation context loaded correctly
3. AI confidence score returned
4. Responses sent only if confident (>= 70%)
5. Low-confidence cases marked for human review
6. Learning responses captured
7. Job retries on failure
8. Database transactions maintain consistency
9. Performance metrics logged
10. All edge cases handled

## Contact & Governance

### Project Owner
- Product Manager: TBD
- Technical Lead: TBD
- QA Lead: TBD

### Decision Making
- Feature additions: Product Manager approval
- Architecture changes: Technical Lead consensus
- Release decisions: All leads agreement

### Change Log
- Last updated: May 15, 2026
- Version: 1.0
- Status: Active Development
