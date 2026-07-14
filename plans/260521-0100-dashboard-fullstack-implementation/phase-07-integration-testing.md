# Phase 7: Integration Testing & Polish

## Context Links
- All prior phases
- Build commands: `npx tsc --noEmit` (api), `cd apps/web && npm run build` (web)
- Dev: `npm run web:dev` (port 5173), API on port 3000

## Overview

**Priority:** P2
**Effort:** 1h
**Status:** completed

Verify end-to-end data flow for all new features, audit Vietnamese text, check responsive layout, and do a final build verification.

## Key Insights

- Many new endpoints depend on `AiRequestLog` / `KbQueryLog` having real data — test with empty state first (charts should show empty state gracefully, not crash)
- CSV export auth flow must be tested manually (browser can't be automated easily)
- Responsive layout: dashboard uses `lg:grid-cols-3` already — verify new sections fit in 3-col grid at lg breakpoint and stack at mobile
- Vietnamese text audit: check for any remaining English labels that should be Vietnamese per design mockup
- `routeTree.gen.ts` should be re-generated after Phase 3+6 stubs are in place — verify it's up to date

## Requirements

### API Verification
Each new endpoint must return a valid JSON response (or correct error for empty data):

| Endpoint | Expected | Empty State OK? |
|----------|----------|-----------------|
| `GET /analytics/ai/provider-stats` | `[]` or array | Yes |
| `GET /analytics/ai/confidence-distribution` | array of buckets | Yes |
| `GET /analytics/ai/takeover-trend` | array of daily rows | Yes |
| `GET /analytics/tickets/recurring` | array | Yes |
| `GET /analytics/tickets/hourly-volume` | array 24 items | Yes |
| `GET /analytics/kb/usage` | `{ totalQueries, topArticles }` | Yes |
| `GET /health/detail` | `{ db, uptime }` | No — must return |
| `GET /analytics/export/tickets` | CSV bytes, Content-Type: text/csv | No |
| `GET /analytics/export/sla` | CSV bytes, Content-Type: text/csv | No |
| `GET /scheduler/status` | includes `lastRunAt` | Yes (null OK) |

### Frontend Verification
- Dashboard: all 6 sections render, filter changes trigger refetch
- DateRangePicker: switching days updates KPI values
- ASM filter: selecting an ASM updates SLA and ticket sections
- Tier filter: selecting a tier updates SLA section
- Notification bell: renders, no crash
- User avatar: shows initials
- 3 new pages: `/ai-monitoring`, `/reports`, `/documents` all render without errors
- `/reports` CSV download: triggers file download with correct filename
- Sidebar: new nav items render, links work

### Vietnamese Text Audit
Check for English-only labels in:
- Sidebar nav item titles (Phase 3 renamed to Vietnamese)
- Dashboard section headers
- Chart tooltip labels and axis labels
- KPI card labels
- Table column headers
- Error/empty state messages

Flag any remaining English labels as issues for quick fix.

### Responsive Layout Check
Test at:
- Mobile (375px): sections stack to 1 column, header wraps to 2 rows — acceptable
- Tablet (768px): sections in 2-col grid
- Desktop (1280px): sections in 3-col grid, header single row

### Build Verification
```bash
# API
cd apps/api && npx tsc --noEmit
# Web
cd apps/web && npm run build
```

Both must pass with 0 errors.

## Architecture

No new files in this phase. Only fixes, polish, and verification.

## Related Code Files

**Potentially fix:**
- Any file that failed TypeScript checks during prior phases
- Any file with remaining English labels that should be Vietnamese

## Implementation Steps

### Step 1 — Run API Type Check

```bash
cd /Users/thuclesy/chatbot-saas/apps/api && npx tsc --noEmit 2>&1 | head -50
```

Fix any TypeScript errors. Common issues:
- `BigInt` return from `$queryRaw` — wrap with `Number()`
- Missing `@Res()` import from `@nestjs/common` in export endpoints
- Missing `Response` type import from `express` in export endpoints

### Step 2 — Run Web Build

```bash
cd /Users/thuclesy/chatbot-saas/apps/web && npm run build 2>&1 | tail -30
```

Fix any TypeScript/Vite errors. Common issues:
- Missing imports (new API methods not yet added to `api.ts`)
- Props type mismatches in section components after adding `asmId`/`tier` params
- Route not found if `routeTree.gen.ts` is stale

### Step 3 — Manual API Spot Checks

Using curl or browser DevTools with auth token:
```bash
TOKEN="..." # get from browser localStorage
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/analytics/ai/takeover-trend?days=7
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/health/detail
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/analytics/tickets/hourly-volume?days=7
curl -H "Authorization: Bearer $TOKEN" -o /tmp/tickets.csv http://localhost:3000/api/v1/analytics/export/tickets?days=7
```

### Step 4 — Frontend Smoke Test

With dev server running (`npm run web:dev`):
1. Navigate to `/dashboard` — verify all 6 sections render
2. Change days selector from 7 to 30 — verify refetch
3. Select an ASM — verify SLA section updates
4. Navigate to `/ai-monitoring` — verify page renders, charts show (even if empty)
5. Navigate to `/reports` — verify download buttons present
6. Click "Xuất Ticket CSV" — verify file download triggers
7. Navigate to `/documents` — verify KB list renders
8. Check sidebar — verify all new items present with correct icons

### Step 5 — Vietnamese Text Audit

Scan all modified component files for English-only user-facing strings. Key spots:
- Chart axis labels: ensure "Giờ" for hour, "Ngày" for day, etc.
- KPI card labels: all Vietnamese
- Empty state messages: Vietnamese
- Button labels: Vietnamese

Create a list of any remaining English strings to fix.

### Step 6 — Fix Issues Found

Address all issues found in Steps 1–5 before declaring phase complete.

## Todo List

- [ ] `cd apps/api && npx tsc --noEmit` — 0 errors
- [ ] `cd apps/web && npm run build` — 0 errors
- [ ] Spot-check all 9 new API endpoints return expected shape
- [ ] Verify `GET /health/detail` returns `{ db, uptime }`
- [ ] Verify CSV download endpoints return `text/csv`
- [ ] Manual dashboard smoke test (all 6 sections, filter changes)
- [ ] Manual new pages smoke test (`/ai-monitoring`, `/reports`, `/documents`)
- [ ] CSV download test in browser
- [ ] Vietnamese text audit — fix any English labels found
- [ ] Responsive layout check at 375px, 768px, 1280px widths

## Success Criteria

- `npx tsc --noEmit` passes in `apps/api/`
- `npm run build` passes in `apps/web/`
- All 9 new endpoints return valid responses for admin user
- Dashboard renders all 6 sections with real data at `/dashboard`
- `/ai-monitoring` page renders without errors
- `/reports` CSV download works in browser
- `/documents` page renders KB list
- No English-only user-facing labels remain in modified components
- Layout does not overflow at 375px mobile width

## Risk Assessment

- `routeTree.gen.ts` may need manual regeneration after adding stub routes — run `npx tsr generate` or restart dev server
- Empty `AiRequestLog` / `KbQueryLog` tables will make provider stats and KB usage endpoints return empty/zero data — this is acceptable, documented as "builds up over time"
- CSV download may fail if `tokenStore` API changed in Phase 6 — test early

## Security Considerations

- Verify all new endpoints require authentication: test that `GET /health/detail` returns 401 without token (currently AppController health endpoint is public — decide if `/health/detail` should also be public or require auth)
  - Recommendation: make `/health/detail` public (no PII, monitoring use) but rate-limit it
- Export endpoints: verify `organizationId` scope — test that a user from org A cannot download org B's data

## Unresolved Questions

1. Should `/health/detail` require JWT auth or be public (for external monitoring probes)?
2. Is the `tokenStore.get()` API in `api-client.ts` accessible externally for the CSV download helper, or is it private?
3. Are there any existing e2e tests that need updating after Phase 3 sidebar renames?
