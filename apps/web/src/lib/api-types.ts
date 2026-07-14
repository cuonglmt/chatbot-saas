export type Role = "admin" | "agent" | "viewer";

// ===== Auth & Users =====
export interface User {
  id: string;
  email: string;
  fullName: string | null;
  role: string;
  organizationId: string;
  departmentId: string | null;
  chatwootAgentId: string | null;
  settings: Record<string, unknown>;
  createdAt: string;
  lastActive: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface ApiError {
  statusCode: number;
  message: string | string[];
  error: string;
}

export interface ListUsersQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  role?: Role;
  departmentId?: string;
}

export interface CreateUserDto {
  email: string;
  password: string;
  fullName: string;
  role: Role;
  departmentId?: string;
  chatwootAgentId?: string;
}

export interface UpdateUserDto {
  fullName?: string;
  email?: string;
  role?: Role;
  departmentId?: string;
  chatwootAgentId?: string;
}

// ===== Departments =====
export interface Department {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  settings: Record<string, unknown>;
  canAccessSharedKb: boolean;
  createdAt: string;
  _count?: { users: number };
}

export interface ListDepartmentsQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

export interface CreateDepartmentDto {
  name: string;
  slug?: string;
  settings?: Record<string, unknown>;
}

export interface UpdateDepartmentDto {
  name?: string;
  slug?: string;
  settings?: Record<string, unknown>;
}

// ===== Conversations (Chatwoot) =====
export interface ChatwootConversation {
  id: string;
  organizationId: string;
  contactId: string;
  chatwootConversationId: string;
  chatwootInboxId: string;
  status: string;
  assigneeId: string | null;
  priority: string | null;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
  resolvedAt: string | null;
  aiHandledCount: number;
  aiConfidenceAvg: number | null;
  humanTakeoverCount: number;
  ticketCreated: boolean;
  jiraIssueKey: string | null;
  contact?: ChatwootContact;
}

export interface ChatwootContact {
  id: string;
  chatwootContactId: string;
  name: string | null;
  email: string | null;
  phoneNumber: string | null;
}

export interface ChatwootMessage {
  id: string;
  chatwootMessageId: string | null;
  content: string | null;
  messageType: string;
  senderType: string | null;
  senderName: string | null;
  createdAt: string;
  // "zalo-group" = an ASM/OA reply merged in from the Zalo group thread (not a Chatwoot message).
  source?: string | null;
}

