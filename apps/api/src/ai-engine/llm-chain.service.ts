import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { PrismaService } from '../common/services/prisma.service';

export interface LlmProviderFailure {
  provider: string;
  model: string;
  error: string;
}

/**
 * Thrown when every provider in the chain (and the Gemini leg, if requested)
 * failed. Consumers own the terminal degradation: analyzer → keyword fallback,
 * chat → "quá tải" reply, router → escalate.
 */
export class AllLlmProvidersFailedError extends Error {
  constructor(public readonly failures: LlmProviderFailure[]) {
    super(
      failures.length
        ? `All LLM providers failed: ${failures.map((f) => `${f.provider}(${f.model}): ${f.error}`).join('; ')}`
        : 'No LLM provider configured',
    );
    this.name = 'AllLlmProvidersFailedError';
  }
}

export interface LlmChainCallOpts {
  /** aiRequestLog provider prefix, keeps rows distinguishable: '' | 'chat-' | 'router-'. */
  label?: string;
  orgId?: string;
  conversationId?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: any[];
  toolChoice?: 'auto' | 'none' | 'required';
  /** Fixed timeout for every provider (router keeps LLM_ROUTER_TIMEOUT_MS); default = per-provider. */
  timeoutMsOverride?: number;
  /** Use the router chain (LLM_ROUTER override first) instead of PRIMARY→FALLBACK. */
  useRouterChain?: boolean;
}

export interface LlmChainResult {
  /** Raw completion message (tool_calls live here). */
  message: any;
  /** message.content, falling back to reasoning_content (Kimi/Z.AI reasoning models). */
  text: string;
  provider: string;
  model: string;
}

interface LlmClientConfig {
  name: string;
  client: OpenAI;
  model: string;
  timeoutMs: number;
}

/**
 * The single LLM provider chain (LLM_PRIMARY → LLM_FALLBACK, optional LLM_ROUTER
 * override) with failover, per-provider timeouts and aiRequestLog logging. This
 * used to be duplicated across ConversationAnalyzerService and ChatService while
 * RouterAgentService had NO failover at all (one dead provider = every Tier-2
 * answer escalated); all three now share this service.
 */
@Injectable()
export class LlmChainService {
  private readonly logger = new Logger(LlmChainService.name);
  private readonly defaultChain: LlmClientConfig[] = [];
  private readonly routerChain: LlmClientConfig[] = [];
  private geminiModel: ReturnType<GoogleGenerativeAI['getGenerativeModel']> | null = null;

  // Provider registry defaults: per-provider timeout + UA quirk.
  private static readonly PROVIDER_DEFAULTS: Record<
    string,
    { timeout: number; needsUserAgent: boolean }
  > = {
    groq: { timeout: 30000, needsUserAgent: false },
    zai: { timeout: 90000, needsUserAgent: false },
    kimi: { timeout: 180000, needsUserAgent: true },
  };

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const byName = new Map<string, LlmClientConfig>();
    const resolve = (role: string): LlmClientConfig | null => {
      const providerName = this.config.get<string>(role, '');
      if (!providerName) return null;
      if (byName.has(providerName)) return byName.get(providerName)!;

      const prefix = `LLM_${providerName.toUpperCase()}`;
      const apiKey = this.config.get<string>(`${prefix}_API_KEY`, '');
      if (!apiKey) {
        this.logger.warn(`${role}=${providerName} but ${prefix}_API_KEY is empty, skipping`);
        return null;
      }
      const baseUrl = this.config.get<string>(`${prefix}_BASE_URL`, '');
      const model = this.config.get<string>(`${prefix}_MODEL`, '');
      const defaults = LlmChainService.PROVIDER_DEFAULTS[providerName] ?? {
        timeout: 60000,
        needsUserAgent: false,
      };
      const cfg: LlmClientConfig = {
        name: providerName,
        client: new OpenAI({
          apiKey,
          ...(baseUrl && { baseURL: baseUrl }),
          ...(defaults.needsUserAgent && { defaultHeaders: { 'User-Agent': 'chatbot-saas/1.0' } }),
        }),
        model,
        timeoutMs: defaults.timeout,
      };
      byName.set(providerName, cfg);
      return cfg;
    };

    const primary = resolve('LLM_PRIMARY');
    const fallback = resolve('LLM_FALLBACK');
    if (primary) this.defaultChain.push(primary);
    if (fallback) this.defaultChain.push(fallback);

    // Router chain: LLM_ROUTER (if set) takes the lead, then the default chain,
    // deduped — the router previously had only its single lead provider.
    const routerLead = resolve('LLM_ROUTER') ?? primary;
    for (const cfg of [routerLead, primary, fallback]) {
      if (cfg && !this.routerChain.some((c) => c.name === cfg.name)) this.routerChain.push(cfg);
    }

    // Gemini (analyzer-only last resort; string prompts, no tool calling).
    const geminiKey = this.config.get<string>('GEMINI_API_KEY', '');
    if (geminiKey && geminiKey !== 'your-gemini-api-key-here') {
      const genAI = new GoogleGenerativeAI(geminiKey);
      this.geminiModel = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
    }

