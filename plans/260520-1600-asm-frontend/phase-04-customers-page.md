# Phase 4: Customers Page

## Overview
- **Priority:** P1
- **Effort:** ~1.5h
- **Status:** pending
- **Depends on:** Phase 1 (stub replaced with full implementation)

## Context Links
- Stub: `apps/web/src/routes/_authenticated/customers.tsx`
- Backend: `GET/POST/PATCH/DELETE /api/v1/customers`, `PATCH /api/v1/customers/:id/assign-asm`
- Customer model: id, name, code, email, phone, tier, isVip, asmId, notes, createdAt

## Architecture

Keep route file under 200 lines by splitting form dialog out:

```
apps/web/src/routes/_authenticated/customers.tsx        (~180 lines, list + filters + table)
apps/web/src/components/customers/
  customer-form-dialog.tsx   (~160 lines)  - create/edit dialog
```

## Page Layout

```
Header: "Customers" + "New Customer" button (admin/agent role only)
Filter row: Search input | Tier select (All/Strategic/Key/Medium/Small) | VIP toggle
Table: paginated customer list
```

## Table Columns

| Column | Display |
|--------|---------|
| Name | `font-medium` + VIP crown icon if isVip |
| Code | `font-mono text-xs text-muted-foreground` |
| Tier | Badge with tier colors (strategic=purple, key=blue, medium=green, small=gray) |
| ASM | ASM user full name or "—" |
| Email | truncated |
| Tickets | link to /tickets?customerId={id} (future) or just count |
| Actions | Edit button (sheet/dialog), Delete button (admin only) |

## Tier Badge Colors

```typescript
const TIER_COLORS = {
  strategic: 'border-purple-500/30 bg-purple-500/10 text-purple-700',
  key: 'border-blue-500/30 bg-blue-500/10 text-blue-700',
  medium: 'border-green-500/30 bg-green-500/10 text-green-700',
  small: 'border-gray-500/30 bg-gray-500/10 text-gray-600',
};
```

## Customer Form Dialog (`customer-form-dialog.tsx`)

Fields:
- Name (required, text)
- Code (optional, text)
- Tier (Select: strategic/key/medium/small)
- Is VIP (Checkbox/Switch)
- ASM (Select from `usersApi.list({pageSize:100})`)
- Email (optional)
- Phone (optional)
- Notes (optional, Textarea)

On submit: `customersApi.create(body)` or `customersApi.update(id, body)`
On success: `queryClient.invalidateQueries(['customers'])` + toast + close dialog.

## Data Fetching

```typescript
const [search, setSearch] = useState('');
const [tier, setTier] = useState<string>('all');
const [page, setPage] = useState(1);

const { data, isLoading } = useQuery({
  queryKey: ['customers', { search, tier, page }],
  queryFn: () => customersApi.list({
    search: search || undefined,
    tier: tier !== 'all' ? tier : undefined,
    page,
    pageSize: 20,
  }),
});

const { data: usersData } = useQuery({
  queryKey: ['users-for-asm'],
  queryFn: () => usersApi.list({ pageSize: 100 }),
});
```

## Delete Flow

Confirmation using inline state (no separate dialog needed):
```typescript
const [deleteId, setDeleteId] = useState<string | null>(null);
// Show AlertDialog when deleteId !== null
```
Use shadcn `AlertDialog` component.

Mutation: `customersApi.remove(id)` → invalidate customers query → toast.

## Assign ASM

When ASM dropdown changes in the form dialog, use `customersApi.assignAsm(id, asmId)` for existing customers (PATCH to dedicated endpoint) instead of generic update, since backend has a dedicated endpoint.

Alternative: for new customers, ASM field is included in create DTO. For existing customers, use update or assignAsm - use update for simplicity (both fields go to PATCH /customers/:id).

## Pagination

Simple `<Button variant="outline">Previous</Button>` / `<Button>Next</Button>` row at bottom, showing `Page X of Y` from `data?.pagination`.

## Implementation Steps

1. Create `apps/web/src/components/customers/` directory
2. Implement `customer-form-dialog.tsx` with React Hook Form (following existing user-form-dialog.tsx pattern)
3. Rewrite `customers.tsx` with full list, filters, table, delete confirm
4. Run `npx tsc --noEmit`

## Related Code Files

**Reference:**
- `apps/web/src/components/user-form-dialog.tsx` - existing form dialog pattern to follow
- `apps/web/src/routes/_authenticated/users.tsx` - existing list+CRUD page pattern

**Rewrite:**
- `apps/web/src/routes/_authenticated/customers.tsx`

**Create:**
- `apps/web/src/components/customers/customer-form-dialog.tsx`

## Todo

- [ ] Study `user-form-dialog.tsx` pattern
- [ ] Create `apps/web/src/components/customers/` directory
- [ ] Implement `customer-form-dialog.tsx`
- [ ] Rewrite `customers.tsx` (under 200 lines)
- [ ] TypeScript check passes

## Success Criteria
- Customer list renders with real data (or empty state)
- Create / Edit / Delete all work with toast feedback
- Tier badge colors render correctly
- VIP crown icon visible on VIP customers
- customers.tsx under 200 lines

## Security Considerations
- Delete button only shown when user role is `admin`
- Create/Edit available to `admin` and `agent` roles
- Use `useAuth()` to check `user.role`
