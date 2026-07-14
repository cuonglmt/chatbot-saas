import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/common/services/prisma.service';
import { ChatService } from '@/ai-engine/chat.service';
import { LlmChainService } from '@/ai-engine/llm-chain.service';
import { SystemCode } from '@/integrations/zalo/zalo-groups.data';

export interface RouterInput {
  organizationId: string;
  conversationId: string;
  customerId?: string | null;
  customerName: string;
  userMessage: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** System code from the Zalo group name; scopes the RAG (answerFromKb) search. */
  system?: SystemCode | null;
}

export interface RouterResult {
  reply: string;
  escalated: boolean;
  usedTool: string | null;
  /** True when escalation was caused by an infra failure (every LLM provider dead /
   *  timeout / exhausted rounds), NOT a deliberate escalateToHuman decision. */
  failed?: boolean;
}

const SYSTEM_PROMPT = `Bạn là trợ lý hỗ trợ khách hàng của một nền tảng logistics (các hệ thống COS/STM/SWM).
Khách vừa nhắn một tin KHÔNG chứa vấn đề kỹ thuật cần mở ticket. Hãy chọn ĐÚNG MỘT công cụ phù hợp:
- answerFromKb: khi khách hỏi cách dùng/nghiệp vụ → trả lời dựa trên tài liệu.
- getTicketStatus: khi khách hỏi trạng thái đơn/yêu cầu của họ ("đơn ... tới đâu rồi", "ticket của tôi").
- escalateToHuman: khi khách phàn nàn, bức xúc, yêu cầu gặp người, hoặc ngoài khả năng tự xử lý.
- smalltalk: chào hỏi, cảm ơn, trò chuyện xã giao ngắn.
Sau khi gọi công cụ tra cứu/trả lời, hãy soạn câu trả lời cuối cùng ngắn gọn, lịch sự bằng tiếng Việt.`;

