# Zalo OA + Chatwoot Integration Research & Planning

**Date:** 2026-05-26
**Research Status:** COMPLETE
**Planning Status:** READY FOR IMPLEMENTATION

---

## OVERVIEW

This directory contains comprehensive research and implementation plans for integrating Zalo Official Account (OA) with Chatwoot. The integration enables bidirectional messaging between Zalo users and Chatwoot agents through a webhook-driven architecture.

---

## DOCUMENT INDEX

### 1. **zalo-oa-technical-research.md** (PRIMARY REFERENCE)
   - **Length:** ~800 lines
   - **Audience:** Developers & architects
   - **Content:**
     - Webhook event format (exact JSON structure)
     - Webhook signature verification algorithm (SHA256)
     - Zalo OA send message API endpoint
     - OAuth token management (25-hour lifespan, refresh token mechanism)
     - Rate limits, base URLs, error codes
     - Chatwoot API channel workflow
     - Full integration flow diagram
     - Implementation checklist
     - Production deployment considerations
     - Testing checklist
     - 10 unresolved questions for future research

   **Start here if you need:** Complete technical specifications

### 2. **implementation-plan.md** (DETAILED ROADMAP)
   - **Length:** ~700 lines
   - **Audience:** Project managers & implementers
   - **Content:**
     - 10 implementation phases (database → testing → deployment)
     - Architecture diagram
     - File creation checklist (with code templates)
     - Module structure
     - Error handling strategy
     - Monitoring & metrics design
     - Testing strategy (unit + integration + manual)
     - Timeline estimate (~12.5 days)
     - Rollout strategy
     - Success criteria
     - Tech stack reference

   **Start here if you need:** Step-by-step implementation path

### 3. **quick-reference.md** (COPY-PASTE CODE)
   - **Length:** ~500 lines
   - **Audience:** Developers implementing
   - **Content:**
     - Production-ready code snippets (Node.js/TypeScript)
     - Signature verification (Zalo + Chatwoot)
     - Token management with auto-refresh
     - API calls with error handling
     - Chatwoot contact/conversation creation
     - Exponential backoff retry logic
     - Database schema (Prisma)
     - Environment variables template
     - Logging & metrics code
     - Local testing with curl

   **Start here if you need:** Ready-to-use code to copy

---

## KEY FINDINGS

### Webhook Event Structure
```json
{
  "event_name": "user_send_message",
  "timestamp": "1602560967477",
  "app_id": "YOUR_APP_ID",
  "oa_id": "YOUR_OA_ID",
  "user_id": "ZALO_USER_ID",
  "message_id": "unique_msg_id",
  "message": {
    "text": "User message content"
  }
}
```

### Webhook Security
- **Header:** `X-ZEvent-Signature`
- **Algorithm:** SHA256(appId + rawBody + timestamp + oaSecretKey)
- **Critical:** Use raw body bytes, NOT parsed JSON

### Token Management
- **Lifespan:** 25 hours
- **Strategy:** Refresh every 23 hours (cron job)
- **Refresh Token:** Single-use, 3-month validity
- **Endpoint:** `https://oauth.zaloapp.com/v4/oa/access_token`

### Send Message
- **Endpoint:** `https://openapi.zalo.me/v3.0/oa/message/cs`
- **Auth:** Bearer token
- **Rate Limit:** 100 req/min (burst), 10 req/sec (sustained)
- **Retry:** Exponential backoff on 429 (rate limited)

### Chatwoot Integration
- Create contact → Create conversation → Send message
- Verify callback with `X-Chatwoot-Webhook-Signature` header
- Source ID = Zalo user ID for conversation tracking

---

## CRITICAL SECURITY NOTES

1. **NEVER** use parsed JSON for signature verification - use raw body buffer
2. **NEVER** log access tokens - only log refresh events
3. **Encrypt tokens at rest** in database
4. **Use HTTPS only** for all webhook endpoints
5. **Rate-limit webhook endpoint** to prevent DoS
6. **Implement request timeout** (suggest 30 sec max)
7. **Use constant-time comparison** for signature verification

---

## IMPLEMENTATION TIMELINE

| Phase | Task | Duration | Priority |
|-------|------|----------|----------|
| 1 | Database models & migrations | 1 day | P0 |
| 2 | Zalo token & API services | 2 days | P0 |
| 3 | Webhook handler & signature verification | 1 day | P0 |
| 4 | Chatwoot contact/conversation creation | 2 days | P0 |
| 5 | Chatwoot callback handler | 1 day | P0 |
| 6 | Token refresh cron & auto-refresh | 1 day | P0 |
| 7 | Error handling & rate limiting | 1 day | P1 |
| 8 | Module setup & integration | 0.5 day | P1 |
| 9 | Testing (unit + integration + e2e) | 2 days | P0 |
| 10 | Documentation & deployment guide | 1 day | P2 |
| **TOTAL** | | **~12.5 days** | |

