import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmChainService } from './llm-chain.service';
import { SystemSelector } from '../common/system-codes';

export interface IssueData {
  summary: string;
  description: string;
  priority: 'high' | 'medium';
  category: string;
  system: SystemSelector;
  customerIssue: string;
  issueSubCategory?: string; // Logic, Sync, Data, Permission, Upload, API
  time_raise?: string;
  time_response?: string;
}

export interface ConversationAnalysis {
  shouldCreateTicket: boolean;
  reason: string;
  /** @deprecated use issues[] instead */
  ticketData: IssueData | null;
  /** Multiple issues extracted from one conversation (n8n style) */
  issues: IssueData[];
}

export interface ConversationInput {
  customerName: string;
  messages: Array<{
    senderType: string;
    content: string;
    createdAt: Date;
  }>;
  status: string;
  priority?: string | null;
}

@Injectable()
export class ConversationAnalyzerService {
  private readonly logger = new Logger(ConversationAnalyzerService.name);
  // Groq counts requested max_tokens against TPM/TPD, so the old hard-coded 8192
  // "reserved" 8k per call. 4096 is safe for the analyzer JSON; don't go lower
  // without prod verification — reasoning models (Kimi/Z.AI) emit reasoning_content
  // first and can truncate the JSON.
  private readonly maxTokens: number;

  constructor(
    private readonly config: ConfigService,
    private readonly chain: LlmChainService,
  ) {
    this.maxTokens = parseInt(this.config.get('LLM_ANALYZER_MAX_TOKENS', '4096'), 10) || 4096;
    this.logger.log(
      `Conversation analyzer chain: shared LlmChainService (+gemini leg) -> keyword-fallback (max_tokens=${this.maxTokens})`,
    );
  }

  isEnabled(): boolean {
    return this.chain.providerCount() > 0 || this.chain.hasGemini();
  }

  async analyzeConversation(
    input: ConversationInput,
    orgId?: string,
  ): Promise<ConversationAnalysis> {
    const prompt = this.buildPrompt(input);

    try {
      const text = await this.chain.completeText(prompt, {
        temperature: 0.1,
        maxTokens: this.maxTokens,
        geminiFallback: true,
        orgId,
      });
      return this.parseResponse(text, input);
    } catch {
      // Whole chain (incl. Gemini) dead → deterministic keyword fallback.
      this.chain.logRequest('keyword', 'fallback', 0, true, undefined, orgId);
      return this.fallbackAnalysis(input);
    }
  }

  /**
   * Generic single-prompt completion reusing the SAME provider chain as analyzeConversation
   * (LLM_PRIMARY → LLM_FALLBACK → Gemini). Returns the raw model text. Throws if every provider
   * fails or none is configured — callers decide how to degrade. Used by EmailIntakeAgentService
   * for the "missing-info" completeness check so we don't stand up a duplicate LLM client.
   */
  async complete(prompt: string, orgId?: string, opts: { maxTokens?: number } = {}): Promise<string> {
    return this.chain.completeText(prompt, {
      temperature: 0.1,
      maxTokens: opts.maxTokens ?? this.maxTokens,
      geminiFallback: true,
      orgId,
    });
  }

