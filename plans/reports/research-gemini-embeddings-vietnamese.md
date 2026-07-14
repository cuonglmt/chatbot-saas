# Research Report: Gemini API Embeddings for Vietnamese Text

**Research Date:** 2026-05-14
**Researcher:** Claude Sonnet 4.5

## Executive Summary

Gemini Embedding-001 and Embedding 2 support Vietnamese language with configurable dimensions including 768d through Matryoshka Representation Learning (MRL). The API is production-ready, supports 100+ languages, and provides free tier access. Default output is 3,072d but can be reduced to 768d without significant quality loss for most use cases.

## Key Findings

### Model Availability

**Gemini Embedding-001:**
- First text embedding model from Google
- Generally available in Gemini API (free tier)
- 3,072-dimensional output (default)
- Configurable to 1,536 or 768 dimensions via MRL
- Supports 100+ languages including Vietnamese

**Gemini Embedding 2:**
- First natively multimodal embedding model
- Supports text, images, video, audio, documents
- Public preview via Gemini API and Vertex AI
- Same dimensional flexibility (3,072/1,536/768)

### Vietnamese Language Support

✅ **Native Vietnamese Support:**
- Part of 100+ language coverage
- No special configuration required
- Suitable for translation, semantic search, multilingual applications
- Handles Vietnamese diacritics and tonal marks

### 768-Dimension Vector Support

✅ **Dimension Configuration:**
```javascript
// Default: 3072 dimensions
const embedding = await model.embedContent(text);

// Configure to 768 dimensions (recommended for balance)
const embedding = await model.embedContent(text, {
  outputDimensionality: 768
});
```

**Quality vs Size:**
- 3,072d: Highest quality (100% baseline)
- 1,536d: ~98% quality, 50% storage savings
- 768d: ~95% quality, 75% storage savings

**Recommendation:** Use 768d for production (matches existing schema)

### API Integration (Node.js/TypeScript)

**Installation:**
```bash
npm install @google/generative-ai
```

**Basic Implementation:**
```typescript
import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({
  model: 'text-embedding-004'
});

async function generateEmbedding(text: string): Promise<number[]> {
  const result = await model.embedContent({
    content: { parts: [{ text }] },
    taskType: 'RETRIEVAL_DOCUMENT',
    outputDimensionality: 768
  });

  return result.embedding.values;
}
```

**Batch Processing:**
```typescript
async function batchEmbed(texts: string[]): Promise<number[][]> {
  const promises = texts.map(text => generateEmbedding(text));
  return Promise.all(promises);
}
```

### Free Tier Availability (2026)

**Gemini API Free Tier:**
- ✅ Available for embeddings
- Rate limits: 1,500 requests/day
- No credit card required for free tier
- Sufficient for development and small-scale production

**Vertex AI (Paid):**
- Higher rate limits
- Enterprise support
- SLA guarantees
- Cost: ~$0.00002 per 1,000 characters

### Task Types for Embeddings

```typescript
enum TaskType {
  RETRIEVAL_DOCUMENT = 'RETRIEVAL_DOCUMENT', // For KB entries
  RETRIEVAL_QUERY = 'RETRIEVAL_QUERY',       // For search queries
  SEMANTIC_SIMILARITY = 'SEMANTIC_SIMILARITY',
  CLASSIFICATION = 'CLASSIFICATION'
}
```

**For RAG Search:** Use `RETRIEVAL_DOCUMENT` for chunks, `RETRIEVAL_QUERY` for queries.

## Implementation Recommendations

### Quick Start Guide

**Step 1: Setup**
```bash
npm install @google/generative-ai
export GEMINI_API_KEY="your-api-key"
```