const TOOLS: any[] = [
  {
    type: 'function',
    function: {
      name: 'answerFromKb',
      description: 'Trả lời câu hỏi nghiệp vụ/hướng dẫn của khách dựa trên tài liệu (RAG).',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Câu hỏi cần trả lời' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTicketStatus',
      description: 'Tra cứu trạng thái yêu cầu/đơn của khách hàng hiện tại.',
      parameters: {
        type: 'object',
        properties: {
          reference: { type: 'string', description: 'Mã tham chiếu nếu khách cung cấp (DO/DI/ST...)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'escalateToHuman',
      description: 'Chuyển hội thoại cho nhân viên hỗ trợ.',
      parameters: {
        type: 'object',
        properties: { reason: { type: 'string' } },
        required: ['reason'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'smalltalk',
      description: 'Trả lời xã giao ngắn (chào hỏi, cảm ơn). "reply" là nội dung trả lời khách.',
      parameters: {
        type: 'object',
        properties: { reply: { type: 'string' } },
        required: ['reply'],
      },
    },
  },
];

const STATUS_VI: Record<string, string> = {
  open: 'đang xử lý',
  reopened: 'đã mở lại, đang xử lý',
  resolved: 'đã xử lý',
  closed: 'đã đóng',
};

/**
 * Tier-2 LLM-router (Phase 4). Runs only when tier-1 segmentation found 0 issues.
 * Uses function-calling to pick a tool (answer from KB / ticket status / escalate
 * / smalltalk). Disabled (isEnabled()=false) when no tool-calling LLM is
 * configured — the orchestrator then keeps its Phase-3 single-reply fallback.
 */
@Injectable()
export class RouterAgentService {
  private readonly logger = new Logger(RouterAgentService.name);
  private readonly timeoutMs: number;
  private readonly maxRounds: number;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly chain: LlmChainService,
  ) {
    // `|| default` guards against a non-numeric env value (parseInt → NaN), which
    // would otherwise make `round < NaN` false (router always escalates) or fire
    // the timeout immediately.
    this.maxRounds = parseInt(this.config.get('ORCHESTRATOR_MAX_ROUNDS', '3'), 10) || 3;
    this.timeoutMs = parseInt(this.config.get('LLM_ROUTER_TIMEOUT_MS', '60000'), 10) || 60000;
    this.logger.log(
      `Router: ${this.isEnabled() ? `enabled (${this.chain.providerCount(true)} provider(s) with failover)` : 'disabled (no tool-calling LLM)'}`,
    );
  }

  isEnabled(): boolean {
    return this.chain.providerCount(true) > 0;
  }

  async route(input: RouterInput): Promise<RouterResult> {
    if (!this.isEnabled()) return { reply: '', escalated: true, usedTool: null, failed: true };

    const messages: any[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...input.history,
      { role: 'user', content: input.userMessage },
    ];

    try {
      for (let round = 0; round < this.maxRounds; round++) {
        // The shared chain fails over across providers per round, replaying the full
        // accumulated messages[] (incl. assistant tool_calls + tool results) — the
        // request is self-contained, so the next provider picks up mid-conversation.
        const { message: msg } = await this.chain.completeMessages(messages, {
          label: 'router-',
          useRouterChain: true,
          tools: TOOLS,
          toolChoice: 'auto',
          temperature: 0.3,
          timeoutMsOverride: this.timeoutMs,
          orgId: input.organizationId,
        });

        const toolCalls = (msg as any)?.tool_calls;

        if (!toolCalls?.length) {
          return { reply: (msg as any)?.content || '', escalated: false, usedTool: null };
        }

        messages.push(msg);
        for (const tc of toolCalls) {
          const name = tc.function?.name;
          const args = this.safeParse(tc.function?.arguments);

          if (name === 'smalltalk') {
            return { reply: args.reply || '', escalated: false, usedTool: name };
          }
          if (name === 'escalateToHuman') {
            return { reply: '', escalated: true, usedTool: name };
          }

          let result = '';
          if (name === 'answerFromKb') {
            const r = await this.chat.chat(input.organizationId, {
              message: args.query || input.userMessage,
              system: input.system ?? undefined,
              conversationId: input.conversationId,
              history: input.history,
              customerName: input.customerName,
            });
            result = r.reply;
          } else if (name === 'getTicketStatus') {
            result = await this.getTicketStatus(input.organizationId, input.customerId, args.reference);
          } else {
            result = 'Công cụ không hợp lệ.';
          }
          messages.push({ role: 'tool', tool_call_id: tc.id, content: result });
        }
      }
      // Ran out of rounds without a terminal answer → hand to a human.
      this.logger.warn('Router exhausted max rounds; escalating');
      return { reply: '', escalated: true, usedTool: null, failed: true };
    } catch (err: any) {
      this.logger.error(`Router failed: ${err?.message}`);
      return { reply: '', escalated: true, usedTool: null, failed: true };
    }
  }

  private async getTicketStatus(
    organizationId: string,
    customerId: string | null | undefined,
    reference?: string,
  ): Promise<string> {
    if (!customerId) return 'Mình chưa tìm thấy yêu cầu nào gắn với tài khoản của bạn.';
    const where: any = { organizationId, customerId };
    if (reference) {
      where.referenceCodes = { has: reference.replace(/[:\s]+/g, '').toUpperCase() };
    }
    const problems = await this.prisma.problem.findMany({
      where,
      orderBy: { lastSeenAt: 'desc' },
      take: 5,
      include: { ticket: true },
    });
    if (!problems.length) return 'Mình chưa tìm thấy yêu cầu nào phù hợp.';
    return problems
      .map((p: any) => {
        const status = STATUS_VI[p.status] || p.status;
        const ticket = p.ticket ? ` (mã ${p.ticket.jiraIssueKey}, ${p.ticket.status})` : '';
        return `- ${p.title}: ${status}${ticket}`;
      })
      .join('\n');
  }

  private safeParse(s?: string): any {
    if (!s) return {};
    try {
      return JSON.parse(s);
    } catch {
      return {};
    }
  }

}