  private buildPrompt(input: ConversationInput): string {
    const messageHistory = input.messages
      .map((m) => {
        const ts = m.createdAt instanceof Date ? m.createdAt.toISOString() : m.createdAt;
        const sender = m.senderType === 'contact' ? 'CUSTOMER' : 'AGENT';
        return `[${ts}] - [${sender}]: ${m.content || ''}`;
      })
      .join('\n');

    return `## Vai trò
- Bạn là chuyên gia phân tích hội thoại hỗ trợ khách hàng (CS Analyst).
- Nhiệm vụ: Đọc log chat và trích xuất các Issue của KHÁCH HÀNG cần xử lý.

## Quy ước
- sender = AGENT: Nhân viên hỗ trợ (Smartlog care).
- sender = CUSTOMER: Khách hàng.

## Định dạng log
- Mỗi dòng: [<timestamp>] - [<sender>]: <message>
- <timestamp> là thời điểm gửi tin nhắn.

## Định nghĩa Issue (RẤT QUAN TRỌNG)
- Một Issue là khi khách hàng thực sự gặp TRỤC TRẶC với HỆ THỐNG/nghiệp vụ, hoặc cần hỗ trợ tra cứu/thao tác CỤ THỂ: báo lỗi, không thao tác được, dữ liệu sai/thiếu/mất, không đồng bộ, tìm giúp đơn/chuyến/container, yêu cầu cấu hình/phân quyền...
- CHỈ tạo Issue khi có vấn đề/yêu cầu RÕ RÀNG, CÓ THỂ HÀNH ĐỘNG được cho đội hỗ trợ.
- KHÔNG tạo Issue cho:
  - Câu hỏi xã giao / tán gẫu / chào hỏi / cảm ơn.
  - Câu hỏi về lịch làm việc, nhân sự, ngày nghỉ (ví dụ "PM nghỉ chủ nhật rồi hã", "mai có làm không", "trực không").
  - Câu hỏi chung chung KHÔNG gắn với một lỗi/thao tác hệ thống cụ thể.
  - Hỏi tiến độ ("xong chưa", "check giúp tới đâu rồi") khi không kèm vấn đề mới.
  - Khách hàng tự trao đổi/giải đáp nội bộ, hoặc trao đổi nội bộ của Agent.
- Khi không chắc đó có phải vấn đề hệ thống hay chỉ là câu hỏi xã giao → KHÔNG tạo Issue (trả {"issues": []}); nhánh trả lời chung sẽ xử lý.

## Quy tắc tách Issue
Tách thành các Issue riêng nếu:
1. Khác chủ đề (ví dụ: in nhãn pallet với phân quyền tài khoản).
2. Cùng chủ đề nhưng khác mã tham chiếu (Order ID / Trip ID / DO / DI / ST…).
3. Nếu một tin nhắn chứa nhiều mã tham chiếu cùng một lỗi → 1 Issue.
4. Khách hàng đổi ngữ cảnh đột ngột sang vấn đề mới.

## Quy tắc mã tham chiếu
- Chỉ dùng mã xuất hiện TRONG NỘI DUNG message.
- KHÔNG coi timestamp hay sender_id là mã tham chiếu.
- Mã hợp lệ: DI…, DO…, ST…, THP…, hoặc chuỗi số/mã trong nội dung.

## Priority (Độ ưu tiên)
- "high": có dấu hiệu block vận hành, khẩn cấp, từ khóa "gấp", "khẩn", "xe đang chờ", lỗi 4xx/5xx, không đồng bộ, không thấy đơn...
- "medium": các trường hợp còn lại.

## Lọc nhiễu
- Bỏ qua: message null/rỗng, chỉ tag tên, hỏi tiến độ, cảm ơn xã giao, yêu cầu không rõ ràng.
- Không tạo Issue chỉ từ "hỏi tiến độ / check chưa / khi nào xong…".
- Bỏ qua câu hỏi xã giao / chào hỏi / tán gẫu, và câu hỏi về lịch làm việc - nhân sự - ngày nghỉ
  (ví dụ "Nay chủ nhật PM nghỉ rồi hã", "mai có trực không") → trả {"issues": []}.
- Bỏ qua câu GIỤC / THÚC không kèm mô tả vấn đề cụ thể: "xử lý đi", "xử lý nhanh giúp",
  "tranh thủ giúp", "làm gấp giúp", "hôm qua đến giờ chưa nhận phản hồi", "giúp em với".
- Bỏ qua MẢNH VỤN nối tiếp không đứng độc lập (không tự nó nêu rõ vấn đề/hệ thống/thao tác):
  "vẫn lỗi", "vẫn fail nha", "vẫn vậy", "dạ", "ok em", "để đổi cho đúng thực tế ạ".
- QUY TẮC CHUNG: chỉ tạo Issue khi bản thân nội dung khách nêu được MỘT vấn đề/yêu cầu CỤ THỂ
  (lỗi gì, ở đâu, đơn/chuyến/mã nào, hoặc thao tác không làm được). Nếu chỉ là giục/mảnh vụn/
  cảm xúc mà không có nội dung cụ thể → KHÔNG tạo Issue.
- Nếu cả batch chỉ toàn loại trên (không có lỗi/yêu cầu hệ thống cụ thể) → trả {"issues": []}.

## Trích xuất thời gian
- "time_raise": timestamp DÒNG ĐẦU TIÊN khách hàng nêu Issue.
- "time_response": timestamp DÒNG ĐẦU TIÊN Agent phản hồi SAU time_raise. Null nếu không có.

## CONVERSATION LOG
Customer: ${input.customerName}
Status: ${input.status}
---
${messageHistory}
---

## Nhận diện hệ thống (RẤT QUAN TRỌNG)
Dựa vào nội dung conversation, xác định hệ thống liên quan:
- "COS": Container Operating System - quản lý container, booking, depot, hãng tàu, gate in/out, lệnh trả rỗng, phí lưu container
- "STM": Smart Transport Management - vận tải, chuyến xe, trip, đơn hàng giao nhận, lái xe, mobile app giao hàng, route, tracking
- "SWM": Smart Warehouse Management - kho hàng, nhập xuất kho, pallet, putaway, picking, tồn kho, SKU, inventory
- "default": không rõ hệ thống hoặc vấn đề chung (tài khoản, phân quyền chung, bảng giá...)

## Phân loại sub-category (issueSubCategory)
Dựa vào vấn đề, chọn 1 trong các giá trị sau:
- "Logic": lỗi tính toán, nghiệp vụ sai, kết quả không đúng
- "Sync": không đồng bộ dữ liệu giữa các hệ thống
- "Data": dữ liệu bị thiếu, sai, mất
- "Permission": phân quyền, tài khoản, truy cập
- "Upload": tải file, import/export
- "API": lỗi kết nối, timeout, API bên ngoài
Nếu không xác định được → null

## Yêu cầu đầu ra (RẤT QUAN TRỌNG - ĐỌC KỸ)

Trả về JSON THUẦN, KHÔNG markdown, KHÔNG giải thích:
{
  "issues": [
    {
      "summary": "<tối đa 10 từ, tiếng Việt, nêu rõ VẤN ĐỀ + HỆ THỐNG>",
      "description": "Hệ thống: <COS/TMS/WMS>\\nVấn đề: <mô tả ngắn>\\nMã tham chiếu: <mã nếu có>\\nChi tiết: <context>",
      "priority": "high" hoặc "medium",
      "category": "bug|feature_request|support|configuration",
      "system": "COS|STM|SWM|default",
      "customerIssue": "<1 dòng tóm tắt>",
      "issueSubCategory": "Logic|Sync|Data|Permission|Upload|API" hoặc null,
      "time_raise": "<ISO timestamp từ log>" hoặc null,
      "time_response": "<ISO timestamp agent phản hồi>" hoặc null
    }
  ]
}

## Quy tắc tách Issue (GIỐNG N8N WORKFLOW)
- Tách thành NHIỀU issue riêng biệt nếu: khác chủ đề, khác mã tham chiếu, khách đổi ngữ cảnh
- 1 tin nhắn nhiều mã cùng lỗi → 1 issue (summary nói "nhiều mã")
- 1 tin nhắn nhiều lỗi khác nhau → tách theo lỗi

## Quy tắc viết summary
- Tối đa 10 từ, KHÔNG chứa tên khách, KHÔNG chứa @mention
- KHÔNG copy nguyên tin nhắn. Phải TÓM TẮT vấn đề.
- Ví dụ tốt: "Lỗi đồng bộ đơn hàng TMS", "Không upload được bảng giá COS"
- Ví dụ XẤU: "@smartlog care ơi check giúp..."

## Quy tắc
- Nếu KHÔNG có issue → trả {"issues": []}
- TUYỆT ĐỐI không bịa mã đơn hàng
- TUYỆT ĐỐI không copy nguyên văn tin nhắn`;
  }

