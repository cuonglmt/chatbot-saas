import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/common/services/prisma.service';
import { ConversationAnalyzerService, IssueData } from '@/ai-engine/conversation-analyzer.service';
import { EmailIntake } from '@prisma/client';
import { RequiredField, resolveRequiredFields } from './email-intake.config';

export interface IntakeCheck {
  complete: boolean;
  /** Required fields the email is still missing (empty when complete). */
  missing: RequiredField[];
  /** Field values the LLM could extract (audit/debug). */
  collected: Record<string, string>;
}

type History = Array<{ role: 'user' | 'assistant'; content: string }>;

/**
 * Email "missing-info" gate for the orchestrator. For email-channel conversations it checks an
 * extracted issue against the configurable required-fields spec and, when something is missing,
 * drafts a single clarification email and tracks the loop state in the EmailIntake table.
 *
 * Only the COMPLETENESS check uses the LLM (reusing ConversationAnalyzerService's provider chain);
 * the clarification email is a deterministic Vietnamese template — no LLM dependency, no surprises.
 */
@Injectable()
export class EmailIntakeAgentService {
  private readonly logger = new Logger(EmailIntakeAgentService.name);
  private readonly emailInboxes = new Set<string>();
  private readonly requiredFields: RequiredField[];
  readonly maxRounds: number;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly analyzer: ConversationAnalyzerService,
  ) {
    // EMAIL_INBOXES: CSV of Chatwoot inbox ids that are email channels (mirrors AI_ENABLED_INBOXES).
    this.config
      .get<string>('EMAIL_INBOXES', '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((id) => this.emailInboxes.add(id));
    this.maxRounds = parseInt(this.config.get('EMAIL_INTAKE_MAX_ROUNDS', '1'), 10);
    this.requiredFields = resolveRequiredFields(this.config.get<string>('EMAIL_REQUIRED_FIELDS', ''));
    this.logger.log(
      `EmailIntake: ${this.emailInboxes.size} email inbox(es), maxRounds=${this.maxRounds}, ` +
        `${this.requiredFields.filter((f) => f.required).length} required field(s)`,
    );
  }

  /** Whether this inbox is an email channel that the intake gate applies to. */
  isEmailInbox(inboxId: string): boolean {
    return this.emailInboxes.has(inboxId);
  }

  /** Open (awaiting-info) intake for a conversation, or null. */
  async findOpen(conversationDbId: string): Promise<EmailIntake | null> {
    return this.prisma.emailIntake.findFirst({
      where: { conversationId: conversationDbId, status: 'awaiting_info' },
    });
  }

  /**
   * Decide whether the email carries every REQUIRED field. One LLM call against the active spec.
   * Fail-open: if the LLM is unavailable/unparseable, treat as complete (better to create a ticket
   * than to trap the customer in a clarification loop) — logged for visibility.
   */
  async check(issues: IssueData[], history: History, orgId?: string): Promise<IntakeCheck> {
    const required = this.requiredFields.filter((f) => f.required);
    if (!required.length) return { complete: true, missing: [], collected: {} };

    const prompt = this.buildCheckPrompt(issues, history, required);
    let raw: string;
    try {
      raw = await this.analyzer.complete(prompt, orgId);
    } catch (err: any) {
      this.logger.warn(`Intake check LLM failed (fail-open → complete): ${err?.message}`);
      return { complete: true, missing: [], collected: {} };
    }

    const parsed = this.parseCheck(raw);
    if (!parsed) {
      this.logger.warn('Intake check unparseable (fail-open → complete)');
      return { complete: true, missing: [], collected: {} };
    }

    const missingKeys = new Set(parsed.missing);
    const missing = required.filter((f) => missingKeys.has(f.key));
    return { complete: missing.length === 0, missing, collected: parsed.collected };
  }

  /** Deterministic Vietnamese clarification email listing the missing fields. */
  draftClarification(missing: RequiredField[], customerName: string): string {
    const bullets = missing
      .map((f) => `• ${f.label}: ${f.description}`)
      .join('\n');
    return (
      `Kính gửi ${customerName || 'Quý khách'},\n\n` +
      `Cảm ơn anh/chị đã liên hệ. Để bộ phận hỗ trợ tiếp nhận và xử lý nhanh, anh/chị vui lòng bổ sung giúp các thông tin sau:\n\n` +
      `${bullets}\n\n` +
      `Anh/chị chỉ cần trả lời ngay email này kèm các thông tin trên. Trân trọng cảm ơn!`
    );
  }

  /** Create the awaiting-info record (asked once). */
  async open(
    conversationDbId: string,
    organizationId: string,
    issues: IssueData[],
    sourceContext: string | undefined,
    missing: RequiredField[],
  ): Promise<EmailIntake> {
    return this.prisma.emailIntake.create({
      data: {
        conversationId: conversationDbId,
        organizationId,
        status: 'awaiting_info',
        rounds: 1,
        missingFields: missing.map((f) => f.key),
        issueDraft: issues as any,
        sourceContext: sourceContext ?? null,
        askedAt: new Date(),
      },
    });
  }

  /** Close an intake as completed (ticket created) or escalated (still missing after max rounds). */
  async close(id: string, status: 'completed' | 'escalated'): Promise<void> {
    await this.prisma.emailIntake.update({ where: { id }, data: { status } }).catch((e) => {
      this.logger.warn(`Failed to close intake ${id}: ${e?.message}`);
    });
  }

  /** Recover the stored issue snapshot as IssueData[]. */
  issuesOf(intake: EmailIntake): IssueData[] {
    const draft = intake.issueDraft;
    return Array.isArray(draft) ? (draft as unknown as IssueData[]) : [];
  }

  // ---- internals ----

  private buildCheckPrompt(issues: IssueData[], history: History, required: RequiredField[]): string {
    const fieldList = required
      .map((f) => `- ${f.key}: ${f.label} — ${f.description}`)
      .join('\n');
    const issueText = issues
      .map((i, n) => `Issue ${n + 1}: ${i.summary}\n${i.description || ''}`)
      .join('\n\n');
    const thread = history
      .map((m) => `[${m.role === 'user' ? 'KHÁCH' : 'HỖ TRỢ'}]: ${m.content}`)
      .join('\n')
      .slice(-4000);

    return `## Vai trò
Bạn kiểm tra xem một yêu cầu hỗ trợ qua email đã ĐỦ thông tin bắt buộc để tạo ticket chưa.

## Các trường BẮT BUỘC cần có
${fieldList}

## Vấn đề đã trích xuất
${issueText}

## Toàn bộ trao đổi email (mới nhất ở cuối)
${thread}

## Yêu cầu
- Với mỗi trường bắt buộc, xác định khách đã CUNG CẤP RÕ RÀNG hay CHƯA.
- Trả về DUY NHẤT một JSON, không kèm giải thích:
{"collected": {"<key>": "<giá trị tìm được>"}, "missing": ["<key của trường còn THIẾU>"]}
- "missing" chỉ gồm key của các trường bắt buộc ở trên mà khách CHƯA cung cấp. Nếu đủ hết, "missing" là [].`;
  }

  private parseCheck(raw: string): { missing: string[]; collected: Record<string, string> } | null {
    if (!raw) return null;
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const obj = JSON.parse(match[0]);
      const missing = Array.isArray(obj.missing) ? obj.missing.map(String) : [];
      const collected =
        obj.collected && typeof obj.collected === 'object' ? obj.collected : {};
      return { missing, collected };
    } catch {
      return null;
    }
  }
}
