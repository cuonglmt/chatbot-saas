# Phase 06: Sentiment Analysis

**Priority**: P2 - Medium
**Status**: Pending
**Estimated Effort**: 1.5 days
**Dependencies**: None

## Context

Zendesk va Intercom dan dau ve sentiment analysis. He thong da co AI conversation analysis (ConversationAnalyzerService) nhung chi extract issues, khong track sentiment.

**Market Reference**: Zendesk Intelligent Triage (auto sentiment), Intercom (conversation tone).

## Key Insights

- ConversationAnalyzerService da co LLM call - co the them sentiment extraction vao cung prompt
- ChatwootConversation da co aiConfidenceAvg - co the them sentimentScore
- Approach: piggyback on existing LLM call, them sentiment vao analysis output

## Requirements

### Functional
1. Sentiment per conversation: positive, neutral, negative, frustrated
2. Sentiment score: -1.0 to 1.0 (negative to positive)
3. Sentiment tracked per message (optional) and aggregated per conversation
4. Urgency detection: calm, concerned, urgent, angry
5. Analytics: sentiment distribution, trend, by ASM, by category

## Architecture

### Integration Points
```
Option A (Recommended): Extend ConversationAnalyzer prompt
  - Add sentiment fields to IssueData output
  - Zero extra LLM calls
  - Sentiment extracted alongside issue data

Option B: Separate sentiment call (NOT recommended - extra cost/latency)
```

## Related Code Files

### Files to Modify
- `apps/api/src/ai-engine/conversation-analyzer.service.ts` - Add sentiment to prompt + output
- `apps/api/prisma/schema.prisma` - Add sentiment fields
- `apps/api/src/scheduler/ticket-scheduler.service.ts` - Store sentiment
- `apps/api/src/modules/analytics/analytics-tickets.service.ts` - Sentiment analytics

### Files to Create
- `apps/web/src/components/dashboard/sentiment-section.tsx`

## Implementation Steps

### Step 1: Add fields to schema
```prisma
// In ChatwootConversation:
sentimentScore   Float?   @map("sentiment_score")   // -1.0 to 1.0
sentimentLabel   String?  @map("sentiment_label")    // positive/neutral/negative/frustrated
urgencyLevel     String?  @map("urgency_level")      // calm/concerned/urgent/angry

// In JiraTicket:
sentimentScore   Float?   @map("sentiment_score")
sentimentLabel   String?  @map("sentiment_label")
urgencyLevel     String?  @map("urgency_level")
```

### Step 2: Update ConversationAnalyzer prompt
Add to existing JSON output:
```json
{
  "issues": [...],
  "sentiment": {
    "score": 0.3,
    "label": "neutral",
    "urgency": "concerned",
    "reason": "Customer is concerned about data sync delays"
  }
}
```

### Step 3: Update TicketSchedulerService
- Extract sentiment from analysis result
- Store on ChatwootConversation + JiraTicket

### Step 4: Add analytics endpoint
```
GET /api/v1/analytics/sentiment/distribution - positive/neutral/negative counts
GET /api/v1/analytics/sentiment/trend        - sentiment over time
```

### Step 5: Frontend
- Dashboard: sentiment distribution donut chart
- Conversation list: sentiment emoji indicator
- Ticket detail: sentiment badge

## Todo List

- [ ] Add sentiment fields to ChatwootConversation and JiraTicket
- [ ] Run prisma migrate
- [ ] Update ConversationAnalyzer prompt to extract sentiment
- [ ] Update response parser to handle sentiment data
- [ ] Store sentiment in TicketSchedulerService pipeline
- [ ] Add sentiment analytics endpoints
- [ ] Create sentiment dashboard widget
- [ ] Add sentiment indicator to conversation/ticket lists
- [ ] Test: verify sentiment extraction accuracy

## Success Criteria
- Every analyzed conversation has sentiment score and label
- Zero additional LLM calls (piggyback on existing analysis)
- Analytics show sentiment trends
- ASMs can filter/sort by sentiment urgency

## Risk Assessment
- **Low Risk**: Minimal code changes, reuses existing LLM infrastructure
- **Accuracy**: Depends on LLM quality, may need prompt tuning
- **Backward Compatible**: New fields nullable, existing data unaffected