  private parseResponse(text: string, _input: ConversationInput): ConversationAnalysis {
    try {
      let cleaned = text
        .replace(/```json\s*/gi, '')
        .replace(/```\s*/g, '')
        .trim();

      // Extract JSON - try object first, then array
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/) || cleaned.match(/\[[\s\S]*\]/);
      if (jsonMatch) cleaned = jsonMatch[0];

      const parsed = JSON.parse(cleaned);

      // Handle new format: { issues: [...] }
      let issues: IssueData[] = [];
      if (Array.isArray(parsed.issues)) {
        issues = parsed.issues;
      } else if (Array.isArray(parsed)) {
        // Direct array format
        issues = parsed;
      } else if (parsed.ticketData) {
        // Legacy single-ticket format
        issues = [parsed.ticketData];
      }

      // Validate each issue - reject low quality
      issues = issues.filter((issue) => {
        if (!issue.summary || !issue.description) return false;
        const sum = issue.summary;
        if (sum.includes('@smartlog') || sum.includes('@Smartlog')) return false;
        if (sum.length > 80 || sum.split(' ').length > 20) return false;
        return true;
      });

      return {
        shouldCreateTicket: issues.length > 0,
        reason:
          issues.length > 0
            ? `${issues.length} issue(s) detected`
            : parsed.reason || 'No issues found',
        ticketData: issues[0] || null, // backward compat
        issues,
      };
    } catch (e) {
      this.logger.warn(`Failed to parse LLM response: ${(e as Error).message}`);
      this.logger.debug(`Raw LLM response (first 500 chars): ${text.substring(0, 500)}`);
      return {
        shouldCreateTicket: false,
        reason: 'LLM response parse failed',
        ticketData: null,
        issues: [],
      };
    }
  }

  private fallbackAnalysis(_input: ConversationInput): ConversationAnalysis {
    // Do NOT create tickets from fallback - quality is too low
    // Only LLM-analyzed conversations should create tickets
    return {
      shouldCreateTicket: false,
      reason: 'LLM analysis failed, skipping to avoid low-quality ticket',
      ticketData: null,
      issues: [],
    };
  }
}
