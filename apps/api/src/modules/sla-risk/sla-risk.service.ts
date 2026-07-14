import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { SlaRiskQueryDto } from './dto';
import {
  BusinessHoursConfig,
  calculateBusinessMinutes,
  calculateBreachAt,
  parseBusinessHoursConfig,
  getDefaultBusinessHoursConfig,
  isWithinBusinessHours,
  endOfNextBusinessDay,
} from './business-hours.util';
import { AfterHoursTargets, parseAfterHoursTargets, pickTargets } from './after-hours.util';
import {
  DEFAULT_THRESHOLDS,
  parseAlertConfig,
  PriorityThreshold,
  SlaPriority,
  SlaState,
} from './alert-config.util';

type RiskLevel = 'on_track' | 'at_risk' | 'breached' | 'resolved';
export type { SlaPriority } from './alert-config.util';

interface RiskResult {
  risk: RiskLevel;
  minutesRemaining: number | null;
  breachAt: Date | null;
}

export type FrtRiskLevel = 'on_track' | 'at_risk' | 'breached' | 'responded';

export interface FrtRiskResult {
  frtRisk: FrtRiskLevel;
  frtMinutesRemaining: number | null;
  frtDeadline: Date | null;
}

interface TicketInput {
  timeRaised: Date;
  timeCompleted?: Date | null;
  status: string;
  priority?: string | null;
  totalPausedMinutes?: number;
  isPaused?: boolean;
}

/**
 * Resolved SLA targets for an organization, derived from its default SlaPolicy
 * (FRT/RT per priority, in minutes) + business-hours config.
 */
export interface ResolvedSlaPolicy {
  businessHours: BusinessHoursConfig | null;
  /** 'business' — accrue business minutes only (legacy). 'calendar' — wall-clock 24/7;
   *  businessHours then only classifies raise time + "next business day" deadlines. */
  clockMode: 'business' | 'calendar';
  /** Targets for tickets raised outside business hours; null → in-hours targets always. */
  afterHours: AfterHoursTargets | null;
  rt: Record<SlaPriority, number>;
  frt: Record<SlaPriority, number>;
  // Customizable alert thresholds + presentation (resolved from SlaPolicy.alertConfig).
  thresholds: Record<SlaPriority, PriorityThreshold>;
  alertsEnabled: boolean;
  notifyOn: SlaState[];
  channels: { inApp: boolean; email: boolean; slack: boolean };
  states: Record<SlaState, { label: string; color: string }>;
  /** Priorities measured 24/7 (wall-clock) instead of business minutes. */
  count247: SlaPriority[];
}

@Injectable()
export class SlaRiskService {
  // Reference tier targets (informational endpoint only; risk is computed from SlaPolicy).
  private readonly TIER_RT_MINUTES: Record<string, number> = {
    strategic: 240,
    key: 480,
    medium: 1440,
    small: 4320,
  };
  private readonly TIER_FRT_MINUTES: Record<string, number> = {
    strategic: 15,
    key: 30,
    medium: 60,
    small: 240,
  };

  // Fallback targets (minutes) per priority when an org has no default SlaPolicy.
  // Mirrors the Prisma schema defaults on SlaPolicy.
  private readonly DEFAULT_RT_MINUTES: Record<SlaPriority, number> = {
    critical: 120,
    high: 240,
    medium: 1440,
    low: 2880,
  };
  private readonly DEFAULT_FRT_MINUTES: Record<SlaPriority, number> = {
    critical: 5,
    high: 15,
    medium: 60,
    low: 240,
  };

  // Per-org resolved-policy cache with TTL (fixes the previous never-invalidated cache).
  private policyCache = new Map<string, { value: ResolvedSlaPolicy; expiresAt: number }>();
  private readonly cacheTtlMs = parseInt(process.env.SLA_POLICY_CACHE_TTL_MS ?? '60000', 10);

  constructor(private readonly prisma: PrismaService) {}

  /** Drop the cached policy for an org (call after an SLA policy is created/updated/set-default). */
  invalidate(orgId?: string) {
    if (orgId) this.policyCache.delete(orgId);
    else this.policyCache.clear();
  }

