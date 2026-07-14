# Phase 3: Frontend — Sidebar & Navigation Updates

## Context Links
- Research: [Frontend Gap Analysis](./research/researcher-02-frontend-gaps.md)
- Sidebar: `apps/web/src/components/app-sidebar.tsx`
- Route tree: `apps/web/src/routeTree.gen.ts`
- New pages: created in Phase 6

## Overview

**Priority:** P2 — can run in parallel with Phase 2
**Effort:** 30min
**Status:** completed

- Rename sidebar nav group labels to Vietnamese
- Add new nav items: AI Monitoring, Reports, Documents
- Create stub route files for the 3 new pages (Phase 6 fills them in)

## Key Insights

- Current nav group labels: `"VẬN HÀNH"`, `"TRI THỨC & AI"`, `"HỆ THỐNG"` — partially Vietnamese. Update to fully Vietnamese based on design mockup.
- Current "TRI THỨC & AI" has: Knowledge Base, Triggers, Scheduler. AI Monitoring should move here too.
- Reports + Documents → new group `"BÁO CÁO"` or append to existing.
- TanStack Router file-based routing: adding a `.tsx` file in `_authenticated/` auto-registers the route after running `npx tsc` or the dev server.
- `routeTree.gen.ts` is auto-generated — do NOT manually edit it.
- Keep new page stubs minimal: `createFileRoute` + a `<div>` with a title. Phase 6 implements the full page.

## Requirements

- Rename nav groups (Vietnamese):
  - `"VẬN HÀNH"` → `"VẬN HÀNH"` (keep — already correct)
  - `"TRI THỨC & AI"` → `"TRI THỨC & AI"` (keep — already correct, add AI Monitoring item)
  - `"HỆ THỐNG"` → `"HỆ THỐNG"` (keep — add Reports item)
- New nav items:
  - AI Monitoring: `/ai-monitoring`, icon `Brain` (lucide), under "TRI THỨC & AI"
  - Reports: `/reports`, icon `FileBarChart` (lucide), under "HỆ THỐNG"
  - Documents: `/documents`, icon `FileText` (lucide), under "TRI THỨC & AI" or "HỆ THỐNG"

## Architecture

```
apps/web/src/components/app-sidebar.tsx  ← modify navGroups array
apps/web/src/routes/_authenticated/
  ai-monitoring.tsx                       ← new stub (Phase 6 fills in)
  reports.tsx                             ← new stub (Phase 6 fills in)
  documents.tsx                           ← new stub (Phase 6 fills in)
```

## Related Code Files

**Modify:**
- `apps/web/src/components/app-sidebar.tsx` — update `navGroups` array

**Create (stubs):**
- `apps/web/src/routes/_authenticated/ai-monitoring.tsx`
- `apps/web/src/routes/_authenticated/reports.tsx`
- `apps/web/src/routes/_authenticated/documents.tsx`

## Implementation Steps

### Step 1 — Update `app-sidebar.tsx` navGroups

Import new icons: add `Brain`, `FileBarChart`, `FileText` to the lucide-react import.

Update `navGroups` const:
```typescript
const navGroups = [
  {
    label: "VẬN HÀNH",
    items: [
      { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
      { title: "Hội thoại", url: "/conversations", icon: MessageSquare },
      { title: "Tickets", url: "/tickets", icon: Ticket },
      { title: "Khách hàng", url: "/customers", icon: UserCheck },
      { title: "SLA", url: "/sla", icon: Timer },
      { title: "Escalations", url: "/escalations", icon: AlertTriangle },
      { title: "Khối lượng công việc", url: "/workload", icon: BarChart3 },
    ],
  },
  {
    label: "TRI THỨC & AI",
    items: [
      { title: "Knowledge Base", url: "/kb", icon: BookOpen },
      { title: "Tài liệu", url: "/documents", icon: FileText },
      { title: "AI Monitoring", url: "/ai-monitoring", icon: Brain },
      { title: "Triggers", url: "/triggers", icon: Zap },
      { title: "Scheduler", url: "/scheduler", icon: Calendar },
    ],
  },
  {
    label: "HỆ THỐNG",
    items: [
      { title: "Báo cáo & Xuất", url: "/reports", icon: FileBarChart },
      { title: "Đồng bộ", url: "/sync", icon: RefreshCw },
      { title: "Cài đặt", url: "/settings", icon: Settings },
      { title: "Người dùng", url: "/users", icon: Users },
    ],
  },
] as const;
```

Note: rename "Conversations" → "Hội thoại", "Workload" → "Khối lượng công việc", "Sync" → "Đồng bộ", "Settings" → "Cài đặt", "Users" → "Người dùng" for full Vietnamese consistency.

### Step 2 — Create stub `ai-monitoring.tsx`

```typescript
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/ai-monitoring")({
  component: AiMonitoringPage,
});

function AiMonitoringPage() {
  return (
    <div className="mx-auto max-w-7xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Giám sát AI</h1>
      <p className="text-sm text-muted-foreground mt-1">Đang tải...</p>
    </div>
  );
}
```

### Step 3 — Create stub `reports.tsx`

```typescript
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/reports")({
  component: ReportsPage,
});

function ReportsPage() {
  return (
    <div className="mx-auto max-w-7xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Báo cáo & Xuất dữ liệu</h1>
      <p className="text-sm text-muted-foreground mt-1">Đang tải...</p>
    </div>
  );
}
```

### Step 4 — Create stub `documents.tsx`

```typescript
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/documents")({
  component: DocumentsPage,
});

function DocumentsPage() {
  return (
    <div className="mx-auto max-w-7xl p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Tài liệu nội bộ</h1>
      <p className="text-sm text-muted-foreground mt-1">Đang tải...</p>
    </div>
  );
}
```

### Step 5 — Verify route tree regeneration

Start dev server `npm run web:dev` or run `npx tsr generate` (TanStack Router CLI) to regenerate `routeTree.gen.ts`. Verify the 3 new routes appear in the generated file.

## Todo List

- [ ] Add `Brain`, `FileBarChart`, `FileText` to lucide-react import in `app-sidebar.tsx`
- [ ] Update `navGroups` with new items and Vietnamese labels
- [ ] Create `ai-monitoring.tsx` stub
- [ ] Create `reports.tsx` stub
- [ ] Create `documents.tsx` stub
- [ ] Verify dev server starts and 3 new routes are accessible
- [ ] Run `cd apps/web && npm run build` — 0 errors

## Success Criteria

- Sidebar shows 3 new nav items with correct icons
- Navigating to `/ai-monitoring`, `/reports`, `/documents` renders stub pages without 404
- No TypeScript errors in `app-sidebar.tsx`

## Risk Assessment

- Low risk: only modifying nav array + creating minimal stub files
- `as const` on navGroups — adding items with new icon types must be compatible; lucide icons are all `LucideIcon` type so no issue

## Security Considerations

- All new routes sit under `_authenticated` layout — JWT guard applies automatically

## Next Steps

- Phase 6 implements full page content for the 3 stub routes
