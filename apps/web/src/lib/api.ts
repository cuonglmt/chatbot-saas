import { apiRequest, tokenStore } from "./api-client";
import { mockApi, isMockMode } from "./mock-api";
import type {
  AuthResponse,
  CreateDepartmentDto,
  CreateKbDto,
  CreateGroupRoutingDto,
  CreateTicketDto,
  CreateUserDto,
  Department,
  GroupRouting,
  KnownGroup,
  JiraTicket,
  KnowledgeBaseDoc,
  ListDepartmentsQuery,
  ListKbQuery,
  ListTicketsQuery,
  ListUsersQuery,
  PaginatedResponse,
  SchedulerStatus,
  SlaPolicy,
  SyncHistoryEntry,
  SyncStats,
  SyncStatus,
  TicketStats,
  UpdateDepartmentDto,
  UpdateGroupRoutingDto,
  UpdateTicketDto,
  UpdateUserDto,
  User,
} from "./api-types";

// ===== Auth =====
export const authApi = {
  async login(email: string, password: string) {
    if (isMockMode()) {
      const res = await mockApi.login(email, password);
      tokenStore.set(res.accessToken, res.refreshToken);
      return res;
    }
    const res = await apiRequest<AuthResponse>("/api/v1/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
    tokenStore.set(res.accessToken, res.refreshToken);
    return res;
  },
  async register(input: {
    email: string;
    password: string;
    fullName: string;
    organizationName: string;
  }) {
    if (isMockMode()) {
      const res = await mockApi.register(input);
      tokenStore.set(res.accessToken, res.refreshToken);
      return res;
    }
    const res = await apiRequest<AuthResponse>("/api/v1/auth/register", {
      method: "POST",
      body: input,
      auth: false,
    });
    tokenStore.set(res.accessToken, res.refreshToken);
    return res;
  },
  logout() {
    tokenStore.clear();
  },
};

// ===== Users =====
export const usersApi = {
  list: (query: ListUsersQuery = {}) =>
    isMockMode()
      ? mockApi.listUsers(query)
      : apiRequest<PaginatedResponse<User>>("/api/v1/users", {
          query: query as Record<string, string | number | undefined>,
        }),
  me: () => (isMockMode() ? mockApi.me() : apiRequest<User>("/api/v1/users/me")),
  updateMe: (body: UpdateUserDto) =>
    isMockMode()
      ? mockApi.updateMe(body)
      : apiRequest<User>("/api/v1/users/me", { method: "PATCH", body }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    isMockMode()
      ? mockApi.changePassword(body)
      : apiRequest<void>("/api/v1/users/me/change-password", { method: "POST", body }),
  get: (id: string) =>
    isMockMode() ? mockApi.getUser(id) : apiRequest<User>(`/api/v1/users/${id}`),
  create: (body: CreateUserDto) =>
    isMockMode()
      ? mockApi.createUser(body)
      : apiRequest<User>("/api/v1/users", { method: "POST", body }),
  update: (id: string, body: UpdateUserDto) =>
    isMockMode()
      ? mockApi.updateUser(id, body)
      : apiRequest<User>(`/api/v1/users/${id}`, { method: "PATCH", body }),
  remove: (id: string) =>
    isMockMode()
      ? mockApi.removeUser(id)
      : apiRequest<void>(`/api/v1/users/${id}`, { method: "DELETE" }),
};

// ===== Departments =====
export const departmentsApi = {
  list: (query: ListDepartmentsQuery = {}) =>
    apiRequest<PaginatedResponse<Department>>("/api/v1/departments", {
      query: query as Record<string, string | number | undefined>,
    }),
  get: (id: string) => apiRequest<Department>(`/api/v1/departments/${id}`),
  create: (body: CreateDepartmentDto) =>
    apiRequest<Department>("/api/v1/departments", { method: "POST", body }),
  update: (id: string, body: UpdateDepartmentDto) =>
    apiRequest<Department>(`/api/v1/departments/${id}`, { method: "PATCH", body }),
  remove: (id: string) => apiRequest<void>(`/api/v1/departments/${id}`, { method: "DELETE" }),
};

// Helper: unwrap {success, data} responses from backend
function unwrap<T>(res: unknown): T {
  if (res && typeof res === "object" && "data" in res && "success" in res) {
    return (res as { data: T }).data;
  }
  return res as T;
}

// ===== Jira Tickets =====
export const ticketsApi = {
  list: async (query: ListTicketsQuery = {}): Promise<PaginatedResponse<JiraTicket>> => {
    const res = await apiRequest<Record<string, unknown>>("/api/v1/jira/tickets", {
      query: query as Record<string, string | number | undefined>,
    });
    // Backend returns {success, data, total, page, limit, totalPages}
    // Normalize to PaginatedResponse {data, pagination}
    return {
      data: (res.data ?? []) as JiraTicket[],
      pagination: {
        page: Number(res.page ?? 1),
        pageSize: Number(res.limit ?? 20),
        total: Number(res.total ?? 0),
        totalPages: Number(res.totalPages ?? 1),
      },
    };
  },
  stats: async () => unwrap<TicketStats>(await apiRequest<unknown>("/api/v1/jira/tickets/stats")),
  get: async (id: string) =>
    unwrap<JiraTicket>(await apiRequest<unknown>(`/api/v1/jira/tickets/${id}`)),
  create: async (body: CreateTicketDto) =>
    unwrap<JiraTicket>(await apiRequest<unknown>("/api/v1/jira/tickets", { method: "POST", body })),
  update: async (id: string, body: UpdateTicketDto) =>
    unwrap<JiraTicket>(
      await apiRequest<unknown>(`/api/v1/jira/tickets/${id}`, { method: "PATCH", body }),
    ),
  sync: async (id: string) =>
    unwrap<JiraTicket>(await apiRequest<unknown>(`/api/v1/jira/tickets/${id}/sync`, { method: "PATCH" })),
  remove: (id: string) => apiRequest<void>(`/api/v1/jira/tickets/${id}`, { method: "DELETE" }),
  triggerConfig: async () =>
    unwrap<Record<string, unknown>>(await apiRequest<unknown>("/api/v1/jira/tickets/config/trigger")),
  updateTriggerConfig: (body: Record<string, unknown>) =>
    apiRequest<void>("/api/v1/jira/tickets/config/trigger", { method: "PATCH", body }),
  // Image attachments of a ticket's conversation (served re-hosted at /attachments/:id/raw).
  images: async (ticketId: string): Promise<Array<{ id: string; fileName: string | null }>> => {
    const res = await apiRequest<{ data?: Array<{ id: string; fileName: string | null }> }>(
      `/api/v1/attachments/by-ticket/${ticketId}`,
    );
    return res.data ?? [];
  },
};

// ===== Knowledge Base =====
export const kbApi = {
  list: (query: ListKbQuery = {}) =>
    apiRequest<PaginatedResponse<KnowledgeBaseDoc>>("/api/v1/knowledge-base", {
      query: query as Record<string, string | number | undefined>,
    }),
  get: async (id: string) =>
    unwrap<KnowledgeBaseDoc>(await apiRequest<unknown>(`/api/v1/knowledge-base/${id}`)),
  create: async (body: CreateKbDto) =>
    unwrap<KnowledgeBaseDoc>(await apiRequest<unknown>("/api/v1/knowledge-base", { method: "POST", body })),
  update: async (id: string, body: Partial<CreateKbDto>) =>
    unwrap<KnowledgeBaseDoc>(await apiRequest<unknown>(`/api/v1/knowledge-base/${id}`, { method: "PATCH", body })),
  remove: (id: string) => apiRequest<void>(`/api/v1/knowledge-base/${id}`, { method: "DELETE" }),
};

// ===== SLA Policies =====
export const slaApi = {
  list: () => apiRequest<SlaPolicy[]>("/api/v1/sla-policies"),
  get: (id: string) => apiRequest<SlaPolicy>(`/api/v1/sla-policies/${id}`),
  getDefault: () => apiRequest<SlaPolicy>("/api/v1/sla-policies/default"),
  create: (body: Partial<SlaPolicy>) =>
    apiRequest<SlaPolicy>("/api/v1/sla-policies", { method: "POST", body }),
  update: (id: string, body: Partial<SlaPolicy>) =>
    apiRequest<SlaPolicy>(`/api/v1/sla-policies/${id}`, { method: "PATCH", body }),
  setDefault: (id: string) =>
    apiRequest<void>(`/api/v1/sla-policies/${id}/set-default`, { method: "PATCH" }),
  remove: (id: string) => apiRequest<void>(`/api/v1/sla-policies/${id}`, { method: "DELETE" }),
};

// ===== Group routing (Zalo group → Jira PIC/ASM) =====
export const groupRoutingApi = {
  list: () => apiRequest<GroupRouting[]>("/api/v1/group-routings"),
  knownGroups: () => apiRequest<KnownGroup[]>("/api/v1/group-routings/known-groups"),
  create: (body: CreateGroupRoutingDto) =>
    apiRequest<GroupRouting>("/api/v1/group-routings", { method: "POST", body }),
  update: (id: string, body: UpdateGroupRoutingDto) =>
    apiRequest<GroupRouting>(`/api/v1/group-routings/${id}`, { method: "PATCH", body }),
  remove: (id: string) => apiRequest<void>(`/api/v1/group-routings/${id}`, { method: "DELETE" }),
};

// ===== Scheduler =====
export const schedulerApi = {
  status: () => apiRequest<SchedulerStatus>("/api/v1/scheduler/status"),
  trigger: () => apiRequest<void>("/api/v1/scheduler/trigger", { method: "POST" }),
  enable: (enabled: boolean) =>
    apiRequest<void>("/api/v1/scheduler/enable", { method: "POST", body: { enabled } }),
};

// ===== Sync (Chatwoot) =====
export const syncApi = {
  status: () => apiRequest<SyncStatus>("/api/v1/sync/status"),
  history: () =>
    apiRequest<{ history: SyncHistoryEntry[]; lastSuccessfulSync: string | null }>(
      "/api/v1/sync/history",
    ),
  stats: () => apiRequest<SyncStats>("/api/v1/sync/stats"),
  trigger: (params?: { inboxId?: number; limit?: number }) =>
    apiRequest<void>("/api/v1/admin/chatwoot/sync", {
      method: "POST",
      body: params?.inboxId ? params : undefined,
      query: params?.inboxId ? undefined : { all: "true" },
    }),
};

// ===== Analytics =====
type AnalyticsQuery = { days?: number; asmId?: string; customerId?: string; module?: string; tier?: string; priority?: string };

export const analyticsApi = {
  slaKpi: (q: AnalyticsQuery = {}) =>
    apiRequest<Record<string, unknown>>("/api/v1/analytics/sla/kpi", { query: q as Record<string, string | number | undefined> }),
  complianceTrend: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<{ date: string; compliancePct: number | null; breachedCount: number }>>("/api/v1/analytics/sla/compliance-trend", { query: q as Record<string, string | number | undefined> }),
  byCustomerGroup: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/analytics/sla/by-customer-group", { query: q as Record<string, string | number | undefined> }),
  byAsm: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/analytics/sla/by-asm", { query: q as Record<string, string | number | undefined> }),
  topWorstCustomers: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/analytics/sla/top-worst-customers", { query: q as Record<string, string | number | undefined> }),
  slaHeatmap: () =>
    apiRequest<{ grid: (number | null)[][]; days: string[]; hours: number[] }>("/api/v1/analytics/sla/heatmap"),
  ticketKpi: (q: AnalyticsQuery = {}) =>
    apiRequest<Record<string, unknown>>("/api/v1/analytics/tickets/kpi", { query: q as Record<string, string | number | undefined> }),
  issueDistribution: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<{ category: string; count: number; percentage: number }>>("/api/v1/analytics/tickets/distribution", { query: q as Record<string, string | number | undefined> }),
  aiOverview: (q: AnalyticsQuery = {}) =>
    apiRequest<Record<string, unknown>>("/api/v1/analytics/tickets/ai-overview", { query: q as Record<string, string | number | undefined> }),
  frtByModule: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<{ module: string; count: number; medianFrtSeconds: number }>>("/api/v1/analytics/tickets/frt-by-module", { query: q as Record<string, string | number | undefined> }),
  aiProviderStats: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/analytics/ai/provider-stats", { query: q as Record<string, string | number | undefined> }),
  aiConfidenceDist: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<{ range: string; count: number }>>("/api/v1/analytics/ai/confidence-distribution", { query: q as Record<string, string | number | undefined> }),
  aiTakeoverTrend: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<{ date: string; aiHandled: number; humanTakeover: number }>>("/api/v1/analytics/ai/takeover-trend", { query: q as Record<string, string | number | undefined> }),
  recurringTickets: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/analytics/tickets/recurring", { query: q as Record<string, string | number | undefined> }),
  hourlyVolume: (q: AnalyticsQuery = {}) =>
    apiRequest<Array<{ hour: number; conversationCount: number; ticketCount: number }>>("/api/v1/analytics/tickets/hourly-volume", { query: q as Record<string, string | number | undefined> }),
  kbUsage: (q: AnalyticsQuery = {}) =>
    apiRequest<Record<string, unknown>>("/api/v1/analytics/kb/usage", { query: q as Record<string, string | number | undefined> }),
};

// ===== SLA Risk =====
export const slaRiskApi = {
  countdowns: (q: Record<string, string | undefined> = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/sla-risk/countdowns", { query: q }),
  pendingAging: () =>
    apiRequest<{ buckets: Record<string, number>; total: number }>("/api/v1/sla-risk/pending-aging"),
  counts: () =>
    apiRequest<Record<string, number>>("/api/v1/sla-risk/counts"),
  tierTargets: () =>
    apiRequest<Record<string, unknown>>("/api/v1/sla-risk/tier-targets"),
};

// ===== Customers =====
export const customersApi = {
  list: (q: Record<string, string | number | boolean | undefined> = {}) =>
    apiRequest<PaginatedResponse<Record<string, unknown>>>("/api/v1/customers", { query: q as Record<string, string | number | undefined> }),
  get: (id: string) => apiRequest<Record<string, unknown>>(`/api/v1/customers/${id}`),
  create: (body: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>("/api/v1/customers", { method: "POST", body }),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>(`/api/v1/customers/${id}`, { method: "PATCH", body }),
  remove: (id: string) => apiRequest<void>(`/api/v1/customers/${id}`, { method: "DELETE" }),
  assignAsm: (id: string, asmId: string) =>
    apiRequest<Record<string, unknown>>(`/api/v1/customers/${id}/assign-asm`, { method: "PATCH", body: { asmId } }),
  linkContact: (id: string, contactId: string) =>
    apiRequest<void>(`/api/v1/customers/${id}/contacts/${contactId}`, { method: "POST" }),
  unlinkContact: (id: string, contactId: string) =>
    apiRequest<void>(`/api/v1/customers/${id}/contacts/${contactId}`, { method: "DELETE" }),
};

// ===== Escalations =====
export const escalationsApi = {
  list: (q: Record<string, string | number | undefined> = {}) =>
    apiRequest<PaginatedResponse<Record<string, unknown>>>("/api/v1/escalations", { query: q }),
  stats: () => apiRequest<Record<string, unknown>>("/api/v1/escalations/stats"),
  create: (body: { ticketId: string; reason: string; reasonDetail?: string }) =>
    apiRequest<Record<string, unknown>>("/api/v1/escalations", { method: "POST", body }),
  resolve: (id: string, body?: { resolutionNote?: string }) =>
    apiRequest<Record<string, unknown>>(`/api/v1/escalations/${id}/resolve`, { method: "PATCH", body }),
};

// ===== Notifications =====
import type { Notification } from "./api-types";

export const notificationsApi = {
  list: (q: { unread?: boolean; limit?: number } = {}) =>
    apiRequest<Notification[]>("/api/v1/notifications", {
      query: { unread: q.unread ? "true" : undefined, limit: q.limit } as Record<
        string,
        string | number | undefined
      >,
    }),
  unreadCount: () => apiRequest<{ count: number }>("/api/v1/notifications/unread-count"),
  markRead: (id: string) =>
    apiRequest<void>(`/api/v1/notifications/${id}/read`, { method: "PATCH" }),
  readAll: () =>
    apiRequest<{ updated: number }>("/api/v1/notifications/read-all", { method: "POST" }),
};

// ===== Health =====
export const healthApi = {
  detail: () =>
    apiRequest<{ uptime: number; db: { ok: boolean; latencyMs: number } }>("/api/v1/health/detail", { auth: false }),
};

// ===== Export =====
export async function downloadCsv(path: string, filename: string) {
  const token = tokenStore.getAccess();
  const base = (import.meta.env.VITE_API_URL as string | undefined) ?? "";
  const url = `${base || window.location.origin}${path}`;
  const resp = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) throw new Error(`Export failed: ${resp.status}`);
  const blob = await resp.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

// ===== ASM Workload =====
export const asmWorkloadApi = {
  balance: (q: Record<string, string | undefined> = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/asm-workload/balance", { query: q }),
  slaPerformance: (q: Record<string, string | undefined> = {}) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/asm-workload/sla-performance", { query: q }),
  detail: (asmId: string, q: Record<string, string | undefined> = {}) =>
    apiRequest<Record<string, unknown>>(`/api/v1/asm-workload/${asmId}/detail`, { query: q }),
  tickets: (asmId: string, q: Record<string, string | undefined> = {}) =>
    apiRequest<Record<string, unknown>>(`/api/v1/asm-workload/${asmId}/tickets`, { query: q }),
};
