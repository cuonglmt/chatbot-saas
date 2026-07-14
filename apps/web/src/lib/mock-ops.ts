// Mock data for conversations and tickets (ops domain)

export type ConversationStatus = "open" | "pending" | "resolved";
export type TicketStatus = "open" | "in_progress" | "done";
export type TicketPriority = "low" | "medium" | "high" | "urgent";

export interface Contact {
  id: string;
  name: string;
  email: string;
  avatar?: string;
}

export interface Message {
  id: string;
  author: "customer" | "agent" | "ai";
  text: string;
  at: string;
  confidence?: number;
}

export interface Conversation {
  id: string;
  subject: string;
  status: ConversationStatus;
  contact: Contact;
  channel: "web" | "email" | "whatsapp";
  assignee?: string;
  updatedAt: string;
  unread: number;
  aiConfidence: number; // 0-1
  aiHandledCount: number;
  messages: Message[];
  linkedTicketId?: string;
}

export interface Ticket {
  id: string; // e.g. OPS-1024
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignee?: string;
  customer: Contact;
  conversationId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncRun {
  id: string;
  startedAt: string;
  durationMs: number;
  fetched: number;
  updated: number;
  failed: number;
  status: "success" | "partial" | "failed";
}

export interface TriggerRule {
  id: string;
  name: string;
  enabled: boolean;
  condition: string;
  defaultPriority: TicketPriority;
  defaultAssignee?: string;
}

function iso(daysAgo: number, hours = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(d.getHours() - hours);
  return d.toISOString();
}

const contacts: Contact[] = [
  { id: "c1", name: "Nguyen An", email: "an@acme.io" },
  { id: "c2", name: "Tran Binh", email: "binh@globex.com" },
  { id: "c3", name: "Le Cuong", email: "cuong@initech.dev" },
  { id: "c4", name: "Pham Dung", email: "dung@umbrella.co" },
  { id: "c5", name: "Hoang Em", email: "em@hooli.io" },
];

// ===== Scheduler =====
export interface SchedulerRun {
  id: string;
  startedAt: string;
  durationMs: number;
  processed: number;
  created: number;
  skipped: number;
  failed: number;
  status: "success" | "partial" | "failed";
}

export const schedulerRuns: SchedulerRun[] = [
  {
    id: "sch-1",
    startedAt: iso(0, 0),
    durationMs: 8210,
    processed: 142,
    created: 12,
    skipped: 128,
    failed: 2,
    status: "partial",
  },
  {
    id: "sch-2",
    startedAt: iso(0, 1),
    durationMs: 7120,
    processed: 138,
    created: 9,
    skipped: 129,
    failed: 0,
    status: "success",
  },
  {
    id: "sch-3",
    startedAt: iso(0, 2),
    durationMs: 6980,
    processed: 121,
    created: 7,
    skipped: 114,
    failed: 0,
    status: "success",
  },
  {
    id: "sch-4",
    startedAt: iso(0, 3),
    durationMs: 11010,
    processed: 0,
    created: 0,
    skipped: 0,
    failed: 1,
    status: "failed",
  },
  {
    id: "sch-5",
    startedAt: iso(0, 4),
    durationMs: 7500,
    processed: 134,
    created: 11,
    skipped: 123,
    failed: 0,
    status: "success",
  },
];

export const schedulerConfig = {
  enabled: true,
  intervalMinutes: 60,
  lastRunAt: schedulerRuns[0].startedAt,
  nextRunAt: new Date(Date.now() + 35 * 60000).toISOString(),
};

// ===== Organization & Integrations (Settings) =====
export type SubscriptionTier = "free" | "pro" | "enterprise";
export interface OrgSettings {
  name: string;
  slug: string;
  tier: SubscriptionTier;
  timezone: string;
  contactEmail: string;
}
export const orgSettings: OrgSettings = {
  name: "SLG Chatbot",
  slug: "slg-chatbot",
  tier: "pro",
  timezone: "Asia/Ho_Chi_Minh",
  contactEmail: "admin@aether.io",
};

export interface JiraConfig {
  projectKey: string;
  defaultIssueType: string;
  defaultPriority: TicketPriority;
  defaultAssignee?: string;
  minConfidence: number; // 0-1
  autoCreateOnKeywords: string[];
}
export const jiraConfig: JiraConfig = {
  projectKey: "OPS",
  defaultIssueType: "Task",
  defaultPriority: "medium",
  defaultAssignee: "Dev Admin",
  minConfidence: 0.8,
  autoCreateOnKeywords: ["bug", "error", "broken", "refund"],
};

export interface IntegrationStatus {
  id: string;
  name: string;
  connected: boolean;
  lastCheckAt: string;
  latencyMs: number;
  message: string;
}
export const integrationStatuses: IntegrationStatus[] = [
  {
    id: "chatwoot",
    name: "Chatwoot",
    connected: true,
    lastCheckAt: iso(0, 0),
    latencyMs: 142,
    message: "Webhook active",
  },
  {
    id: "jira",
    name: "Jira Cloud",
    connected: true,
    lastCheckAt: iso(0, 0),
    latencyMs: 318,
    message: "API token valid",
  },
  {
    id: "slack",
    name: "Slack notifications",
    connected: false,
    lastCheckAt: iso(1),
    latencyMs: 0,
    message: "Not configured",
  },
];

export const conversations: Conversation[] = [
  {
    id: "CW-2041",
    subject: "Cannot connect WhatsApp integration",
    status: "open",
    contact: contacts[0],
    channel: "web",
    assignee: "Dev Admin",
    updatedAt: iso(0, 1),
    unread: 2,
    aiConfidence: 0.92,
    aiHandledCount: 3,
    linkedTicketId: "OPS-1024",
    messages: [
      { id: "m1", author: "customer", text: "Hi, I can't connect WhatsApp.", at: iso(0, 4) },
      {
        id: "m2",
        author: "ai",
        text: "I can help — could you share the error message?",
        at: iso(0, 3),
        confidence: 0.92,
      },
      { id: "m3", author: "customer", text: "It says token invalid.", at: iso(0, 2) },
      { id: "m4", author: "agent", text: "Looking into this now.", at: iso(0, 1) },
    ],
  },
  {
    id: "CW-2040",
    subject: "Billing question about invoice #882",
    status: "pending",
    contact: contacts[1],
    channel: "email",
    updatedAt: iso(0, 5),
    unread: 0,
    aiConfidence: 0.71,
    aiHandledCount: 1,
    messages: [
      { id: "m1", author: "customer", text: "Was I charged twice this month?", at: iso(0, 6) },
      {
        id: "m2",
        author: "ai",
        text: "Checking your billing history…",
        at: iso(0, 5),
        confidence: 0.71,
      },
    ],
  },
  {
    id: "CW-2039",
    subject: "Feature request: dark mode export",
    status: "resolved",
    contact: contacts[2],
    channel: "web",
    assignee: "Dev Admin",
    updatedAt: iso(1),
    unread: 0,
    aiConfidence: 0.55,
    aiHandledCount: 0,
    messages: [
      { id: "m1", author: "customer", text: "Please add dark exports.", at: iso(1, 3) },
      { id: "m2", author: "agent", text: "Logged as feature request.", at: iso(1) },
    ],
  },
  {
    id: "CW-2038",
    subject: "Bug: report PDF blank",
    status: "open",
    contact: contacts[3],
    channel: "whatsapp",
    updatedAt: iso(0, 2),
    unread: 1,
    aiConfidence: 0.83,
    aiHandledCount: 2,
    linkedTicketId: "OPS-1023",
    messages: [
      { id: "m1", author: "customer", text: "My PDF report is blank.", at: iso(0, 3) },
      {
        id: "m2",
        author: "ai",
        text: "Sorry about that — which report ID?",
        at: iso(0, 2),
        confidence: 0.83,
      },
    ],
  },
  {
    id: "CW-2037",
    subject: "How to invite teammates?",
    status: "resolved",
    contact: contacts[4],
    channel: "web",
    updatedAt: iso(2),
    unread: 0,
    aiConfidence: 0.96,
    aiHandledCount: 4,
    messages: [
      { id: "m1", author: "customer", text: "How do I invite my team?", at: iso(2, 2) },
      {
        id: "m2",
        author: "ai",
        text: "Settings → Members → Invite.",
        at: iso(2, 1),
        confidence: 0.96,
      },
      { id: "m3", author: "customer", text: "Got it, thanks!", at: iso(2) },
    ],
  },
];

export const tickets: Ticket[] = [
  {
    id: "OPS-1024",
    subject: "WhatsApp token invalid for tenant ACME",
    description: "Customer reports WhatsApp integration fails with token invalid error.",
    status: "in_progress",
    priority: "high",
    assignee: "Dev Admin",
    customer: contacts[0],
    conversationId: "CW-2041",
    createdAt: iso(0, 3),
    updatedAt: iso(0, 1),
  },
  {
    id: "OPS-1023",
    subject: "Blank PDF on weekly report export",
    description: "PDF export returns empty file for report id 991.",
    status: "open",
    priority: "urgent",
    customer: contacts[3],
    conversationId: "CW-2038",
    createdAt: iso(0, 2),
    updatedAt: iso(0, 2),
  },
  {
    id: "OPS-1022",
    subject: "Duplicate charge investigation #882",
    description: "Verify billing logs for invoice 882.",
    status: "open",
    priority: "medium",
    assignee: "Dev Admin",
    customer: contacts[1],
    conversationId: "CW-2040",
    createdAt: iso(0, 5),
    updatedAt: iso(0, 5),
  },
  {
    id: "OPS-1021",
    subject: "Dark mode export feature",
    description: "Add dark theme PDF/CSV export option.",
    status: "done",
    priority: "low",
    assignee: "Dev Admin",
    customer: contacts[2],
    conversationId: "CW-2039",
    createdAt: iso(2),
    updatedAt: iso(1),
  },
  {
    id: "OPS-1020",
    subject: "SSO setup for Hooli workspace",
    description: "Configure SAML SSO for Hooli.",
    status: "in_progress",
    priority: "high",
    assignee: "Dev Admin",
    customer: contacts[4],
    createdAt: iso(3),
    updatedAt: iso(0, 6),
  },
  {
    id: "OPS-1019",
    subject: "Slow dashboard load on Friday",
    description: "Investigate slow queries on dashboard endpoint.",
    status: "done",
    priority: "medium",
    customer: contacts[1],
    createdAt: iso(4),
    updatedAt: iso(3),
  },
];

export const syncRuns: SyncRun[] = [
  {
    id: "s1",
    startedAt: iso(0, 1),
    durationMs: 4210,
    fetched: 42,
    updated: 18,
    failed: 0,
    status: "success",
  },
  {
    id: "s2",
    startedAt: iso(0, 3),
    durationMs: 5120,
    fetched: 51,
    updated: 22,
    failed: 1,
    status: "partial",
  },
  {
    id: "s3",
    startedAt: iso(0, 6),
    durationMs: 3980,
    fetched: 36,
    updated: 14,
    failed: 0,
    status: "success",
  },
  {
    id: "s4",
    startedAt: iso(1),
    durationMs: 12010,
    fetched: 0,
    updated: 0,
    failed: 8,
    status: "failed",
  },
  {
    id: "s5",
    startedAt: iso(1, 4),
    durationMs: 4500,
    fetched: 48,
    updated: 20,
    failed: 0,
    status: "success",
  },
];

export const triggerRules: TriggerRule[] = [
  {
    id: "tr1",
    name: "High AI confidence → auto ticket",
    enabled: true,
    condition: "ai.confidence >= 0.9 AND keywords contains 'bug'",
    defaultPriority: "high",
    defaultAssignee: "Dev Admin",
  },
  {
    id: "tr2",
    name: "Billing keyword → finance queue",
    enabled: true,
    condition: "keywords contains 'invoice','refund','charge'",
    defaultPriority: "medium",
  },
  {
    id: "tr3",
    name: "VIP customer auto-escalate",
    enabled: false,
    condition: "customer.tier == 'enterprise'",
    defaultPriority: "urgent",
    defaultAssignee: "Dev Admin",
  },
];

export function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

// ===== Knowledge Base =====
export type KbStatus = "draft" | "published" | "archived";
export type KbVisibility = "private" | "team" | "organization";

export interface KbChunk {
  id: string;
  text: string;
  tokens: number;
  embedded: boolean;
}
export interface KbDoc {
  id: string;
  title: string;
  category: string;
  status: KbStatus;
  visibility: KbVisibility;
  department: string;
  updatedAt: string;
  author: string;
  content: string;
  chunks: KbChunk[];
  embeddingProgress: number; // 0-100
}

export const kbDocs: KbDoc[] = [
  {
    id: "kb-101",
    title: "Onboarding playbook for new agents",
    category: "Operations",
    status: "published",
    visibility: "organization",
    department: "Customer Success",
    updatedAt: new Date(Date.now() - 86400000).toISOString(),
    author: "Dev Admin",
    content:
      "Welcome new agents. Step 1: setup Chatwoot. Step 2: review SLA policies. Step 3: shadow live conversations for 3 days.",
    chunks: [
      { id: "c1", text: "Welcome new agents…", tokens: 128, embedded: true },
      { id: "c2", text: "Setup Chatwoot…", tokens: 96, embedded: true },
      { id: "c3", text: "Review SLA policies…", tokens: 110, embedded: true },
    ],
    embeddingProgress: 100,
  },
  {
    id: "kb-100",
    title: "Refund policy v3",
    category: "Billing",
    status: "published",
    visibility: "team",
    department: "Finance",
    updatedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    author: "Dev Admin",
    content: "Refunds processed within 7 business days for invoices under $500.",
    chunks: [{ id: "c1", text: "Refunds processed…", tokens: 64, embedded: true }],
    embeddingProgress: 100,
  },
  {
    id: "kb-099",
    title: "Incident response runbook",
    category: "Engineering",
    status: "draft",
    visibility: "private",
    department: "Engineering",
    updatedAt: new Date(Date.now() - 2 * 3600000).toISOString(),
    author: "Dev Admin",
    content: "Sev1: page on-call within 5 minutes. Sev2: respond within 30 minutes.",
    chunks: [
      { id: "c1", text: "Sev1: page on-call…", tokens: 80, embedded: false },
      { id: "c2", text: "Sev2: respond within…", tokens: 60, embedded: false },
    ],
    embeddingProgress: 35,
  },
  {
    id: "kb-098",
    title: "Legacy SSO setup",
    category: "IT",
    status: "archived",
    visibility: "organization",
    department: "IT",
    updatedAt: new Date(Date.now() - 30 * 86400000).toISOString(),
    author: "Dev Admin",
    content: "Archived — replaced by SAML 2.0 guide.",
    chunks: [],
    embeddingProgress: 0,
  },
];

// ===== Departments =====
export interface Department {
  id: string;
  name: string;
  parentId?: string;
  memberCount: number;
  lead?: string;
  deletedAt?: string;
}
export const departments: Department[] = [
  { id: "d1", name: "Operations", memberCount: 24, lead: "Dev Admin" },
  { id: "d2", name: "Customer Success", parentId: "d1", memberCount: 12, lead: "Dev Admin" },
  { id: "d3", name: "Support Tier 1", parentId: "d2", memberCount: 8 },
  { id: "d4", name: "Support Tier 2", parentId: "d2", memberCount: 4 },
  { id: "d5", name: "Engineering", memberCount: 18, lead: "Dev Admin" },
  { id: "d6", name: "Platform", parentId: "d5", memberCount: 10 },
  { id: "d7", name: "Finance", memberCount: 5, lead: "Dev Admin" },
];

// ===== SLA Policies =====
export interface SlaTarget {
  priority: TicketPriority;
  frtMinutes: number;
  rtMinutes: number;
}
export interface SlaPolicy {
  id: string;
  name: string;
  isDefault: boolean;
  businessHours: string; // human label
  targets: SlaTarget[];
}
export const slaPolicies: SlaPolicy[] = [
  {
    id: "sla-1",
    name: "Standard 24/5",
    isDefault: true,
    businessHours: "Mon–Fri 09:00–18:00 ICT",
    targets: [
      { priority: "urgent", frtMinutes: 15, rtMinutes: 120 },
      { priority: "high", frtMinutes: 60, rtMinutes: 480 },
      { priority: "medium", frtMinutes: 240, rtMinutes: 1440 },
      { priority: "low", frtMinutes: 480, rtMinutes: 4320 },
    ],
  },
  {
    id: "sla-2",
    name: "Enterprise 24/7",
    isDefault: false,
    businessHours: "24/7",
    targets: [
      { priority: "urgent", frtMinutes: 5, rtMinutes: 60 },
      { priority: "high", frtMinutes: 30, rtMinutes: 240 },
      { priority: "medium", frtMinutes: 120, rtMinutes: 720 },
      { priority: "low", frtMinutes: 240, rtMinutes: 2880 },
    ],
  },
];
