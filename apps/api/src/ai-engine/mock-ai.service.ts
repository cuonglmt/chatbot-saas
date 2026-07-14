import { Injectable, Logger } from '@nestjs/common';
import { AiResponse, AiGenerateRequest } from './interfaces/ai-response.interface';

/**
 * Mock AI Service for MVP testing
 * Generates dummy responses with random confidence scores
 * Replace with real RAG/LLM in production
 */
@Injectable()
export class MockAiService {
  private readonly logger = new Logger(MockAiService.name);

  private readonly mockResponses = [
    'Cảm ơn bạn đã liên hệ! Tôi sẽ giúp bạn ngay.',
    'Xin chào! Tôi có thể hỗ trợ bạn điều gì?',
    'Đã nhận được yêu cầu của bạn. Cho tôi kiểm tra thông tin.',
    'Cảm ơn câu hỏi. Tôi đang tìm kiếm thông tin cho bạn.',
    'Rất vui được hỗ trợ bạn! Bạn cần giúp đỡ gì?',
  ];

  async generateResponse(request: AiGenerateRequest): Promise<AiResponse> {
    const startTime = Date.now();

    this.logger.debug(`Generating mock response for org: ${request.organizationId}`);
    this.logger.debug(`User message: ${request.userMessage}`);
    this.logger.debug(`Context messages: ${request.conversationHistory.length}`);

    // Simulate AI processing delay
    await this.delay(500 + Math.random() * 1000); // 500-1500ms

    // Random confidence between 60-90%
    const confidence = 0.6 + Math.random() * 0.3;

    // Pick random response
    const responseContent =
      this.mockResponses[Math.floor(Math.random() * this.mockResponses.length)];

    const latencyMs = Date.now() - startTime;

    const response: AiResponse = {
      content: responseContent,
      confidence,
      kbSources: [], // No KB sources in mock mode
      reasoning: `Mock AI response (confidence: ${(confidence * 100).toFixed(1)}%)`,
      metadata: {
        model: 'mock-ai-v1',
        tokensUsed: Math.floor(responseContent.length / 4), // Rough estimate
        latencyMs,
      },
    };

    this.logger.log(
      `Generated mock response: confidence=${confidence.toFixed(2)}, latency=${latencyMs}ms`,
    );

    return response;
  }

  /**
   * Utility: Delay function
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Check if AI mock mode is enabled
   */
  isMockMode(): boolean {
    return process.env.AI_MOCK_MODE === 'true';
  }
}