---

## RECOMMENDED APPROACH

### Phase 0: Setup (Day 0)
- [ ] Create Zalo OA in staging environment
- [ ] Get API credentials (app_id, app_secret, oa_secret_key)
- [ ] Create Chatwoot API channel
- [ ] Get Chatwoot API token & webhook secret
- [ ] Configure database for zalo_* tables

### Phase 1-5: Core Implementation (Days 1-6)
- [ ] Implement Zalo webhook handler with signature verification
- [ ] Implement token management (OAuth 2.0 flow + auto-refresh)
- [ ] Implement Chatwoot contact/conversation creation
- [ ] Implement bidirectional message sync
- [ ] Test with real Zalo OA account

### Phase 6-8: Polish (Days 7-9)
- [ ] Implement error handling & rate limiting
- [ ] Add comprehensive logging & metrics
- [ ] Write unit tests (target >80% coverage)
- [ ] Write integration tests
- [ ] Performance testing & optimization

### Phase 9-10: Release (Day 10-11)
- [ ] Manual QA with real conversations
- [ ] Security audit
- [ ] Deploy to staging
- [ ] 1-week monitoring
- [ ] Deploy to production
- [ ] Update documentation

---

## SUCCESS METRICS

- Webhook latency: < 500ms (p95)
- Token refresh: 100% success rate
- Message delivery: > 99% success rate
- Test coverage: > 80%
- Uptime: > 99.5%
- Zero critical security issues

---

## NEXT STEPS

1. **Read:** Start with `zalo-oa-technical-research.md` (Section 1-4 minimum)
2. **Understand:** Review architecture diagram & integration flow
3. **Plan:** Review `implementation-plan.md` phases 1-3
4. **Code:** Start Phase 1 using `implementation-plan.md` + `quick-reference.md`
5. **Test:** Implement test cases alongside code
6. **Review:** Have senior dev review Phase 1-2 implementations

---

## UNRESOLVED QUESTIONS

1. Multi-tenant contact isolation (email uniqueness)
2. File/media message webhook payload structure
3. Conversation state sync between Zalo & Chatwoot
4. User profile lazy-loading strategy
5. Message delivery/read receipts from Zalo
6. Custom field mapping between systems

See `zalo-oa-technical-research.md` Section 10 for details.

---

## RESOURCES

### Official Documentation
- Zalo OA API: https://developers.zalo.me/docs/api/official-account-api-230
- Zalo OAuth: https://developers.zalo.me/community/
- Chatwoot API: https://developers.chatwoot.com/
- Chatwoot API Channel: https://www.chatwoot.com/hc/user-guide/articles/1677839703-how-to-create-an-api-channel-inbox

### Code Examples
- Zalo Node SDK: https://github.com/tungnguyentien/zalo-node-sdk
- Zalo PHP SDK: https://github.com/zaloplatform/zalo-php-sdk
- n8n Workflow: https://n8n.io/workflows/8675-automated-zalo-oa-token-management-with-oauth-and-webhook-integration/

---

## FOLDER STRUCTURE

```
plans/260526-1716-zalo-oa-webhook-chatwoot-integration/
├── README.md (this file)
├── zalo-oa-technical-research.md (MAIN REFERENCE)
├── implementation-plan.md (DETAILED ROADMAP)
├── quick-reference.md (CODE SNIPPETS)
└── [future: reports/, diagrams/]
```

---

## DOCUMENT MAINTENANCE

- **Last Updated:** 2026-05-26
- **Maintainer:** Research Agent
- **Review Schedule:** Before each implementation phase
- **Update Trigger:** When Zalo API changes or new integration requirements emerge

---

## HOW TO USE THIS RESEARCH

**For Architects:**
1. Read README (this file)
2. Review `zalo-oa-technical-research.md` Sections 1-5
3. Review architecture diagram in `implementation-plan.md`

**For Project Managers:**
1. Read README (this file)
2. Review timeline in `implementation-plan.md`
3. Use phases as sprint planning guide

**For Frontend Developers:**
1. Review `zalo-oa-technical-research.md` Section 6 (Chatwoot Integration)
2. Check `quick-reference.md` Section 4 (Chatwoot API calls)

**For Backend Developers:**
1. Start with `zalo-oa-technical-research.md` (all sections)
2. Follow `implementation-plan.md` in order
3. Copy code from `quick-reference.md` as needed
4. Implement tests per Section 9 of research doc

**For QA/Testing:**
1. Review testing checklist in `zalo-oa-technical-research.md` Section 9
2. Review test cases in `implementation-plan.md` Phase 9
3. Use curl commands in `quick-reference.md` Section 10 for manual testing

---

**Ready to start implementing?** Begin with Phase 1 in `implementation-plan.md`
