# Phase 04: Notification System

**Priority**: P1 - High
**Status**: Pending
**Estimated Effort**: 2-3 days
**Dependencies**: Phase 01, 02

## Context

Tat ca cac he thong ASM deu co notification. Hien tai he thong KHONG co bat ky hinh thuc notification nao - escalation xay ra nhung khong ai biet cho den khi check dashboard.

**Market Reference**: Zendesk (omnichannel alerts), Salesforce (Einstein alerts), Freshdesk (automations).

## Key Insights

- Khong co notification model/service nao trong codebase
- Frontend da co Bell icon trong DashboardHeader nhung chua co logic
- Can: in-app notifications (real-time) + email notifications (async)
- Approach: database-backed notifications + optional email via SMTP

## Requirements

### Functional
1. In-app notifications: bell icon with unread count, dropdown list
2. Email notifications: configurable per user (opt-in/opt-out per type)
3. Notification types:
   - SLA breach imminent (from Phase 02 predictions)
   - SLA breached
   - Ticket escalated
   - Ticket assigned to you
   - Customer health dropped to critical (Phase 03)
   - New ticket created from conversation
4. Mark as read / mark all as read
5. Notification preferences per user

### Non-Functional
- In-app: polling every 30s (SSE/WebSocket later)
- Email: async via queue (Bull)
- Batch digest: option to receive daily summary instead of individual emails

## Architecture

### Notification Flow
```
Event (SLA breach, escalation, etc.)
  |-> NotificationService.create(type, recipientId, data)
  |-> Save to DB (Notification table)
  |-> If user has email enabled for this type:
      |-> Queue email job (Bull queue)
      |-> EmailService.send(template, to, data)
```

## Related Code Files

### Files to Modify
- `apps/api/prisma/schema.prisma` - Notification, NotificationPreference models
- `apps/api/src/app.module.ts` - Register NotificationModule
- `apps/api/src/modules/sla-risk/sla-breach-updater.service.ts` - Trigger notifications
- `apps/api/src/modules/escalations/auto-escalation.service.ts` - Trigger notifications
- `apps/api/src/scheduler/ticket-scheduler.service.ts` - Trigger on ticket creation
- `apps/web/src/components/dashboard/dashboard-header.tsx` - Bell icon functionality
- `apps/web/src/lib/api-types.ts` - Notification types
- `apps/web/src/lib/api.ts` - Notification API calls

### Files to Create
- `apps/api/src/modules/notifications/notification.service.ts`
- `apps/api/src/modules/notifications/notification.controller.ts`
- `apps/api/src/modules/notifications/notification.module.ts`
- `apps/api/src/modules/notifications/email.service.ts`
- `apps/api/src/modules/notifications/notification-trigger.service.ts`
- `apps/web/src/components/notification-dropdown.tsx`

## Implementation Steps

### Step 1: Prisma models
```prisma
model Notification {
  id             String   @id @default(uuid())
  organizationId String   @map("organization_id")
  recipientId    String   @map("recipient_id")
  type           String   // sla_breach, escalation, ticket_assigned, health_critical, ticket_created
  title          String
  body           String
  data           Json?    // { ticketId, customerId, etc. }
  readAt         DateTime? @map("read_at")
  createdAt      DateTime @default(now()) @map("created_at")

  organization   Organization @relation(fields: [organizationId], references: [id])
  recipient      User         @relation(fields: [recipientId], references: [id])

  @@index([recipientId, readAt])
  @@index([organizationId, createdAt])
  @@map("notifications")
}

model NotificationPreference {
  id             String  @id @default(uuid())
  userId         String  @map("user_id")
  type           String  // notification type
  inApp          Boolean @default(true) @map("in_app")
  email          Boolean @default(false)

  user           User @relation(fields: [userId], references: [id])

  @@unique([userId, type])
  @@map("notification_preferences")
}
```

