import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

/**
 * Cross-tenant leak guard (static check, no DB).
 *
 * Flags any Prisma query against a TENANT-SCOPED model that sits inside a function which
 * never mentions `organizationId` — i.e. a query that almost certainly forgot to scope by
 * tenant. This is the cheap defense-in-depth alternative to DB row-level security: it catches
 * the "forgot to filter by org" mistake at code time.
 *
 * It is intentionally coarse (function-level heuristic). Legitimate cross-org / pre-tenant
 * sites (cron jobs, auth-by-email, webhook org-resolution, system helpers) are listed in
 * ALLOWLIST with a short reason. A NEW unscoped query that is not allowlisted fails the test.
 */

// Prisma model accessors that carry organization_id directly and must be org-scoped on read/write.
const TENANT_MODELS = new Set([
  'knowledgeBase',
  'knowledgeChunk',
  'learnedResponse',
  'conversation',
  'slaTracking',
  'slaPolicy',
  'notionSyncLog',
  'chatwootContact',
  'chatwootConversation',
  'chatwootMessage',
  'customer',
  'jiraTicket',
  'problem',
  'escalation',
  'groupRouting',
  'auditLog',
  'aiRequestLog',
  'kbQueryLog',
  'syncExecution',
  'department',
  'user',
]);

// Operations where a missing org filter leaks/overwrites another tenant's rows.
// (create/createMany excluded: org is set in `data`, not a read filter.)
const RISKY_OPS = new Set([
  'findMany',
  'findFirst',
  'findUnique',
  'findFirstOrThrow',
  'findUniqueOrThrow',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'count',
  'aggregate',
  'groupBy',
  'upsert',
]);

// Known-legitimate sites: cross-org by design, or scoped indirectly. Key = "<relFile> :: <fnName>".
// Each MUST have a reason. Add here only after confirming the call is genuinely safe.
const ALLOWLIST = new Map<string, string>([
  // --- Operate on a row whose PK was already resolved within an org-scoped flow ---
  ['ai-engine/chat.service.ts :: resolveSystemFromConversation', 'findUnique by conversation PK resolved in the org-scoped orchestrator/chat flow'],
  ['integrations/chatwoot/chatwoot-conversation.service.ts :: updateStatus', 'update by conversation PK resolved from the (org-scoped) webhook handler'],
  ['integrations/chatwoot/chatwoot-message.service.ts :: createMessage', 'findUnique by chatwootMessageId for idempotency; row created in org-scoped flow'],
  ['orchestrator/services/orchestrator.service.ts :: updateMetrics', 'findUnique/update by conversation PK resolved earlier in process()'],
  ['orchestrator/services/ticket-agent.service.ts :: commentTicket', 'findUnique by ticket PK from an org-scoped ProblemMatch result'],
  ['orchestrator/services/ticket-agent.service.ts :: markAiReceived', 'findUnique/update by ticket PK created earlier in the same org-scoped process() run'],
  ['orchestrator/services/ticket-confirmation-timeout.service.ts :: chatwootIdOf', 'findUnique by conversation PK (conversationDbId) sourced from org-scoped ticket-confirmation candidates'],
  ['modules/problems/services/problem-store.service.ts :: recordOccurrence', 'update by Problem PK resolved via org-scoped ProblemMatch.findSimilar'],
  ['modules/problems/services/problem-store.service.ts :: markReopened', 'update by Problem PK resolved via org-scoped ProblemMatch.findSimilar'],
  ['modules/problems/services/problem-store.service.ts :: linkTicket', 'update by Problem PK resolved via org-scoped ProblemMatch.findSimilar'],
  ['modules/problems/services/problem-store.service.ts :: setStatus', 'update by Problem PK resolved via org-scoped ProblemMatch.findSimilar'],
  ['integrations/jira/jira-webhook.service.ts :: handleIssueUpdated', 'update by ticket PK resolved in handleWebhook'],
  ['integrations/jira/jira-webhook.service.ts :: handleIssueDeleted', 'update by ticket PK resolved in handleWebhook'],
  ['integrations/jira/jira-webhook.service.ts :: handleCommentCreated', 'update by ticket PK resolved in handleWebhook'],

  // --- Caller org-scopes before this runs ---
  ['integrations/chatwoot/chatwoot-message.service.ts :: getConversationMessages', 'conversation is org-scoped by the controller (conversations.controller.getOne) before fetching messages'],
  ['modules/rag/rag.controller.ts :: enrichResults', 'kbIds come from an already org-scoped vector/full-text search result set'],

  // --- Global-unique external key; single Chatwoot/Jira instance (tracked: P4-02b / P5-04) ---
  ['integrations/chatwoot/chatwoot-conversation.service.ts :: findByChatwootId', 'lookup by globally-unique chatwootConversationId (single-account assumption; see BUG-P4-02b)'],
  ['integrations/chatwoot/chatwoot-message.service.ts :: findByChatwootId', 'lookup by globally-unique chatwootMessageId (single-account assumption; see BUG-P4-02b)'],
  ['integrations/jira/jira-webhook.service.ts :: handleWebhook', 'webhook is pre-tenant; finds ticket by jiraIssueKey (unique per Jira instance; see BUG-P5-04)'],

  // --- System sync flow, keyed by internal execution id ---
  ['integrations/chatwoot/services/sync-history.service.ts :: updateSyncProgress', 'syncExecution keyed by internal execution id within the sync job'],
  ['integrations/chatwoot/services/sync-history.service.ts :: completeSyncExecution', 'syncExecution keyed by internal execution id within the sync job'],
  ['integrations/chatwoot/services/sync-history.service.ts :: failSyncExecution', 'syncExecution keyed by internal execution id within the sync job'],

  // --- Cron / cross-org by design ---
  ['modules/sla-risk/sla-breach-updater.service.ts :: (anon)', 'system cron updates each ticket by PK across all orgs by design'],
  ['scheduler/ticket-scheduler.service.ts :: getRecentTickets', 'system cron scans tickets across all orgs by design'],
  ['scheduler/ticket-scheduler.service.ts :: markProcessed', 'system cron updates a conversation by PK by design'],

  // --- Auth / pre-tenant, global by nature ---
  ['modules/users/user-validation.service.ts :: assertEmailAvailable', 'email-uniqueness check is global (email is unique across all orgs)'],

  // --- One-off maintenance/diagnostic scripts (run manually via ts-node; cross-org by design) ---
  ['scripts/backfill-ticket-timeline.ts :: main', 'one-off backfill scans/updates tickets across all orgs by design'],
  ['scripts/diag-hybrid.ts :: titleOf', 'diagnostic script; findUnique by KB PK, no tenant context'],
  ['scripts/reembed-all.ts :: main', 're-embed maintenance scans chunks/problems across all orgs by design'],
  ['scripts/resync-completion-status.ts :: main', 'one-off resync scans/updates tickets across all orgs by design'],
  ['scripts/tag-training-docs.ts :: main', 'one-off tag maintenance lists/updates KB docs across all orgs by design (operator supplies ids)'],
  ['scripts/test-vision-flow.ts :: main', 'diagnostic script; fetches messages by PK, no tenant context'],
]);

