import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { JiraTicketService } from './jira-ticket.service';
import { JiraApiService } from './jira-api.service';
import { SlaPauseService } from '../../modules/sla-risk/sla-pause.service';
import { SlaRiskService } from '../../modules/sla-risk/sla-risk.service';
import { normalizeStatus, isCompletedStatus, isInitialStatus } from './jira-status.util';

export interface JiraWebhookEvent {
  webhookEvent: string;
  timestamp: number;
  issue_event_type_name?: string;
  issue: {
    id: string;
    key: string;
    fields: {
      summary: string;
      description: any;
      status: { name: string; id: string };
      assignee: { accountId: string; displayName: string } | null;
      priority: { name: string };
      updated: string;
      created: string;
    };
  };
  changelog?: {
    items: Array<{
      field: string;
      fieldId?: string;
      fieldtype: string;
      from: string;
      fromString: string;
      to: string;
      toString: string;
    }>;
  };
}

/**
 * Service for handling Jira webhooks
 * Listens to Jira events and syncs status changes to database
 */
@Injectable()
export class JiraWebhookService {
  private readonly logger = new Logger(JiraWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jiraTicketService: JiraTicketService,
    private readonly jiraApi: JiraApiService,
    private readonly slaPauseService: SlaPauseService,
    private readonly slaRiskService: SlaRiskService,
  ) {}

  /**
   * Handle incoming Jira webhook event
   */
  async handleWebhook(event: JiraWebhookEvent): Promise<any> {
    this.logger.debug(`Received Jira webhook: ${event.webhookEvent}`);

    try {
      const { webhookEvent, issue, changelog } = event;

      // Find ticket in database by jiraIssueKey
      const ticket = await this.prisma.jiraTicket.findFirst({
        where: { jiraIssueKey: issue.key },
      });

      if (!ticket) {
        this.logger.warn(`Ticket ${issue.key} not found in database - ignoring webhook`);
        return { success: true, message: 'Ticket not found - ignored' };
      }

      // Process based on event type
      switch (webhookEvent) {
        case 'jira:issue_updated':
          await this.handleIssueUpdated(ticket, issue, changelog);
          break;

        case 'jira:issue_deleted':
          await this.handleIssueDeleted(ticket, issue);
          break;

        case 'comment_created':
          await this.handleCommentCreated(ticket, event as any);
          break;

        default:
          this.logger.debug(`Unhandled webhook event: ${webhookEvent}`);
      }

      return {
        success: true,
        message: `Processed ${webhookEvent} for ${issue.key}`,
      };
    } catch (error: any) {
      // Log full detail server-side, but do NOT leak internal error messages in the
      // response body (still HTTP 200 at the controller to prevent Jira retries).
      this.logger.error('Webhook processing failed:', error);
      return {
        success: false,
        message: 'processing_error',
      };
    }
  }