### Step 2: NotificationService
```typescript
@Injectable()
export class NotificationService {
  async create(orgId: string, recipientId: string, type: string, title: string, body: string, data?: any): Promise<Notification>;
  async createBulk(notifications: CreateNotificationDto[]): Promise<number>;
  async listForUser(userId: string, query: { unreadOnly?: boolean, page?: number }): Promise<PaginatedResponse>;
  async getUnreadCount(userId: string): Promise<number>;
  async markAsRead(id: string, userId: string): Promise<void>;
  async markAllAsRead(userId: string): Promise<number>;
  async getPreferences(userId: string): Promise<NotificationPreference[]>;
  async updatePreference(userId: string, type: string, inApp: boolean, email: boolean): Promise<void>;
}
```

### Step 3: NotificationTriggerService
Centralized trigger points - inject into existing services:
```typescript
@Injectable()
export class NotificationTriggerService {
  async onSlaBreachImminent(ticket: JiraTicket): Promise<void>;
  async onSlaBreached(ticket: JiraTicket): Promise<void>;
  async onEscalationCreated(escalation: Escalation): Promise<void>;
  async onTicketAssigned(ticket: JiraTicket, assigneeId: string): Promise<void>;
  async onHealthCritical(customer: Customer): Promise<void>;
  async onTicketCreated(ticket: JiraTicket): Promise<void>;
}
```

### Step 4: Email service (optional, can defer)
```typescript
@Injectable()
export class EmailService {
  async send(to: string, subject: string, html: string): Promise<void>;
  // Use nodemailer with SMTP config from env
  // Templates: simple HTML with notification data
}
```

### Step 5: API endpoints
```
GET    /api/v1/notifications              - List (paginated, unreadOnly filter)
GET    /api/v1/notifications/unread-count  - Unread count
PATCH  /api/v1/notifications/:id/read     - Mark as read
PATCH  /api/v1/notifications/read-all     - Mark all as read
GET    /api/v1/notifications/preferences  - Get preferences
PATCH  /api/v1/notifications/preferences  - Update preferences
```

### Step 6: Frontend - Notification Dropdown
- Bell icon shows unread count badge
- Click opens dropdown with notification list
- Each item: icon + title + time ago + unread dot
- Click notification -> navigate to relevant page
- "Mark all as read" button
- Polling: refetch unread count every 30s

### Step 7: Integrate triggers
- SlaBreachUpdater: when risk changes to "breached" -> onSlaBreached()
- SlaPredictor: when probability > 70% -> onSlaBreachImminent()
- AutoEscalationService: after autoEscalate() -> onEscalationCreated()
- TicketSchedulerService: after ticket created -> onTicketCreated()
- CustomerHealthService: when status -> "critical" -> onHealthCritical()

## Todo List

- [ ] Add Notification + NotificationPreference models to schema
- [ ] Run prisma migrate
- [ ] Create NotificationService with CRUD + unread count
- [ ] Create NotificationTriggerService
- [ ] Create NotificationController with endpoints
- [ ] Register NotificationModule in AppModule
- [ ] Integrate triggers into SlaBreachUpdater, AutoEscalation, Scheduler
- [ ] Create NotificationDropdown frontend component
- [ ] Update DashboardHeader bell icon with real functionality
- [ ] Add notification preferences UI to Profile/Settings page
- [ ] Create EmailService (optional, can be Phase 2)
- [ ] Test: notifications created on SLA breach
- [ ] Test: unread count correct after mark-as-read

## Success Criteria
- Notifications appear in bell icon when events occur
- Unread count updates in real-time (polling)
- Users can mark as read / mark all as read
- Notification preferences configurable per type
- Email notifications send when enabled

## Risk Assessment
- **Low Risk**: Standard CRUD + events pattern
- **Performance**: Index on recipientId + readAt for fast unread queries
- **Scale**: For >1000 notifications/day, consider cleanup job (delete >90 days old)
