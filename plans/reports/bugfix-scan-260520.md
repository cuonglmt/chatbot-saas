# Bug/Issue Scan Report - 2026-05-20

## Scan Results & Fix Status

### A. Unused Imports (15 issues) — ALL FIXED
- [x] A1. `app-sidebar.tsx` — removed `UserIcon`
- [x] A2. `app-sidebar.tsx` — removed `Cable`
- [x] A3. `customer-group-table.tsx` — removed `Badge`
- [x] A4. `ticket-detail-sheet.tsx` — removed unused `pr` variable
- [x] A5. `ticket-sidebar.tsx` — removed `Badge`
- [x] A6. `api.ts` — removed `ChatwootConversation`
- [x] A7. `api.ts` — removed `ChatwootMessage`
- [x] A8. `conversations.tsx` — removed `MessageSquare`
- [x] A9. `escalations.tsx` — removed `Clock`
- [x] A10. `escalations.tsx` — removed `CardHeader`, `CardTitle`
- [x] A11. `kb.$id.tsx` — removed `Circle`
- [x] A12. `playground.tsx` — removed `RotateCcw`
- [x] A13. `workload.tsx` — removed `BarChart3`, `Users` (entire import line)
- [x] A14. `ticket-detail-sheet.tsx` — removed unused `getPriority` function

### B. DRY Violations (1 issue) — FIXED
- [x] B1. `num()` duplicated in 5 files → extracted to `src/lib/utils.ts`, all 5 files updated to import from shared

### C. Unimplemented Handlers (1 issue) — FIXED
- [x] C1. `customer-table-row.tsx:95-97` — 3 DropdownMenuItems → added `toast.info("Tính năng đang phát triển")` onClick

### D. Type Safety (as any) — DEFERRED (low priority)
- [ ] D1. `customers.tsx` 4x `as any`
- [ ] D2. `escalations.tsx` 2x `as any`
- [ ] D3. `workload.tsx` 2x `as any`

## Verification
- `tsc --noEmit --noUnusedLocals`: 0 errors
- `vite build`: success
- Files changed: 15