const SRC = path.resolve(__dirname, '..');

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'dist') continue;
      out.push(...listTsFiles(full));
    } else if (e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts') && !e.name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

function enclosingFn(node: ts.Node, sf: ts.SourceFile): { name: string; text: string } {
  let n: ts.Node | undefined = node.parent;
  while (n) {
    if (ts.isMethodDeclaration(n) || ts.isFunctionDeclaration(n)) {
      return { name: n.name?.getText(sf) ?? '(fn)', text: n.getText(sf) };
    }
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) {
      const p = n.parent;
      let name = '(anon)';
      if (ts.isVariableDeclaration(p) && p.name) name = p.name.getText(sf);
      else if (ts.isPropertyAssignment(p) && p.name) name = p.name.getText(sf);
      return { name, text: n.getText(sf) };
    }
    n = n.parent;
  }
  return { name: '(top-level)', text: sf.getText() };
}

interface Finding {
  key: string;
  rel: string;
  line: number;
  model: string;
  op: string;
}

// Names of functions/methods in a file whose body references organizationId — i.e. helpers
// that scope by org (e.g. buildBaseWhere(orgId)). A query is "scoped" if its enclosing function
// either mentions organizationId directly or calls one of these helpers.
function collectScopingHelpers(sf: ts.SourceFile): Set<string> {
  const helpers = new Set<string>();
  const visit = (node: ts.Node) => {
    let name: string | undefined;
    let body: ts.Node | undefined;
    if (ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node)) {
      name = node.name?.getText(sf);
      body = node.body;
    } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const p = node.parent;
      if (ts.isVariableDeclaration(p) && p.name) name = p.name.getText(sf);
      else if (ts.isPropertyAssignment(p) && p.name) name = p.name.getText(sf);
      body = node.body;
    }
    if (name && body && /organizationId/.test(body.getText(sf))) helpers.add(name);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return helpers;
}

function isScoped(fnText: string, helpers: Set<string>): boolean {
  if (/organizationId/.test(fnText)) return true;
  // calls a same-file org-scoping helper, e.g. `this.buildBaseWhere(` or `buildBaseWhere(`
  for (const h of helpers) {
    if (new RegExp(`\\b${h}\\s*\\(`).test(fnText)) return true;
  }
  return false;
}

function scan(): Finding[] {
  const findings: Finding[] = [];
  for (const file of listTsFiles(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    const helpers = collectScopingHelpers(sf);

    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const op = node.expression.name.text;
        const inner = node.expression.expression;
        if (RISKY_OPS.has(op) && ts.isPropertyAccessExpression(inner)) {
          const model = inner.name.text;
          if (TENANT_MODELS.has(model)) {
            const fn = enclosingFn(node, sf);
            if (!isScoped(fn.text, helpers)) {
              const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
              findings.push({ key: `${rel} :: ${fn.name}`, rel, line, model, op });
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return findings;
}

describe('cross-tenant isolation guard', () => {
  it('every tenant-scoped Prisma query is org-scoped (or explicitly allowlisted)', () => {
    const violations = scan().filter((f) => !ALLOWLIST.has(f.key));
    if (violations.length > 0) {
      const lines = violations
        .map((v) => `  - ${v.rel}:${v.line}  ${v.model}.${v.op}  [in ${v.key.split(' :: ')[1]}]`)
        .join('\n');
      throw new Error(
        `Found ${violations.length} tenant-scoped Prisma query(ies) in a function that never references organizationId.\n` +
          `Either add an organizationId filter, or (if cross-org/pre-tenant by design) add the key to ALLOWLIST with a reason.\n\n` +
          lines +
          '\n\nAllowlist keys to add (if confirmed safe):\n' +
          [...new Set(violations.map((v) => v.key))].map((k) => `  ['${k}', 'REASON'],`).join('\n'),
      );
    }
    expect(violations).toEqual([]);
  });
});