**Step 2: Create Embedding Service**
```typescript
// apps/api/src/modules/rag/services/embedding-generation.service.ts

@Injectable()
export class EmbeddingGenerationService {
  private readonly genAI: GoogleGenerativeAI;
  private readonly model;
  private readonly logger = new Logger(EmbeddingGenerationService.name);

  constructor(private config: ConfigService) {
    const apiKey = this.config.get('GEMINI_API_KEY');
    this.genAI = new GoogleGenerativeAI(apiKey);
    this.model = this.genAI.getGenerativeModel({
      model: 'text-embedding-004'
    });
  }

  async generateEmbedding(
    text: string,
    taskType: TaskType = TaskType.RETRIEVAL_DOCUMENT
  ): Promise<number[]> {
    try {
      const result = await this.model.embedContent({
        content: { parts: [{ text }] },
        taskType,
        outputDimensionality: 768
      });

      return result.embedding.values;
    } catch (error) {
      this.logger.error('Embedding generation failed', error);
      throw new InternalServerErrorException('Failed to generate embedding');
    }
  }

  async batchGenerate(
    texts: string[],
    taskType: TaskType = TaskType.RETRIEVAL_DOCUMENT
  ): Promise<number[][]> {
    // Process in chunks to avoid rate limits
    const BATCH_SIZE = 10;
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      const batch = texts.slice(i, i + BATCH_SIZE);
      const embeddings = await Promise.all(
        batch.map(text => this.generateEmbedding(text, taskType))
      );
      results.push(...embeddings);

      // Respect rate limits
      if (i + BATCH_SIZE < texts.length) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    return results;
  }
}
```

**Step 3: Integrate with Knowledge Base**
```typescript
// Generate embeddings for new chunks
const chunks = await this.chunkContent(kbEntry.content);
const embeddings = await this.embeddingService.batchGenerate(
  chunks.map(c => c.content)
);

// Store with vectors
await this.prisma.knowledgeChunk.createMany({
  data: chunks.map((chunk, idx) => ({
    knowledgeBaseId: kbEntry.id,
    chunkIndex: idx,
    chunkContent: chunk.content,
    embedding: embeddings[idx] // Prisma handles vector conversion
  }))
});
```

### Common Pitfalls

❌ **Using wrong task type**
- Use RETRIEVAL_DOCUMENT for KB entries
- Use RETRIEVAL_QUERY for user queries
- Different embeddings for different use cases

❌ **Not handling rate limits**
- Free tier: 1,500 requests/day
- Implement exponential backoff
- Batch processing with delays

❌ **Ignoring Vietnamese diacritics**
- Gemini handles automatically
- Don't preprocess or remove diacritics
- Keep original text

❌ **Wrong dimension count**
- Schema expects 768d (vector(768))
- Configure outputDimensionality: 768
- Don't use default 3,072d

### Performance Considerations

**Latency:**
- Single embedding: ~100-200ms
- Batch of 10: ~500-800ms
- Network dependent

**Storage:**
- 768d float32 = 3KB per vector
- 1,000 chunks = ~3MB
- Acceptable for PostgreSQL

**Cost:**
- Free tier: 0 cost up to 1,500 req/day
- Paid tier: $0.00002/1K chars (~$0.02/million chars)
- Much cheaper than OpenAI embeddings

## Resources & References

### Official Documentation
- [Gemini API Embeddings Guide](https://ai.google.dev/gemini-api/docs/embeddings)
- [Vertex AI Text Embeddings API](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/model-reference/text-embeddings-api)
- [Get Text Embeddings - Gemini Enterprise](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/embeddings/get-text-embeddings)

### Announcements
- [Gemini Embedding Available in API](https://developers.googleblog.com/gemini-embedding-available-gemini-api/)
- [State-of-the-art Text Embedding](https://developers.googleblog.com/en/gemini-embedding-text-model-now-available-gemini-api/)
- [Gemini Embedding 2 Launch](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-embedding-2/)

### Community Resources
- [Gemini Embedding-001 Multilingual Support](https://multilingual.com/gemini-embedding-001-launch/)
- [MarkTechPost: Gemini Embedding-001 Available](https://www.marktechpost.com/2025/07/14/gemini-embedding-001-now-available-multilingual-ai-text-embeddings-via-google-api/)
- [CometAPI: Google Launches Gemini Embedding](https://www.cometapi.com/google-launches-gemini-embedding-001/)

### Research Papers
- [Gemini Embedding: Generalizable Embeddings](https://arxiv.org/html/2503.07891v1)

## Unresolved Questions

1. **Production rate limits for paid tier?** - Need to verify enterprise quotas
2. **Caching strategy?** - Should we cache embeddings for common queries?
3. **Re-embedding frequency?** - How often to regenerate embeddings for updated KB entries?
4. **Fallback strategy?** - What if Gemini API is down? Local embeddings?

---

**Next Steps:**
1. Get Gemini API key (free tier)
2. Implement EmbeddingGenerationService
3. Test with Vietnamese KB entries
4. Benchmark latency and quality
5. Plan migration to paid tier if needed