    this.logger.log(
      `LLM chain: ${this.describe(this.defaultChain)} | router: ${this.describe(this.routerChain)} | gemini: ${this.geminiModel ? 'yes' : 'no'}`,
    );
  }

  private describe(chain: LlmClientConfig[]): string {
    return chain.map((c) => `${c.name}(${c.model})`).join(' → ') || 'none';
  }

  providerCount(useRouterChain = false): number {
    return (useRouterChain ? this.routerChain : this.defaultChain).length;
  }

  hasGemini(): boolean {
    return this.geminiModel !== null;
  }

  /** Public so consumers can log their own terminal fallback (e.g. 'keyword'). */
  async logRequest(
    provider: string,
    model: string,
    latencyMs: number,
    success: boolean,
    errorCode?: string,
    orgId?: string,
    conversationId?: string,
  ) {
    try {
      await this.prisma.aiRequestLog.create({
        data: {
          organizationId: orgId ?? '00000000-0000-0000-0000-000000000000',
          conversationId: conversationId ?? null,
          provider,
          model,
          latencyMs,
          success,
          errorCode: errorCode ?? null,
        },
      });
    } catch (e) {
      this.logger.debug(`Failed to log AI request: ${(e as Error).message}`);
    }
  }

  /**
   * Run the chain over an OpenAI-style messages array; first success wins,
   * any error (429/400/5xx/timeout) fails over to the next provider. Throws
   * AllLlmProvidersFailedError when the whole chain is dead.
   */
  async completeMessages(messages: any[], opts: LlmChainCallOpts = {}): Promise<LlmChainResult> {
    const chain = opts.useRouterChain ? this.routerChain : this.defaultChain;
    const label = opts.label ?? '';
    const failures: LlmProviderFailure[] = [];

    for (const llm of chain) {
      const start = Date.now();
      try {
        const completion: any = await Promise.race([
          llm.client.chat.completions.create({
            model: llm.model,
            messages,
            // Explicit stream:false — the standard OpenAI API treats an absent
            // `stream` as false, but some OpenAI-compatible proxies (e.g. 9router)
            // default to streaming when it's omitted, which breaks this
            // non-streaming call. Harmless for every real provider.
            stream: false,
            ...(opts.temperature !== undefined && { temperature: opts.temperature }),
            ...(opts.maxTokens !== undefined && { max_tokens: opts.maxTokens }),
            ...(opts.tools && { tools: opts.tools }),
            ...(opts.toolChoice && { tool_choice: opts.toolChoice }),
          } as any),
          this.timeout(opts.timeoutMsOverride ?? llm.timeoutMs),
        ]);
        this.logRequest(
          `${label}${llm.name}`,
          llm.model,
          Date.now() - start,
          true,
          undefined,
          opts.orgId,
          opts.conversationId,
        );
        const msg = (completion.choices?.[0]?.message ?? {}) as Record<string, unknown>;
        return {
          message: msg,
          // Some reasoning models (Kimi/Z.AI) put content in reasoning_content, not content
          text: (msg.content as string) || (msg.reasoning_content as string) || '',
          provider: llm.name,
          model: llm.model,
        };
      } catch (error: any) {
        this.logRequest(
          `${label}${llm.name}`,
          llm.model,
          Date.now() - start,
          false,
          error.message?.substring(0, 100),
          opts.orgId,
          opts.conversationId,
        );
        this.logger.warn(`${label}${llm.name}(${llm.model}) failed: ${error.message} - trying next`);
        failures.push({ provider: llm.name, model: llm.model, error: error.message ?? String(error) });
      }
    }

    throw new AllLlmProvidersFailedError(failures);
  }

  /**
   * Single-prompt convenience wrapper. With `geminiFallback` (analyzer path)
   * a dead chain falls through to Gemini before giving up.
   */
  async completeText(
    prompt: string,
    opts: LlmChainCallOpts & { geminiFallback?: boolean } = {},
  ): Promise<string> {
    let failures: LlmProviderFailure[] = [];
    try {
      const res = await this.completeMessages([{ role: 'user', content: prompt }], opts);
      return res.text;
    } catch (e) {
      if (!(e instanceof AllLlmProvidersFailedError)) throw e;
      failures = e.failures;
      if (!opts.geminiFallback || !this.geminiModel) throw e;
    }

    const start = Date.now();
    try {
      const result: any = await Promise.race([
        this.geminiModel!.generateContent(prompt),
        this.timeout(30000),
      ]);
      this.logRequest('gemini', 'gemini-2.0-flash', Date.now() - start, true, undefined, opts.orgId);
      return result.response.text();
    } catch (error: any) {
      this.logRequest(
        'gemini',
        'gemini-2.0-flash',
        Date.now() - start,
        false,
        error.message?.substring(0, 100),
        opts.orgId,
      );
      this.logger.warn(`Gemini failed: ${error.message}`);
      failures.push({ provider: 'gemini', model: 'gemini-2.0-flash', error: error.message ?? String(error) });
      throw new AllLlmProvidersFailedError(failures);
    }
  }

  private timeout(ms: number): Promise<never> {
    return new Promise((_, reject) => {
      const t = setTimeout(() => reject(new Error(`LLM timeout after ${ms}ms`)), ms);
      // Don't let the losing race timer keep the process/event-loop alive.
      (t as any).unref?.();
    });
  }
}
