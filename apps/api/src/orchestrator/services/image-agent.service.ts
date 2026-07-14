import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { GoogleGenerativeAI } from '@google/generative-ai';

/**
 * Vision agent + provider gateway. Reads error screenshots customers attach and extracts the
 * concrete error info (verbatim error text, screen/function, reference codes) so the ticket
 * describes the actual problem instead of an abstract summary. Also downloads the image bytes
 * so they can be re-hosted on our domain (see AttachmentController).
 *
 * The model is NOT hard-wired: `VISION_PROVIDERS` (comma-separated, ordered) builds a fallback
 * chain so we can switch/stack providers by config without touching orchestrator code:
 *   - `gemini`           → Google Gemini multimodal (GEMINI_API_KEY + VISION_MODEL).
 *   - any other name <P> → an OpenAI-compatible vision model, reusing the existing LLM_<P>_*
 *                          provider keys (LLM_<P>_API_KEY / _BASE_URL) + LLM_<P>_VISION_MODEL.
 * describe() tries each provider in order and returns the first that answers; if all fail
 * (quota/timeout/none configured) it returns null and the ticket still gets the re-hosted link.
 */
const VISION_PROMPT = `Bạn là trợ lý phân tích ẢNH cho đội hỗ trợ kỹ thuật hệ thống logistics Smartlog (TMS/WMS/COS).
Mô tả NGẮN GỌN bằng tiếng Việt những gì THỰC SỰ có trong ảnh, phục vụ nhân viên xử lý lỗi:
- Thông báo lỗi: trích NGUYÊN VĂN dòng lỗi/popup nếu có (mã lỗi, message, code 4xx/5xx).
- Màn hình/chức năng: tên menu, tiêu đề màn hình.
- Mã tham chiếu nhìn thấy: đơn/booking/container/chuyến (DO, DI, ST, THP, số booking…).
- Trạng thái/nút bấm liên quan đến lỗi.
TUYỆT ĐỐI KHÔNG suy diễn/bịa thông tin không có trong ảnh.
Nếu ảnh không chứa thông tin lỗi (ảnh chat, biểu cảm, ảnh chụp linh tinh) → trả đúng: "Ảnh không có thông tin lỗi rõ ràng."
Trả lời gọn (tối đa ~6 dòng), không markdown.`;

interface VisionProvider {
  name: string;
  kind: 'gemini' | 'openai';
  model: string;
  timeoutMs: number;
  gemini?: ReturnType<GoogleGenerativeAI['getGenerativeModel']>;
  openai?: OpenAI;
}

// Per-provider transport defaults (mirrors ConversationAnalyzer's registry).
const PROVIDER_DEFAULTS: Record<string, { timeout: number; needsUserAgent: boolean }> = {
  gemini: { timeout: 30000, needsUserAgent: false },
  groq: { timeout: 30000, needsUserAgent: false },
  zai: { timeout: 90000, needsUserAgent: false },
  kimi: { timeout: 180000, needsUserAgent: true },
};

@Injectable()
export class ImageAgentService {
  private readonly logger = new Logger(ImageAgentService.name);
  private readonly providers: VisionProvider[] = [];
  private readonly maxBytes: number;
  private readonly timeoutMs: number;

  constructor(private readonly config: ConfigService) {
    const enabled = this.config.get<string>('VISION_ENABLED', 'true') !== 'false';
    this.maxBytes = parseInt(this.config.get<string>('VISION_MAX_BYTES', '5242880'), 10); // 5MB
    this.timeoutMs = parseInt(this.config.get<string>('VISION_TIMEOUT_MS', '30000'), 10);

    if (enabled) {
      const order = this.config
        .get<string>('VISION_PROVIDERS', 'gemini')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      for (const name of order) {
        const p = this.buildProvider(name);
        if (p) this.providers.push(p);
      }
    }

    const chain = this.providers.map((p) => `${p.name}(${p.model})`);
    this.logger.log(
      `ImageAgent: vision ${this.providers.length ? `chain ${chain.join(' -> ')}` : 'OFF'}`,
    );
  }

