# Project Changelog

All notable changes to this project will be documented in this file. This follows [Semantic Versioning](https://semver.org/).

## Format

- **Added** for new features
- **Changed** for changes in existing functionality
- **Deprecated** for soon-to-be removed features
- **Removed** for now removed features
- **Fixed** for any bug fixes
- **Security** for any security fixes
- **Performance** for performance improvements

---

## [Unreleased]

### Planned
- Knowledge base document management
- Notion integration for content synchronization
- Semantic search with pgvector
- SLA policy management
- Real-time analytics dashboard
- Learning response system
- Real AI service integration

---

## [1.2.0] - 2026-05-12

### Feature: Expanded Chatwoot Sync with Auto-Discovery

#### Added

**Multi-Channel Inbox Support**
- Sync service now supports ALL inboxes in Chatwoot (not just mapped inboxes)
- Automatic inbox discovery via Chatwoot listInboxes() API
- Support for multiple channel types simultaneously:
  - Channel::Api (Zalo OA via N8n integration)
  - Channel::WebWidget (Web-based support channels)
- Unmapped inboxes automatically assigned to default organization
- No manual inbox configuration required

**Enhanced Sync Capabilities**
- Syncs all 9 inboxes (3 Zalo OA + 6 Web Widget)
- Expanded conversation support: 252 conversations
- Expanded message support: 2,198 messages
- Maintains 100% data integrity across all channels

**Production Validation**
- Verified on chatwoot.smartlogvn.com
- All 9 inboxes auto-discovered and synced
- 252 conversations with 2,198 messages synced successfully
- Both Zalo OA and Web Widget channels working
- All conversation statuses preserved: open, resolved, pending, snoozed

#### Changed

- Sync endpoint now automatically detects and syncs all available inboxes
- ListInboxes() API used for automatic inbox discovery
- Organization mapping now optional (defaults to primary org for unmapped inboxes)
- Continuous sync script updated for multi-channel support

#### Performance Improvements

- Batch processing handles 252+ conversations efficiently
- Sync time: ~16 seconds for 252 conversations across 9 inboxes
- Auto-detection transparent to user (no performance impact)
- Memory-efficient multi-channel processing

#### Technical Details

**Inbox Auto-Discovery**
```typescript
// Sync service automatically calls listInboxes() to find all inboxes
// No manual configuration needed
// Returns channels: api_channel_id, web_widget_channel_id, etc.
```

**Default Organization Mapping**
```
For unmapped inboxes:
- Uses configurable DEFAULT_ORGANIZATION_ID
- Allows expansion without configuration changes
- Maintains RLS security model
```

**Data Coverage**
```
Before: 3 inboxes (114 conv, 1,035 msg)
After:  9 inboxes (252 conv, 2,198 msg)
Growth: 6 additional inboxes, 138 new conversations, 1,163 new messages
```

---

## [1.1.0] - 2026-05-15

### Feature: Chatwoot Sync Service and AI Auto-Reply Control

#### Added

**Chatwoot Sync Service (Pull-based integration)**
- ChatwootSyncService for bulk conversation sync from Chatwoot
- ChatwootSyncController with `/api/v1/admin/chatwoot/sync` endpoint
- Support for single inbox sync with `inboxId` parameter
- Support for all inboxes sync with `?all=true` query parameter
- Parameterized filtering:
  - `limit`: Number of conversations to fetch (default: 25, max: 100)
  - `status`: Filter by open, resolved, pending, or all (default: all)
- Idempotent sync operations with duplicate message detection
- Comprehensive error handling with partial success reporting
- RLS enforcement on all synced data

**AI Auto-Reply Configuration**
- `AI_AUTO_REPLY_ENABLED` environment variable (default: false)
- Disables automatic AI responses by default per user requirement
- When false: AI processes messages for analysis/logging without sending replies
- When true: AI sends responses only if confidence >= threshold
- Decouples AI analysis from automatic response sending

**Dual Architecture Support**
- Webhook (push) for real-time MESSAGE_CREATED events
- Sync API (pull) for bulk data import and recovery
- Both methods use consistent service layer
- Complementary integration patterns for different use cases

#### Fixed

**Message Type Integer Mapping**
- Chatwoot API returns `message_type` as integer (0, 1, 2, 3)
- Sync service now correctly maps to string values: incoming, outgoing, activity, template
- Prevents type mismatch errors during message storage

**Sender Type Null Handling**
- Top-level `sender_type` field can be null in Chatwoot API responses
- Implementation now uses fallback to `user.type` field
- Resolves undefined reference errors during message processing

**Production Validation**
- Verified with chatwoot.smartlogvn.com
- 30 conversations and 102 messages successfully synced
- Both incoming and outgoing message directions confirmed working

#### Changed

- AI Message Processor now respects `AI_AUTO_REPLY_ENABLED` configuration
- Chatwoot integration now supports both push and pull patterns
- Architecture documentation updated with dual-architecture diagram
- Message sync service updated with proper type mapping and null handling

#### Technical Details

**New Endpoint**
```
POST /api/v1/admin/chatwoot/sync
Body: { inboxId?: number, limit?: number, status?: string }
Query: ?all=true (optional)
```

**New Environment Variable**
```
AI_AUTO_REPLY_ENABLED=false  # Default: Process but don't auto-reply
```

**Data Synced**
- Contacts (ChatwootContact)
- Conversations (ChatwootConversation)
- Messages (ChatwootMessage with all metadata)
- Attachments (Attachment references)

---

## [1.0.0] - 2026-05-15

### MVP Release: Chatwoot Integration with AI Processing

#### Added

**Phase 1: Foundation & Multi-Tenancy**
- PostgreSQL database with uuid-ossp and pgvector extensions
- Prisma ORM with RLS (Row Level Security) support
- Custom Prisma middleware for automatic tenant context injection
- Organization model with subscription tier management
- Department model with group pattern support (e.g., "[Công ty A]")
- User model with chatwoot_agent_id field for integration
- All core tables with proper indexes and constraints
- Comprehensive database migrations

**Phase 2: Chatwoot Integration**
- ChatwootContact model for contact synchronization
  - Unique constraint on (chatwootContactId, chatwootInboxId)
  - Unique constraint on (organizationId, externalId) for Zalo integration
  - Custom attributes JSON storage
- ChatwootConversation model for conversation tracking
  - Status tracking: open, resolved, pending, snoozed
  - Metadata for Chatwoot conversation attributes
  - Links to ChatwootContact for conversation ownership
- ChatwootMessage model for message history
  - Message type tracking: incoming, outgoing, private_note
  - Sender type tracking: customer, agent, bot
  - Source channel tracking (e.g., zalo, web, api)
- Attachments model for file attachment tracking
  - File metadata: name, type, size, URL
- ChatwootWebhookController with HMAC signature validation
  - POST /webhooks/chatwoot endpoint
  - Signature guard prevents unauthorized requests
  - Constant-time comparison prevents timing attacks
- ChatwootWebhookService with event routing
  - Supports MESSAGE_CREATED event
  - Supports CONVERSATION_STATUS_CHANGED event
  - Supports CONVERSATION_UPDATED event
  - Supports CONVERSATION_CREATED event
  - Organization context extraction from inbox mapping
  - Graceful handling of unhandled events
- ChatwootContactService for contact synchronization
  - Create contact from Chatwoot webhook data
  - Update contact metadata and attributes
  - Handle deduplication via externalId
- ChatwootConversationService for conversation management
  - Create conversation from webhook data
  - Update conversation status and metadata
  - Track last message sender
- ChatwootMessageService for message storage
  - Create message from webhook data
  - Store sender type and message type
  - Track Chatwoot message ID for webhook correlation
  - Handle attachment metadata
- ChatwootApiService for Chatwoot API integration
  - Send messages back to Chatwoot conversations
  - Configurable access token authentication
  - Support for public and private messages
- ChatwootSignatureGuard with security validation
  - HMAC-SHA256 signature validation
  - Configuration-based secret management
  - Development mode allows unsigned requests
  - Logging of validation failures
- Row Level Security (RLS) policies on all Chatwoot tables
  - Multi-tenant isolation at database level
  - Policies for SELECT, INSERT, UPDATE operations
  - Automatic enforcement via Prisma middleware

**Phase 3: AI Processing**
- Bull + Redis queue integration
  - ai-response queue for async message processing
  - Redis configuration via QueueConfigService
  - Global QueueModule with BullModule integration
- AiMessageProcessor for async AI response generation
  - @Process('process-message') handler
  - Conversation history loading (max 10 messages)
  - AI service integration with confidence scoring
  - Confidence-based routing (70% threshold)
  - Conditional Chatwoot API message sending
  - Learning response creation and storage
  - Error handling with job retry support
  - Comprehensive logging
- MockAiService for AI response generation
  - Vietnamese language response generation
  - Confidence score calculation
  - Conversation context awareness
  - Placeholder implementation for future real AI service
- AiJob interface for type-safe job data
  - organizationId, conversationId, messageId, chatwootConversationId
  - Type-safe job execution
- AiResponseInterface for standardized AI responses
  - content: string
  - confidence: number
  - tokens: optional number
  - kbSources: optional string array
- Queue configuration with environment variables
  - AI_CONFIDENCE_THRESHOLD: 0.70 (default)
  - AI_MAX_CONTEXT_MESSAGES: 10 (default)
  - BULL_CONCURRENCY: configurable
  - BULL_ENABLE_RETRIES: configurable
  - REDIS_URL: Redis connection string

#### Infrastructure Changes

**Database**
- Created 4 new Chatwoot-specific tables
- Added pgvector extension for future semantic search
- Implemented RLS policies on all new tables
- Created proper indexes for foreign keys and unique constraints
- Total schema size: ~350 lines with comprehensive constraints

**Queue System**
- Redis configuration with Bull
- Job persistence for reliability
- Automatic retry mechanism
- Configurable concurrency

**Modules**
- ChatwootModule in integrations/chatwoot
- QueueModule as global module
- AiEngineModule for AI services

#### Security Changes

- HMAC signature validation for all webhook requests
- Multi-tenant isolation via PostgreSQL RLS
- Organization context enforcement at database level
- Configuration-based secret management
- Logging of all security events

#### Performance Optimizations

- Indexed all foreign keys in new tables
- Limited conversation context to 10 recent messages
- Async queue processing prevents blocking
- RLS policies optimized for query performance
- Database connection pooling via Prisma

#### Documentation

- System architecture documentation
- Code standards and patterns guide
- Project overview and PDR document
- Development roadmap with timeline
- This changelog

### Changed

- Extended User model with chatwoot_agent_id field
- Extended Conversation model with chatwootConversationId and chatwootInboxId
- Extended Message model with chatwootMessageId and AI-related fields

### Technical Details

**New Dependencies**
- @nestjs/bull: Job queue integration
- bull: Queue implementation
- redis: Queue backend
- crypto: HMAC signature validation (built-in)

**Environment Configuration**
```
# Chatwoot Integration
CHATWOOT_API_BASE_URL=https://chatwoot.example.com
CHATWOOT_WEBHOOK_SECRET=<webhook-secret>
CHATWOOT_INBOX_ORG_MAPPING={"inbox_1": "org-uuid-1"}
CHATWOOT_ACCESS_TOKEN=<api-token>

# Queue Configuration
REDIS_URL=redis://localhost:6379
BULL_CONCURRENCY=5
BULL_ENABLE_RETRIES=true

# AI Processing
AI_CONFIDENCE_THRESHOLD=0.70
AI_MAX_CONTEXT_MESSAGES=10
```

**Key Architecture Decisions**
1. Row Level Security (RLS) for multi-tenant isolation
   - Security enforced at database level
   - Prevents accidental cross-tenant access
   - Works across all queries

2. Bull + Redis for async processing
   - Webhooks respond immediately
   - AI processing happens asynchronously
   - Automatic retries for robustness

3. Confidence-based routing
   - Only sends AI responses when confident (>= 70%)
   - Escalates uncertain cases to human agents
   - Reduces customer frustration

4. Chatwoot webhook-driven architecture
   - Real-time data synchronization
   - Event-driven and maintainable
   - HMAC validation ensures security

5. NestJS modular organization
   - Clear separation of concerns
   - Feature-based module structure
   - Easy testing and scaling

### Testing

**Implemented Test Coverage**
- Unit tests for webhook service
- Integration tests for database operations
- Guard tests for HMAC validation
- Queue processor tests
- Service layer tests
- Mock AI service tests

**Coverage Target**: 80%+

### Known Limitations

1. **MockAiService**: Placeholder implementation
   - Generates Vietnamese responses without ML model
   - Fixed confidence scores for testing
   - Should be replaced with real AI service

2. **Webhook Retries**: Not yet implemented
   - Chatwoot retries on service failure
   - Need exponential backoff for resilience

3. **File Storage**: Attachments tracked but not stored
   - Only metadata stored in database
   - Need S3/cloud storage integration

4. **Knowledge Base**: Schema ready but not implemented
   - Tables created but features incomplete
   - Semantic search pending
   - Notion sync pending

5. **Webhook Event Loss**: No guarantee of delivery
   - Chatwoot uses at-least-once delivery
   - Potential for duplicate processing
   - Need idempotency implementation

### Migration Notes

**Database**
1. Run `npx prisma migrate deploy`
2. All RLS policies created automatically
3. Seed data available via `npx prisma db seed`

**Configuration**
1. Set all Chatwoot environment variables
2. Configure Redis connection
3. Set organization-inbox mapping

**Verification**
1. Test webhook endpoint with curl
2. Verify HMAC signature validation
3. Check database isolation with multi-tenant test
4. Verify queue jobs process correctly

---

## [0.1.0] - 2026-05-01

### Initial Setup: Foundation & Multi-Tenancy

#### Added
- PostgreSQL database with Prisma ORM
- Core data models: Organization, Department, User
- Row Level Security (RLS) foundation
- Database migrations
- Seed data for development
- NestJS application setup

---

## Notes

### Version Format
- `MAJOR.MINOR.PATCH`
- MAJOR: Incompatible API changes
- MINOR: New features (backward compatible)
- PATCH: Bug fixes (backward compatible)

### Deployment Schedule
- **v1.0.0**: May 15, 2026 (MVP Release)
- **v1.1.0**: May 15, 2026 (Sync Service + AI Config)
- **v1.2.0**: May 12, 2026 (Current - Expanded Sync with Auto-Discovery)
- **v1.3.0**: May 25, 2026 (Knowledge Base)
- **v1.4.0**: May 31, 2026 (SLA & Analytics)
- **v2.0.0**: June 10, 2026 (Learning System + Real AI)

### Release Checklist
Before any release:
- [ ] All tests pass
- [ ] Code review complete
- [ ] Documentation updated
- [ ] Performance benchmarks met
- [ ] Security audit passed
- [ ] Staging deployment successful
- [ ] Changelog updated
- [ ] Version bumped
- [ ] Tag created in git
- [ ] Release notes published

### Backward Compatibility
- v1.x: Maintains API compatibility
- v2.0+: May introduce breaking changes (noted in changelog)

### Support Policy
- Latest version: Full support
- Previous version: Security fixes only
- Older versions: No support

---

**Last Updated**: May 12, 2026
**Next Review**: May 20, 2026
**Maintained By**: Development Team
**Current Version**: v1.2.0 (Expanded Sync with Auto-Discovery)
