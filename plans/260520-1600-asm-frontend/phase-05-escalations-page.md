# Phase 5: Escalations Page

## Overview
- **Priority:** P2
- **Effort:** ~1h
- **Status:** pending
- **Depends on:** Phase 1

## Context Links
- Stub: `apps/web/src/routes/_authenticated/escalations.tsx`
- Backend: `GET /api/v1/escalations`, `GET /api/v1/escalations/stats`, `POST /api/v1/escalations`, `PATCH /api/v1/escalations/:id/resolve`
- Escalation model: id, ticketId, reason, reasonDetail, fromStatus, toStatus, resolvedAt, createdAt

## Architecture

Single file, no component extraction needed (list is simpler than customers):

```
apps/web/src/routes/_authenticated/escalations.tsx   (~190 lines)
```

## Page Layout

```
Header row: "Escalations" + stats badges + "Manual Escalation" button
Filter row: Status (All/Active/Resolved) | Reason (All/SLA Breach/Pending/Manual/AI)
Escalation list (card-style rows)
```

## Stats Badges (top of header)

Data from `escalationsApi.stats()` - show inline:
- Total: X | Active: X | Resolved: X

## Escalation List

Each escalation row as a `Card` (not a table - cards are more scannable for this data):

```
[Reason Badge] [Status chip: active/resolved]    [date]
Ticket: AM-123 - Summary text
Reason detail: "SLA breached for strategic customer..."
[Resolve button] (only if active + user has agent/admin role)
```

## Reason Badges

```typescript
const REASON_COLORS = {
  sla_breach: 'bg-red-500/10 text-red-700 border-red-500/30',
  pending_too_long: 'bg-orange-500/10 text-orange-700 border-orange-500/30',
  manual: 'bg-blue-500/10 text-blue-700 border-blue-500/30',
  ai_low_confidence: 'bg-purple-500/10 text-purple-700 border-purple-500/30',
};

const REASON_LABELS = {
  sla_breach: 'SLA Breach',
  pending_too_long: 'Pending Too Long',
  manual: 'Manual',
  ai_low_confidence: 'AI Low Confidence',
};
```

## Manual Escalation Dialog (inline, ~30 lines)

Triggered by "Manual Escalation" button. Uses shadcn `Dialog`:

Fields:
- Ticket ID (text input - user types jiraIssueKey, we need ticketId UUID)
  - Simplification: use a Select that loads from `ticketsApi.list({limit:50, status:'open'})` showing `{jiraIssueKey} - {summary}`
- Reason: Select (manual | sla_breach | pending_too_long | ai_low_confidence)
- Reason Detail: optional Textarea

On submit: `escalationsApi.create({ ticketId, reason, reasonDetail })` → invalidate + toast.

## Resolve Flow

Inline resolve with optional resolution note:
- Click "Resolve" → show small inline form (textarea) or simple confirm
- Use `escalationsApi.resolve(id, { resolution: '' })`
- Keep simple: just a confirm button (no textarea needed for MVP)

## Filters State

```typescript
const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'resolved'>('all');
const [reasonFilter, setReasonFilter] = useState<string>('all');
const [page, setPage] = useState(1);

const { data } = useQuery({
  queryKey: ['escalations', { statusFilter, reasonFilter, page }],
  queryFn: () => escalationsApi.list({
    status: statusFilter !== 'all' ? statusFilter : undefined,
    reason: reasonFilter !== 'all' ? reasonFilter : undefined,
    page,
    pageSize: 20,
  }),
});
```

## Implementation Steps

1. Rewrite `escalations.tsx` with full implementation
2. Manual escalation dialog inline (no separate file - keep under 200 lines total)
3. Resolve mutation inline
4. Run `npx tsc --noEmit`

## Related Code Files

**Rewrite:**
- `apps/web/src/routes/_authenticated/escalations.tsx`

**Reference:**
- `apps/web/src/routes/_authenticated/conversations.tsx` - card-style list pattern

## Todo

- [ ] Rewrite `escalations.tsx`
- [ ] Implement escalation card list with reason badges
- [ ] Implement stats row
- [ ] Implement manual escalation dialog
- [ ] Implement resolve mutation
- [ ] TypeScript check passes

## Success Criteria
- Escalation list renders (empty state if no data)
- Filters work (status, reason)
- Manual escalation creates new record
- Resolve marks escalation as resolved
- File under 200 lines

## Risk
- `escalationsApi.list()` response may nest data: check backend response shape at runtime. Backend service uses `findMany` with pagination - likely `{ data: Escalation[], pagination: {...} }`.
- `escalationsApi.stats()` shape unknown - use `unknown` type with safe access
- Ticket select for manual escalation: loading 50 open tickets may be slow - add `isLoading` state to disable submit button

## Notes
- The `ticket` and `escalatedByUser` joined fields depend on what the backend `list()` includes. Backend likely uses `include: { ticket: true, escalatedByUser: true }`. Implement with optional chaining.