  /** Resolve one provider name into a usable client, or null if its key/model is missing. */
  private buildProvider(name: string): VisionProvider | null {
    const defaults = PROVIDER_DEFAULTS[name] ?? { timeout: this.timeoutMs, needsUserAgent: false };
    const timeoutMs = Math.max(defaults.timeout, this.timeoutMs);

    if (name === 'gemini') {
      const key = this.config.get<string>('GEMINI_API_KEY', '');
      if (!key || key === 'your-gemini-api-key-here') return null;
      const model = this.config.get<string>('VISION_MODEL', 'gemini-2.0-flash');
      return {
        name,
        kind: 'gemini',
        model,
        timeoutMs,
        gemini: new GoogleGenerativeAI(key).getGenerativeModel({ model }),
      };
    }

    // OpenAI-compatible vision provider — reuse the existing LLM_<P>_* credentials.
    const prefix = `LLM_${name.toUpperCase()}`;
    const apiKey = this.config.get<string>(`${prefix}_API_KEY`, '');
    const baseUrl = this.config.get<string>(`${prefix}_BASE_URL`, '');
    // A vision-capable model is required; the chat model usually is NOT multimodal.
    const model = this.config.get<string>(`${prefix}_VISION_MODEL`, '');
    if (!apiKey || !model) {
      this.logger.warn(
        `VISION_PROVIDERS lists "${name}" but ${prefix}_API_KEY or ${prefix}_VISION_MODEL is empty, skipping`,
      );
      return null;
    }
    return {
      name,
      kind: 'openai',
      model,
      timeoutMs,
      openai: new OpenAI({
        apiKey,
        ...(baseUrl && { baseURL: baseUrl }),
        ...(defaults.needsUserAgent && { defaultHeaders: { 'User-Agent': 'chatbot-saas/1.0' } }),
      }),
    };
  }

  isEnabled(): boolean {
    return this.providers.length > 0;
  }

  /** Download an attachment; only returns image bytes (skips non-image / oversized). */
  async fetchImage(url: string): Promise<{ bytes: Buffer; mime: string } | null> {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
      const r = await fetch(url, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) return null;
      const mime = (r.headers.get('content-type') || '').split(';')[0].trim();
      if (!mime.startsWith('image/')) return null;
      const declared = Number(r.headers.get('content-length') || '0');
      if (declared && declared > this.maxBytes) return null;
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length > this.maxBytes) return null;
      if (bytes.length < 100) return null; // empty/expired upload → skip (avoids bad vision calls)
      return { bytes, mime };
    } catch (e: any) {
      this.logger.warn(`fetchImage failed (${url.slice(0, 60)}…): ${e?.message}`);
      return null;
    }
  }

  /**
   * Extract error info from an image. Walks the provider chain and returns the first answer;
   * null if vision is off or every provider fails (quota/timeout). On a per-provider failure
   * it logs and falls through to the next provider.
   *
   * `context` = the customer's accompanying message(s) for this turn. When present it is fed to
   * the model so the OCR is GUIDED by what the customer is reporting (targeted extraction)
   * rather than describing the screenshot blind.
   */
  async describe(bytes: Buffer, mime: string, context?: string): Promise<string | null> {
    if (!this.providers.length) return null;
    const b64 = bytes.toString('base64');
    const prompt = this.buildPrompt(context);
    for (const p of this.providers) {
      try {
        const text =
          p.kind === 'gemini'
            ? await this.describeGemini(p, b64, mime, prompt)
            : await this.describeOpenAI(p, b64, mime, prompt);
        if (text) return text;
      } catch (e: any) {
        this.logger.warn(`vision describe failed [${p.name}]: ${e?.message}`);
      }
    }
    return null;
  }

  /** Compose the vision prompt, injecting the customer's message as context when available. */
  private buildPrompt(context?: string): string {
    const ctx = (context || '').trim();
    if (!ctx) return VISION_PROMPT;
    return (
      `BỐI CẢNH — khách hàng đang nhắn kèm ảnh này: "${ctx}".\n` +
      `Hãy ưu tiên trích từ ảnh những thông tin liên quan trực tiếp đến vấn đề khách mô tả ở trên.\n` +
      `XÁC MINH LIÊN QUAN: nếu ảnh KHÔNG liên quan đến vấn đề khách mô tả ở trên (ảnh chụp việc khác, ` +
      `nội dung không dính tới lỗi/đơn/chuyến đang nói) → CHỈ trả về đúng một dòng: "KHÔNG LIÊN QUAN".\n\n` +
      VISION_PROMPT
    );
  }

  /** True when a vision result signals the image is unrelated to the issue context. */
  static isIrrelevant(desc: string | null | undefined): boolean {
    return !!desc && /không\s*liên\s*quan/i.test(desc);
  }

  private async describeGemini(
    p: VisionProvider,
    b64: string,
    mime: string,
    prompt: string,
  ): Promise<string | null> {
    const res: any = await Promise.race([
      p.gemini!.generateContent([
        { text: prompt },
        { inlineData: { mimeType: mime, data: b64 } },
      ]),
      new Promise((_, rej) => setTimeout(() => rej(new Error('vision timeout')), p.timeoutMs)),
    ]);
    return (res?.response?.text?.() || '').trim() || null;
  }

  private async describeOpenAI(
    p: VisionProvider,
    b64: string,
    mime: string,
    prompt: string,
  ): Promise<string | null> {
    const res = await p.openai!.chat.completions.create(
      {
        model: p.model,
        temperature: 0.2,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
            ] as any,
          },
        ],
      },
      { timeout: p.timeoutMs },
    );
    return (res.choices?.[0]?.message?.content || '').trim() || null;
  }
}