  /**
   * Map a free-form ticket priority to an SLA bucket. Handles Jira names AND the numeric
   * Jira priority ids the schema documents (1=Highest … 5=Lowest), plus common synonyms,
   * so a non-standard value is not silently collapsed to 'medium'.
   */
  mapPriority(priority?: string | null): SlaPriority {
    switch ((priority ?? '').trim().toLowerCase()) {
      case '1':
      case 'highest':
      case 'critical':
      case 'urgent':
      case 'blocker':
        return 'critical';
      case '2':
      case 'high':
        return 'high';
      case '4':
      case 'low':
      case '5':
      case 'lowest':
      case 'minor':
        return 'low';
      case '3':
      case 'medium':
      case 'normal':
      default:
        return 'medium';
    }
  }

  /**
   * Load the org's default SlaPolicy (FRT/RT per priority + business hours), cached with TTL.
   * Falls back to schema defaults when no default policy exists.
   */
  async loadPolicy(orgId: string): Promise<ResolvedSlaPolicy> {
    const cached = this.policyCache.get(orgId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const policy = await this.prisma.slaPolicy.findFirst({
      where: { organizationId: orgId, isDefault: true },
    });

    const alert = parseAlertConfig(policy?.alertConfig);

    const value: ResolvedSlaPolicy = {
      // Fall back to the documented VN standard (08:30–18:00 Mon–Sat) when the org has no
      // default policy or an unconfigured businessHours; otherwise SLA would be measured
      // 24/7 wall-clock and fire false breaches overnight/on weekends. count247 priorities
      // still override this to 24/7 in computeRisk.
      businessHours:
        parseBusinessHoursConfig(policy?.businessHours) ?? getDefaultBusinessHoursConfig(),
      clockMode: policy?.clockMode === 'calendar' ? 'calendar' : 'business',
      afterHours: parseAfterHoursTargets(policy?.afterHoursTargets),
      rt: policy
        ? {
            critical: policy.rtCritical,
            high: policy.rtHigh,
            medium: policy.rtMedium,
            low: policy.rtLow,
          }
        : { ...this.DEFAULT_RT_MINUTES },
      frt: policy
        ? {
            critical: policy.frtCritical,
            high: policy.frtHigh,
            medium: policy.frtMedium,
            low: policy.frtLow,
          }
        : { ...this.DEFAULT_FRT_MINUTES },
      thresholds: alert.thresholds,
      alertsEnabled: policy ? policy.alertsEnabled : true,
      notifyOn: alert.notifyOn,
      channels: alert.channels,
      states: alert.states,
      count247: alert.count247,
    };

    this.policyCache.set(orgId, { value, expiresAt: Date.now() + this.cacheTtlMs });
    return value;
  }

  /**
   * Historical SLA outcome at the moment of completion: was the ticket resolved within its RT
   * budget? Deterministic from the stored timestamps (timeRaised → completedAt) minus paused
   * time, using the SAME business-hours math as the live risk engine. Stamped once into
   * JiraTicket.slaMet by the Jira webhook so compliance analytics read a stable outcome instead
   * of the timing-dependent live slaRisk flag.
   */
  wasSlaMet(
    ticket: { timeRaised: Date; priority?: string | null; totalPausedMinutes?: number | null },
    completedAt: Date,
    policy: ResolvedSlaPolicy,
  ): boolean {
    const { rtMinutes, accrualHours } = this.resolveTargets(ticket, policy);
    const paused = ticket.totalPausedMinutes ?? 0;
    const elapsed = accrualHours
      ? calculateBusinessMinutes(ticket.timeRaised, completedAt, accrualHours) - paused
      : Math.round((completedAt.getTime() - ticket.timeRaised.getTime()) / 60000) - paused;
    return elapsed <= rtMinutes;
  }

  /**
   * Single source of truth for a ticket's SLA targets + clock (used by BOTH the RT and the
   * FRT paths so they can never disagree on raise-time classification or target set):
   * - Targets come from the after-hours set when the ticket was raised outside business
   *   hours and the policy defines one (contract Bảng 2), else the in-hours set. After-hours
   *   targets are denominated in CALENDAR minutes, so they are honored only in 'calendar'
   *   clockMode — applying them to business-minute accrual would stretch a 16h budget into
   *   ~1.7 working days (review #8).
   * - accrualHours is the business-hours config elapsed time accrues against, or null for
   *   wall-clock: always null in 'calendar' clockMode (G4: contract hours are calendar
   *   hours), and null for count247 priorities in legacy 'business' mode.
   */
  private resolveTargets(
    ticket: { timeRaised: Date; priority?: string | null },
    policy: ResolvedSlaPolicy,
  ): {
    priority: SlaPriority;
    frtTarget: number | 'next_business_day';
    rtMinutes: number;
    accrualHours: BusinessHoursConfig | null;
  } {
    const priority = this.mapPriority(ticket.priority);
    const inHours = {
      frt: policy.frt[priority] ?? this.DEFAULT_FRT_MINUTES.medium,
      rt: policy.rt[priority] ?? this.DEFAULT_RT_MINUTES.medium,
    };
    const raisedInBusinessHours =
      !policy.businessHours || isWithinBusinessHours(ticket.timeRaised, policy.businessHours);
    const afterHours = policy.clockMode === 'calendar' ? policy.afterHours : null;
    const picked = pickTargets(inHours, afterHours, priority, raisedInBusinessHours);

    const accrualHours =
      policy.clockMode === 'calendar' || policy.count247.includes(priority)
        ? null
        : policy.businessHours;

    return { priority, frtTarget: picked.frt, rtMinutes: picked.rt, accrualHours };
  }

  /**
   * FRT deadline for a ticket: the (in/after-hours) response target applied to timeRaised.
   * 'next_business_day' → end of the next business day (contract "Trong ngày tiếp theo");
   * numeric minutes → wall-clock in calendar mode / count247, business-hours walk otherwise.
   */
  computeFrtDeadline(
    ticket: { timeRaised: Date; priority?: string | null },
    policy: ResolvedSlaPolicy,
  ): Date {
    const { frtTarget, accrualHours } = this.resolveTargets(ticket, policy);

    if (frtTarget === 'next_business_day') {
      return endOfNextBusinessDay(
        ticket.timeRaised,
        policy.businessHours ?? getDefaultBusinessHoursConfig(),
      );
    }

    return accrualHours
      ? calculateBreachAt(ticket.timeRaised, frtTarget, accrualHours)
      : new Date(ticket.timeRaised.getTime() + frtTarget * 60000);
  }

  /**
   * Pause credit for the FRT clock: the deadline shifts forward by the paused minutes.
   * Applied wall-clock — exact in 'calendar' mode (the deployed standard, where pauses are
   * recorded wall-clock too); in legacy business mode it is an approximation.
   */
  private frtEffectiveDeadline(deadline: Date, pausedMinutes?: number | null): Date {
    const paused = pausedMinutes ?? 0;
    return paused > 0 ? new Date(deadline.getTime() + paused * 60000) : deadline;
  }

  /** Historical FRT outcome: did the response land within its deadline? (mirror of wasSlaMet) */
  wasFrtMet(
    ticket: {
      timeRaised: Date;
      priority?: string | null;
      frtDeadline?: Date | null;
      totalPausedMinutes?: number | null;
    },
    respondedAt: Date,
    policy: ResolvedSlaPolicy,
  ): boolean {
    const deadline = ticket.frtDeadline ?? this.computeFrtDeadline(ticket, policy);
    const effective = this.frtEffectiveDeadline(deadline, ticket.totalPausedMinutes);
    return respondedAt.getTime() <= effective.getTime();
  }

  /**
   * Live FRT risk for an open ticket. 'responded' once the response milestone exists;
   * otherwise on_track/at_risk/breached against frtDeadline. The at-risk window reuses the
   * priority threshold but is capped at 50% of the FRT budget — FRT budgets are short and
   * the default RT threshold (≤120' remaining) would flag a fresh ticket immediately.
   */
  computeFrtRisk(
    ticket: {
      timeRaised: Date;
      timeResponse?: Date | null;
      priority?: string | null;
      frtDeadline?: Date | null;
      totalPausedMinutes?: number | null;
    },
    policy: ResolvedSlaPolicy,
  ): FrtRiskResult {
    if (ticket.timeResponse) {
      return {
        frtRisk: 'responded',
        frtMinutesRemaining: null,
        frtDeadline: ticket.frtDeadline ?? null,
      };
    }

    // frtDeadline (returned/persisted) is the CONTRACT deadline; the state judgement runs
    // against the pause-credited effective deadline so a waiting-customer pause before the
    // first response does not fire a false "trễ hạn phản hồi" alert.
    const deadline = ticket.frtDeadline ?? this.computeFrtDeadline(ticket, policy);
    const effective = this.frtEffectiveDeadline(deadline, ticket.totalPausedMinutes);
    const { priority, accrualHours } = this.resolveTargets(ticket, policy);
    const minutesBetween = (a: Date, b: Date) =>
      accrualHours
        ? calculateBusinessMinutes(a, b, accrualHours)
        : Math.round((b.getTime() - a.getTime()) / 60000);

    const now = new Date();
    const remaining =
      now.getTime() <= effective.getTime()
        ? minutesBetween(now, effective)
        : -minutesBetween(effective, now);
    const budget = Math.max(1, minutesBetween(ticket.timeRaised, effective));

    const threshold = policy.thresholds[priority] ?? DEFAULT_THRESHOLDS[priority];
    const warnMinutes =
      threshold.mode === 'percent'
        ? budget * (1 - threshold.warnAt / 100)
        : Math.min(threshold.warnAt, budget * 0.5);
    const frtRisk = remaining < 0 ? 'breached' : remaining <= warnMinutes ? 'at_risk' : 'on_track';

    return { frtRisk, frtMinutesRemaining: remaining, frtDeadline: deadline };
  }

  /** Compute risk for a ticket using the resolved org policy (priority-driven RT + thresholds). */
  computeRisk(ticket: TicketInput, policy: ResolvedSlaPolicy): RiskResult {
    const { rtMinutes, accrualHours, priority } = this.resolveTargets(ticket, policy);
    const threshold = policy.thresholds[priority] ?? DEFAULT_THRESHOLDS[priority];
    return this.calculateRisk(ticket, rtMinutes, accrualHours, threshold);
  }

  /**
   * Decide the alert state from remaining minutes using the priority's customizable
   * threshold (replaces the old hardcoded `< 120` rule).
   */
  private resolveState(
    minutesRemaining: number,
    rtBudget: number,
    threshold: PriorityThreshold,
  ): 'on_track' | 'at_risk' | 'breached' {
    if (minutesRemaining < 0) return 'breached';
    const warnMinutes =
      threshold.mode === 'percent'
        ? rtBudget * (1 - threshold.warnAt / 100) // remaining (100 - warnAt)% of budget
        : threshold.warnAt;
    return minutesRemaining <= warnMinutes ? 'at_risk' : 'on_track';
  }

  /**
   * Pure risk math given a resolution-time budget (minutes) and the priority threshold.
   * `totalPausedMinutes` is interpreted in the SAME unit as the elapsed calculation
   * (business minutes when businessHours is set — see SlaPauseService.resume).
   * When `threshold` is omitted the legacy default (≤120 minutes → at_risk) is used.
   */
  calculateRisk(
    ticket: TicketInput,
    rtMinutes: number,
    businessHours?: BusinessHoursConfig | null,
    threshold: PriorityThreshold = { mode: 'minutes', warnAt: 120 },
  ): RiskResult {
    const now = new Date();

    if (ticket.timeCompleted || ['done', 'closed', 'resolved'].includes(ticket.status)) {
      return { risk: 'resolved', minutesRemaining: null, breachAt: null };
    }

    const pausedMinutes = ticket.totalPausedMinutes ?? 0;

    let elapsedBusinessMinutes: number;
    let breachAt: Date;

    if (businessHours) {
      elapsedBusinessMinutes =
        calculateBusinessMinutes(ticket.timeRaised, now, businessHours) - pausedMinutes;
      breachAt = calculateBreachAt(ticket.timeRaised, rtMinutes + pausedMinutes, businessHours);
    } else {
      const elapsedMs = now.getTime() - ticket.timeRaised.getTime();
      elapsedBusinessMinutes = Math.round(elapsedMs / 60000) - pausedMinutes;
      breachAt = new Date(ticket.timeRaised.getTime() + (rtMinutes + pausedMinutes) * 60 * 1000);
    }

    const minutesRemaining = rtMinutes - elapsedBusinessMinutes;
    const risk = this.resolveState(minutesRemaining, rtMinutes, threshold);

    return { risk, minutesRemaining: Math.round(minutesRemaining), breachAt };
  }

  getPendingAgingBucket(pendingAt: Date): string {
    const hoursAgo = (Date.now() - pendingAt.getTime()) / 3600000;
    if (hoursAgo >= 72) return '>3d';
    if (hoursAgo >= 48) return '2-3d';
    if (hoursAgo >= 24) return '1-2d';
    if (hoursAgo >= 12) return '12-24h';
    return 'fresh';
  }

  async getCountdowns(orgId: string, query: SlaRiskQueryDto) {
    const where: Record<string, any> = {
      organizationId: orgId,
      status: { notIn: ['done', 'closed'] },
    };

    if (query.asmId) where['asmId'] = query.asmId;
    if (query.customerId) where['customerId'] = query.customerId;
    if (query.tier) where['customer'] = { tier: query.tier };

    // NOTE: no DB-level `take` here — risk (and therefore urgency ordering) is computed in
    // memory below, so limiting before ordering would return an arbitrary heap-order subset
    // that omits the most-urgent tickets. Fetch all open tickets for the org, then slice
    // after sorting by minutesRemaining. Open-ticket counts per org are bounded.
    const tickets = await this.prisma.jiraTicket.findMany({
      where,
      include: { customer: { select: { tier: true, name: true } } },
    });

    const policy = await this.loadPolicy(orgId);

    const results = tickets
      .map((ticket) => {
        const riskResult = this.computeRisk(ticket, policy);
        const frtResult = this.computeFrtRisk(ticket, policy);
        return {
          id: ticket.id,
          jiraIssueKey: ticket.jiraIssueKey,
          summary: ticket.summary,
          customerName: ticket.customerName,
          tier: ticket.customer?.tier ?? 'medium',
          priority: this.mapPriority(ticket.priority),
          status: ticket.status,
          timeRaised: ticket.timeRaised,
          isPaused: ticket.isPaused,
          totalPausedMinutes: ticket.totalPausedMinutes,
          ...riskResult,
          ...frtResult,
        };
      })
      .filter((t) => {
        if (!query.riskLevel) return t.risk !== 'resolved';
        return t.risk === query.riskLevel;
      })
      .sort((a, b) => {
        if (a.minutesRemaining === null) return 1;
        if (b.minutesRemaining === null) return -1;
        return a.minutesRemaining - b.minutesRemaining;
      });

    // Limit AFTER computing + sorting so we return the most-urgent N, not an arbitrary subset.
    return results.slice(0, query.limit ?? 20);
  }

  async getPendingAgingSummary(orgId: string) {
    const tickets = await this.prisma.jiraTicket.findMany({
      where: {
        organizationId: orgId,
        pendingAt: { not: null },
        status: { notIn: ['done', 'closed'] },
      },
      select: { id: true, pendingAt: true },
    });

    const buckets: Record<string, number> = {
      '>3d': 0,
      '2-3d': 0,
      '1-2d': 0,
      '12-24h': 0,
      fresh: 0,
    };

    for (const ticket of tickets) {
      if (ticket.pendingAt) {
        const bucket = this.getPendingAgingBucket(ticket.pendingAt);
        buckets[bucket] = (buckets[bucket] ?? 0) + 1;
      }
    }

    return { buckets, total: tickets.length };
  }

  async getRiskCounts(orgId: string) {
    const open = { organizationId: orgId, status: { notIn: ['done', 'closed'] } };
    // FRT counts only cover the live response clock: no response milestone yet.
    const frtOpen = { ...open, timeResponse: null };
    const [onTrack, atRisk, breached, pendingTooLong, frtAtRisk, frtBreached] = await Promise.all([
      this.prisma.jiraTicket.count({ where: { ...open, slaRisk: 'on_track' } }),
      this.prisma.jiraTicket.count({ where: { ...open, slaRisk: 'at_risk' } }),
      this.prisma.jiraTicket.count({ where: { ...open, slaRisk: 'breached' } }),
      this.prisma.jiraTicket.count({
        where: { ...open, pendingAt: { lte: new Date(Date.now() - 72 * 3600 * 1000) } },
      }),
      this.prisma.jiraTicket.count({ where: { ...frtOpen, frtRisk: 'at_risk' } }),
      this.prisma.jiraTicket.count({ where: { ...frtOpen, frtRisk: 'breached' } }),
    ]);

    return {
      on_track: onTrack,
      at_risk: atRisk,
      breached,
      pending_too_long: pendingTooLong,
      frt_at_risk: frtAtRisk,
      frt_breached: frtBreached,
    };
  }

  getTierTargets() {
    return { frt: this.TIER_FRT_MINUTES, rt: this.TIER_RT_MINUTES };
  }
}