// ===== Jira Tickets =====
export interface JiraTicket {
  id: string;
  organizationId: string;
  conversationId: string | null;
  jiraIssueKey: string;
  jiraIssueId: string | null;
  customerName: string;
  customerIdJira: string;
  summary: string;
  description: string | null;
  priority: string;
  issueType: string;
  status: string;
  picIdJira: string;
  assigneeId: string | null;
  // ASM fields
  customerId: string | null;
  asmId: string | null;
  module: string | null;
  issueCategory: string | null;
  issueSubCategory: string | null;
  // Jira native select fields (mirrored for display)
  teamPic: string | null;
  jiraCategory: string | null;
  jiraTicketType: string | null;
  slaRisk: string | null;
  slaBreachAt: string | null;
  pendingAt: string | null;
  // Timestamps
  timeRaised: string;
  timeResponse: string | null;
  timeCompleted: string | null;
  isDuplicate: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListTicketsQuery {
  page?: number;
  limit?: number;
  status?: string;
  conversationId?: string;
  customerName?: string;
  module?: string;
  priority?: string;
  issueCategory?: string;
  asmId?: string;
  customerId?: string;
  slaRisk?: string;
  search?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface CreateTicketDto {
  projectKey?: string;
  conversationId?: string;
  customerName: string;
  customerIdJira: string;
  summary: string;
  description?: string;
  priority: string;
  issueType?: string;
  picIdJira: string;
  assigneeId?: string;
  labels?: string[];
  startDate?: string;
  dueDate?: string;
}

export interface UpdateTicketDto {
  summary?: string;
  description?: string;
  priority?: string;
  status?: string;
  assigneeId?: string;
  picIdJira?: string;
}

export interface TicketStats {
  total: number;
  open: number;
  inProgress: number;
  completed: number;
  waitingCustomer?: number;
  slaRisk?: number;
  escalated?: number;
  pendingTooLong?: number;
}

// ===== Knowledge Base =====
export interface KnowledgeBaseDoc {
  id: string;
  organizationId: string;
  departmentId: string | null;
  title: string;
  content: string;
  contentType: string;
  language: string;
  sourceType: string;
  status: string;
  category: string | null;
  tags: string[];
  visibility: string;
  createdAt: string;
  updatedAt: string;
  chunks?: KnowledgeChunk[];
}

export interface KnowledgeChunk {
  id: string;
  content: string;
  tokenCount: number;
  chunkIndex: number;
}

export interface ListKbQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  category?: string;
  departmentId?: string;
}

export interface CreateKbDto {
  title: string;
  content: string;
  contentType?: string;
  language?: string;
  sourceType?: string;
  category?: string;
  tags?: string[];
  visibility?: string;
  departmentId?: string;
}

// ===== SLA Policies =====
export type SlaPriorityKey = "critical" | "high" | "medium" | "low";
export type SlaStateKey = "on_track" | "at_risk" | "breached";

export interface SlaAlertConfig {
  thresholds: Record<SlaPriorityKey, { mode: "percent" | "minutes"; warnAt: number }>;
  states: Record<SlaStateKey, { label: string; color: string }>;
  notifyOn: SlaStateKey[];
  channels: { inApp: boolean; email: boolean; slack: boolean };
  count247: SlaPriorityKey[];
}

export interface SlaPolicy {
  id: string;
  organizationId: string;
  name: string;
  isDefault: boolean;
  frtCritical: number;
  frtHigh: number;
  frtMedium: number;
  frtLow: number;
  rtCritical: number;
  rtHigh: number;
  rtMedium: number;
  rtLow: number;
  agentResponseTime?: number;
  clockMode?: "business" | "calendar";
  afterHoursTargets?: Partial<
    Record<SlaPriorityKey, { frt: number | "next_business_day"; rt: number }>
  > | null;
  businessHours?: Record<string, unknown>;
  autoEscalateBeforeBreach?: boolean;
  escalateBufferMinutes?: number;
  alertConfig?: Partial<SlaAlertConfig> | Record<string, never>;
  alertsEnabled?: boolean;
  createdAt: string;
  updatedAt?: string;
}

// ===== Notifications =====
export interface Notification {
  id: string;
  organizationId: string;
  userId: string | null;
  type: string; // 'sla_at_risk' | 'sla_breached' | 'escalation'
  severity: "info" | "warning" | "critical";
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

// ===== Scheduler =====
export interface SchedulerStatus {
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunResult: {
    processed: number;
    created: number;
    skipped: number;
    failed: number;
  } | null;
  cronExpression: string;
}

// ===== Sync =====
export interface SyncStatus {
  isRunning: boolean;
  currentJobId: string | null;
  timestamp: string;
}

export interface SyncHistoryEntry {
  id: string;
  startedAt: string;
  completedAt: string | null;
  status: string;
  conversationsFetched: number;
  conversationsUpdated: number;
  messagesFetched: number;
  errors: number;
  durationMs: number;
}

export interface SyncStats {
  organizationId: string;
  statistics: Record<string, unknown>;
  timestamp: string;
}

// ===== Dashboard =====
export interface DashboardMetrics {
  conversations: { total: number; open: number; resolved: number; pending: number };
  tickets: { total: number; open: number; inProgress: number; done: number };
  avgResponseTime: number;
  resolutionRate: number;
}

// ===== Group routing (Zalo group → Jira PIC/ASM) =====
export interface GroupRouting {
  id: string;
  zaloGroupId: string;
  groupName: string | null;
  system: string | null;
  jiraPicId: string | null;
  asmUserId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  asm?: { id: string; fullName: string | null; email: string } | null;
}

export interface KnownGroup {
  zaloGroupId: string;
  groupName: string;
  system: string | null;
}

export interface CreateGroupRoutingDto {
  zaloGroupId: string;
  groupName?: string;
  system?: string;
  jiraPicId?: string;
  asmUserId?: string;
  isActive?: boolean;
}

export type UpdateGroupRoutingDto = Partial<Omit<CreateGroupRoutingDto, "zaloGroupId">>;
