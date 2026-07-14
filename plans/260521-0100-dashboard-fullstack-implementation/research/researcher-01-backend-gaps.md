# Backend API Gap Analysis — Dashboard Features

## Existing Backend Endpoints

### Analytics (`/analytics`)
- `GET /analytics/tickets/kpi` — total, open, in-progress, SLA-risk, done counts
- `GET /analytics/tickets/distribution` — issue category breakdown with %
- `GET /analytics/tickets/ai-overview` — aiHandled, autoResolved, escalated, aiSuccessRate, aiConfidenceAvg
- `GET /analytics/tickets/frt-by-module` — median FRT per module
- `GET /analytics/sla/kpi` — compliance rate, breached, avgFRT/RT, escalated w/ period comparison
- `GET /analytics/sla/compliance-trend` — daily compliance % + breach count
- `GET /analytics/sla/by-customer-group` — compliance per tier (strategic/key/medium/small)
- `GET /analytics/sla/by-asm` — per-ASM ticket count, breached, compliance %
- `GET /analytics/sla/top-worst-customers` — 5 worst SLA customers
- `GET /analytics/sla/heatmap` — 7x24 SLA compliance grid

### System & Infrastructure
- `GET /health` — basic liveness check (AppController)
- `GET /metrics` — Prometheus text format
- `GET /metrics/json` — Prometheus metrics as JSON
- `GET /health/queue` — Bull queue health

### AI Engine
- `POST /chat/playground` — freeform LLM chat

### Knowledge Base & RAG
- `POST /knowledge-base`, `GET /knowledge-base`, `GET /knowledge-base/:id`, `PATCH /knowledge-base/:id`, `DELETE /knowledge-base/:id`
- `POST /knowledge-base/:id/chunks`, `GET /knowledge-base/:id/chunks`
- `GET /knowledge-base/recommendations/ticket/:ticketId`
- `POST /rag/search` — hybrid vector search
- `GET /rag/stats` — (exists, actual fields TBD)

### ASM / Workload / Escalations
- `GET /asm-workload/balance`, `GET /asm-workload/sla-performance`
- `GET /asm-workload/:asmId/detail`, `GET /asm-workload/:asmId/tickets`
- `GET /escalations`, `GET /escalations/stats`, `GET /escalations/:id`, `POST /escalations`

### Scheduler
- `GET /scheduler/status`, `POST /scheduler/trigger`, `POST /scheduler/enable`

---

## Missing Backend Endpoints Needed

### 1. AI Monitoring (deep metrics) — add to `analytics.controller.ts`
- `GET /analytics/ai/provider-stats` — per-provider call count, success rate, avg latency (primary/fallback/gemini/keyword)
- `GET /analytics/ai/confidence-distribution` — histogram of aiConfidenceAvg buckets
- `GET /analytics/ai/takeover-trend` — daily humanTakeoverCount vs aiHandledCount trend

**Implementation**: New `AnalyticsAiService` or extend `AnalyticsTicketsService`. Data source: `ChatwootConversation` (fields already exist: `aiHandledCount`, `aiConfidenceAvg`, `humanTakeoverCount`). No new DB fields needed; provider-level latency stats would need a new `ai_request_log` table (see §DB Gaps).

### 2. Recurring Ticket Analysis — add to `analytics.controller.ts`
- `GET /analytics/tickets/recurring` — top issue categories/customers with repeat tickets, frequency, avg interval

**Implementation**: SQL GROUP BY on `(customerId, issueCategory)` with count > 1 in `jira_tickets`. No new schema needed.

### 3. Hourly Volume Distribution — add to `analytics.controller.ts`
- `GET /analytics/tickets/hourly-volume` — ticket + conversation count grouped by hour-of-day (0–23)

**Implementation**: Raw `$queryRaw` on `chatwoot_conversations` + `jira_tickets` with `EXTRACT(HOUR FROM created_at)`.

### 4. KB Usage Analytics — add to `analytics.controller.ts`
- `GET /analytics/kb/usage` — total queries, hit rate, top-5 queried KB articles, avg relevance score per period

**Implementation**: Needs a new `KbQueryLog` table (see §DB Gaps). `GET /rag/stats` may partially cover this but has no per-article breakdown.

### 5. System Health (rich dashboard card)
- `GET /health/detail` — structured JSON: DB ping latency, Redis latency, queue depth (Bull), LLM provider reachability, uptime

**Implementation**: New method in existing `MonitoringModule` or extend `AppController`. Sources: Prisma `$queryRaw SELECT 1`, ioredis `ping`, Bull queue `getJobCounts()`.

### 6. Report / Export
- `GET /analytics/export/tickets` — CSV/XLSX download of ticket data for date range
- `GET /analytics/export/sla` — CSV/XLSX SLA compliance report

**Implementation**: New `AnalyticsExportService`. Use `json2csv` or `exceljs`. Stream response with `Content-Disposition: attachment`.

### 7. Scheduler / Pipeline Status (for dashboard widget)
- `GET /scheduler/status` already exists — but it returns only enabled/disabled. Needs: last run time, tickets created last run, error count. **Extend existing endpoint**, don't add new one.

---

## Database Schema Gaps

| Table | Purpose | Key Fields |
|---|---|---|
| `ai_request_log` | Per-LLM-call tracking | `provider`, `model`, `latencyMs`, `success`, `errorCode`, `conversationId`, `createdAt` |
| `kb_query_log` | RAG search tracking per query | `kbId`, `query`, `resultsCount`, `topScore`, `userId`, `createdAt` |

Both are append-only event logs. Without `ai_request_log`, provider-level latency/error stats are impossible. Without `kb_query_log`, KB usage analytics can only report article count, not query hit rate.

The `GET /rag/stats` endpoint exists but its implementation is unknown — may already log some data or return static counts. Needs review before creating `kb_query_log`.

---

## Unresolved Questions

1. What does `GET /rag/stats` actually return? If it already aggregates search stats, `kb_query_log` may not be needed.
2. Does the LLM chain (`conversation-analyzer.service.ts`) log provider calls anywhere? If not, `ai_request_log` is the only path to provider-level metrics.
3. Is there a requirement for real-time (WebSocket/SSE) dashboard updates, or polling every N seconds is acceptable?
4. Export format preference: CSV (simpler) vs XLSX (richer)? Affects dependency choice (`fast-csv` vs `exceljs`).
5. Are hourly-volume and recurring-ticket features needed at launch, or are they lower priority than AI monitoring and system health?