  /**
   * Handle issue updated event
   */
  private async handleIssueUpdated(
    ticket: any,
    issue: JiraWebhookEvent['issue'],
    changelog?: JiraWebhookEvent['changelog'],
  ): Promise<void> {
    this.logger.debug(`Updating ticket ${ticket.id} from Jira webhook`);

    // The Automation "Send web request" payload transmits dates as DATE-ONLY strings (a
    // smart-value limitation) which drops the time-of-day and breaks idempotency. Fetch the
    // authoritative field snapshot from the Jira REST API instead — it returns proper
    // ISO-8601 datetimes with offset, assignee/priority objects, and option objects.
    // Best-effort: on failure we fall back to the webhook payload. `src` is the field source
    // for everything EXCEPT description (REST returns ADF; the payload carries the plain text
    // we store).
    let src: any = issue.fields;
    try {
      const rf = (await this.jiraApi.getIssue(issue.key))?.fields;
      if (rf) src = rf;
    } catch (err: any) {
      this.logger.warn(`REST fetch for ${issue.key} failed; using webhook payload: ${err?.message}`);
    }
    const descText = typeof issue.fields.description === 'string' ? issue.fields.description : null;
    const updatedStr: string | undefined = src.updated ?? issue.fields.updated;

    // Idempotency / replay protection: ignore events not newer than the last one we
    // processed for this issue (Jira retries + out-of-order delivery would otherwise
    // overwrite status/assignee/time with stale data).
    const incomingUpdated = updatedStr ? Date.parse(updatedStr) : NaN;
    const lastUpdatedStr = (ticket.metadata as any)?.lastJiraUpdated;
    const lastUpdated = lastUpdatedStr ? Date.parse(lastUpdatedStr) : NaN;
    if (!Number.isNaN(incomingUpdated) && !Number.isNaN(lastUpdated) && incomingUpdated <= lastUpdated) {
      this.logger.debug(
        `Stale/duplicate webhook for ${ticket.jiraIssueKey} (updated ${updatedStr} <= ${lastUpdatedStr}); ignoring`,
      );
      return;
    }

    // Echo-loop guard: our own write-back of the SLA datetime custom fields fires a
    // fresh issue_updated. If this event touched ONLY those fields there is nothing
    // to react to — just advance the idempotency marker and return.
    if (changelog?.items?.length) {
      const timeIds = this.jiraApi.timeFieldIds;
      const onlyTimeFields = changelog.items.every((i) => i.fieldId && timeIds.includes(i.fieldId));
      if (onlyTimeFields) {
        this.logger.debug(`Echo webhook (SLA time fields only) for ${ticket.jiraIssueKey}; ignoring`);
        await this.prisma.jiraTicket.update({
          where: { id: ticket.id },
          data: {
            metadata: { ...(ticket.metadata as any), lastJiraUpdated: updatedStr },
          },
        });
        return;
      }
    }

    const updates: any = {};
    // Milestones we AUTO-STAMPED here (must be mirrored back to Jira's datetime custom
    // fields). Values that instead came FROM Jira (override path below) are NOT added here
    // — writing them back would fire a fresh event and loop.
    const stamped: { timeResponse?: Date; timeCompleted?: Date } = {};

    // Milestones are stamped with the JIRA EVENT time (the instant the transition/assignment
    // actually happened, per issue.fields.updated) — NOT the webhook-processing time — so the
    // SLA timeline matches Jira exactly and survives webhook retries/delays. Fall back to now
    // only if Jira omitted or garbled the timestamp.
    const parsedUpdated = updatedStr ? new Date(updatedStr) : null;
    const eventAt = parsedUpdated && !isNaN(parsedUpdated.getTime()) ? parsedUpdated : new Date();

    // Fold the raw Jira status name onto our canonical vocabulary (To Do -> to_do,
    // Close -> closed, Chuyển DEV -> transfer_dev, ...) so what we store matches what
    // the dashboard + stats expect.
    const jiraStatus = normalizeStatus(src.status?.name ?? ticket.status);
    if (jiraStatus !== normalizeStatus(ticket.status)) {
      updates.status = jiraStatus;

      // "Thời gian xử lý xong": first time the ticket reaches a terminal status.
      if (isCompletedStatus(jiraStatus) && !ticket.timeCompleted) {
        const completedAt = eventAt;
        updates.timeCompleted = completedAt;
        stamped.timeCompleted = completedAt;
        // Stamp the historical SLA outcome ONCE, deterministically from the milestone timestamps
        // (best-effort — a policy-load failure must not break the webhook). This is what
        // compliance analytics read, instead of the timing-dependent live slaRisk flag.
        try {
          const policy = await this.slaRiskService.loadPolicy(ticket.organizationId);
          updates.slaMet = this.slaRiskService.wasSlaMet(ticket, completedAt, policy);
        } catch (err: any) {
          this.logger.warn(`slaMet compute failed for ${ticket.jiraIssueKey}: ${err?.message}`);
        }
      }
    }

    // Update assignee (PIC). Only when a non-empty accountId is present and changed — an
    // empty/absent assignee (e.g. Automation sending "" for an unassigned issue) must NOT
    // wipe the PIC.
    if (src.assignee?.accountId && src.assignee.accountId !== ticket.picIdJira) {
      updates.picIdJira = src.assignee.accountId;
    }

    // "Thời gian nhận ticket" — stamp once, never overwriting the AI-auto-reply value
    // (timeResponse === timeRaised, set by the orchestrator). Two signals, whichever comes first:
    //   (a) HUMAN TAKEOVER: assignee changes to someone other than the bot-assigned PIC.
    //   (b) WORK STARTED: the ticket leaves its initial (to_do) state. This is the fallback
    //       for the common default-mode case where the pre-assigned PIC works the ticket
    //       WITHOUT a reassignment — without it, such tickets never get a response milestone.
    let respondedViaStatusFallback = false;
    if (!ticket.timeResponse) {
      let received = false;
      const assigneeItem = changelog?.items?.find((i) => i.field === 'assignee');
      if (assigneeItem) {
        const to = (assigneeItem.to || '').trim();
        const from = (assigneeItem.from || '').trim();
        const originalPicId = ((ticket.metadata as any)?.originalPicId ?? '').trim();
        // Human takeover = assigned to a non-empty accountId that differs from the PIC the
        // bot set at creation (or, for older tickets without originalPicId, a real reassignment).
        if (to && (originalPicId ? to !== originalPicId : to !== from)) received = true;
      }
      // Fallback (b): status just moved off the initial state.
      if (!received && updates.status && !isInitialStatus(jiraStatus)) {
        received = true;
        respondedViaStatusFallback = true;
      }
      if (received) {
        updates.timeResponse = eventAt;
        stamped.timeResponse = eventAt;
        // Ticket is no longer awaiting pickup → clear the pending-aging clock.
        updates.pendingAt = null;
      }
    }

    // Update priority
    if (src.priority?.name && src.priority.name !== ticket.priority) {
      updates.priority = src.priority.name;
    }

    // Update summary (from REST) + description (plain text from the Automation payload —
    // REST returns ADF which we don't store).
    if (typeof src.summary === 'string' && src.summary !== ticket.summary) {
      updates.summary = src.summary;
    }
    if (descText !== null && descText !== (ticket.description ?? '')) {
      updates.description = descText;
    }

    // SLA milestone datetimes: Jira OVERRIDES the DB (user choice). Read the 3 configured
    // datetime custom fields from the REST snapshot (authoritative ISO-8601 with offset);
    // any value that parses and differs from the DB wins. These came from Jira, so they are
    // deliberately NOT added to `stamped` (no write-back → no loop).
    const [raiseId, responseId, completedId] = this.jiraApi.timeFieldIds;
    const f = src;
    const parseJiraDate = (v: any): Date | null => {
      if (typeof v !== 'string' || !v.trim()) return null;
      const d = new Date(v);
      return isNaN(d.getTime()) ? null : d;
    };
    const differs = (d: Date, cur: any) => !cur || d.getTime() !== new Date(cur).getTime();
    const jRaise = parseJiraDate(f[raiseId]);
    if (jRaise && differs(jRaise, ticket.timeRaised)) updates.timeRaised = jRaise;
    const jResp = parseJiraDate(f[responseId]);
    if (jResp && differs(jResp, ticket.timeResponse)) {
      updates.timeResponse = jResp;
      delete stamped.timeResponse; // Jira value wins → don't mirror it back
      updates.pendingAt = null;
    }
    const jComp = parseJiraDate(f[completedId]);
    if (jComp && differs(jComp, ticket.timeCompleted)) {
      updates.timeCompleted = jComp;
      delete stamped.timeCompleted;
    }

    // Jira native select fields (Team PIC / Category / Phân loại Ticket) -> display columns.
    // Accept either the Automation smart-value text or a native option object; only apply a
    // non-empty value (an empty/cleared field must not wipe the stored value).
    const optionText = (v: any): string | null => {
      if (v == null) return null;
      if (typeof v === 'string') return v.trim() || null;
      if (typeof v === 'object') return (v.value ?? v.name ?? '').toString().trim() || null;
      return null;
    };
    const clsIds = this.jiraApi.classificationFieldIds;
    const tp = optionText(f[clsIds.teamPic]);
    if (tp !== null && tp !== (ticket.teamPic ?? '')) updates.teamPic = tp;
    const cat = optionText(f[clsIds.category]);
    if (cat !== null && cat !== (ticket.jiraCategory ?? '')) updates.jiraCategory = cat;
    const tt = optionText(f[clsIds.ticketType]);
    if (tt !== null && tt !== (ticket.jiraTicketType ?? '')) updates.jiraTicketType = tt;

    // FRT outcome — stamped ONCE (like slaMet), but SELF-HEALING: any later event may score
    // it while frtMet is still null (covers responses stamped outside the webhook — the AI
    // auto-reply path, dashboard edits — and transient policy failures on the original event).
    if (ticket.frtMet == null) {
      const respondedAt: Date | null = updates.timeResponse ?? ticket.timeResponse ?? null;
      const completing = Boolean(updates.timeCompleted || ticket.timeCompleted);
      // A "response" whose only signal is the work-started status fallback on a transition
      // straight into a terminal status is a close-without-response: keep the Nhận milestone,
      // but the contract FRT was missed.
      const closedUnanswered =
        (!respondedAt && completing) ||
        (respondedViaStatusFallback && isCompletedStatus(jiraStatus));
      if (closedUnanswered) {
        updates.frtMet = false;
        updates.frtRisk = 'breached';
      } else if (respondedAt) {
        updates.frtRisk = 'responded';
        try {
          const policy = await this.slaRiskService.loadPolicy(ticket.organizationId);
          // A Jira override of timeRaised invalidates the stored deadline — recompute from
          // the corrected raise time.
          const effRaised: Date = updates.timeRaised ?? ticket.timeRaised;
          const effPriority: string | null = updates.priority ?? ticket.priority;
          const deadline =
            updates.timeRaised || !ticket.frtDeadline
              ? this.slaRiskService.computeFrtDeadline(
                  { timeRaised: effRaised, priority: effPriority },
                  policy,
                )
              : ticket.frtDeadline;
          if (deadline.getTime() !== (ticket.frtDeadline?.getTime() ?? NaN)) {
            updates.frtDeadline = deadline;
          }
          updates.frtMet = this.slaRiskService.wasFrtMet(
            {
              timeRaised: effRaised,
              priority: effPriority,
              frtDeadline: deadline,
              totalPausedMinutes: ticket.totalPausedMinutes,
            },
            respondedAt,
            policy,
          );
        } catch (err: any) {
          this.logger.warn(`frtMet compute failed for ${ticket.jiraIssueKey}: ${err?.message}`);
        }
      }
    }

    // If this event also corrected timeRaised (or the completion came from a Jira field
    // override), the slaMet stamped in the status block above used the stale raise time —
    // re-score it against the final values before persisting.
    if (
      updates.slaMet !== undefined &&
      updates.timeCompleted &&
      (updates.timeRaised || !stamped.timeCompleted)
    ) {
      try {
        const policy = await this.slaRiskService.loadPolicy(ticket.organizationId);
        updates.slaMet = this.slaRiskService.wasSlaMet(
          { ...ticket, timeRaised: updates.timeRaised ?? ticket.timeRaised },
          updates.timeCompleted,
          policy,
        );
      } catch (err: any) {
        this.logger.warn(`slaMet re-score failed for ${ticket.jiraIssueKey}: ${err?.message}`);
      }
    }

    // Always persist the idempotency marker (lastJiraUpdated) + last webhook timestamp,
    // so a subsequent stale/duplicate event is correctly ignored by the guard above.
    updates.metadata = {
      ...(ticket.metadata as any),
      lastWebhookUpdate: new Date().toISOString(),
      lastJiraUpdated: updatedStr,
      ...(changelog ? { lastChangelog: changelog.items } : {}),
    };

    await this.prisma.jiraTicket.update({
      where: { id: ticket.id },
      data: updates,
    });

    // Mirror only AUTO-STAMPED milestones back to Jira's datetime custom fields (best-effort).
    // Values that came from Jira (override path) are excluded from `stamped`, so we never
    // write them back — that would trigger a fresh event and loop.
    if (stamped.timeResponse || stamped.timeCompleted) {
      try {
        await this.jiraApi.updateTimeFields(ticket.jiraIssueKey, {
          timeResponse: stamped.timeResponse,
          timeCompleted: stamped.timeCompleted,
        });
      } catch (err: any) {
        this.logger.warn(
          `Write-back SLA time fields failed for ${ticket.jiraIssueKey}: ${err.message}`,
        );
      }
    }

    // Auto-pause/resume SLA on status change (updates.status is only set when it
    // actually changed, both sides already canonical).
    if (updates.status) {
      try {
        await this.slaPauseService.handleStatusChange(
          ticket.id,
          normalizeStatus(ticket.status),
          updates.status,
        );
      } catch (err: any) {
        this.logger.warn(`SLA pause/resume failed for ${ticket.jiraIssueKey}: ${err.message}`);
      }
    }

    this.logger.log(`Ticket ${ticket.jiraIssueKey} synced from Jira webhook`);
  }

  /**
   * Handle issue deleted event
   */
  private async handleIssueDeleted(ticket: any, issue: JiraWebhookEvent['issue']): Promise<void> {
    this.logger.warn(`Jira issue ${issue.key} deleted - marking in metadata`);

    // Don't delete from DB, just mark as deleted in Jira
    await this.prisma.jiraTicket.update({
      where: { id: ticket.id },
      data: {
        metadata: {
          ...(ticket.metadata as any),
          deletedInJira: true,
          deletedAt: new Date().toISOString(),
        },
      },
    });
  }

  /**
   * Handle comment created event
   */
  private async handleCommentCreated(ticket: any, event: any): Promise<void> {
    this.logger.debug(`Comment added to ${ticket.jiraIssueKey}`);

    const commentId = event.comment?.id;
    const comments: any[] = (ticket.metadata as any)?.comments || [];

    // Idempotency: skip if we've already stored this comment id (Jira retry/replay).
    if (commentId && comments.some((c) => c.id === commentId)) {
      this.logger.debug(`Duplicate comment ${commentId} for ${ticket.jiraIssueKey}; ignoring`);
      return;
    }

    comments.push({
      id: commentId,
      author: event.comment?.author?.displayName,
      body: event.comment?.body,
      created: event.comment?.created,
    });

    await this.prisma.jiraTicket.update({
      where: { id: ticket.id },
      data: {
        metadata: {
          ...(ticket.metadata as any),
          // Bound growth: keep only the most recent 100 comments in metadata.
          comments: comments.slice(-100),
        },
      },
    });
  }

  /**
   * Validate webhook signature (Jira uses HMAC-SHA256)
   */
  validateSignature(payload: string, signature: string, secret: string): boolean {
    const { createHmac, timingSafeEqual } = require('crypto');

    const expectedSignature = createHmac('sha256', secret).update(payload).digest('hex');

    const sigBuffer = Buffer.from(signature, 'hex');
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');

    if (sigBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return timingSafeEqual(sigBuffer, expectedBuffer);
  }
}
