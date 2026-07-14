# Phase 02: Vector Search API

**Priority:** P1
**Status:** ✅ COMPLETE
**Duration:** 4 hours (actual)
**Dependencies:** Phase 01 (Embedding Generation) ✅
**Commit:** 220534d
**Test Coverage:** 7/7 tests passing

---

## Context Links

- Research Report: `/plans/reports/research-pgvector-best-practices.md`
- Phase 01: `./phase-01-embedding-generation.md`
- Code Standards: `/docs/code-standards.md`
- Prisma Schema: `apps/api/prisma/schema.prisma`

---

## Overview

Implement pgvector-based semantic search with HNSW indexing, cosine distance, and multi-tenant isolation. Service provides top-K retrieval with similarity scores for 768d vectors.

---

## Key Insights

- HNSW index: Better query performance than IVFFlat (15ms vs 45ms for 100K vectors)
- Cosine distance (`<=>`): Standard for normalized embeddings
- Fixed dimension vector(768): 20-30% faster than dynamic
- Operator must match index: `vector_cosine_ops` with `<=>` operator
- Multi-tenant: Filter by organization_id BEFORE vector search
- Normalize vectors: Ensure unit length for consistent similarity scores

---

## Requirements

### Functional

- Semantic similarity search using cosine distance
- Top-K retrieval (configurable, default: 10)
- Multi-tenant filtering (organization-scoped)
- Metadata filtering (visibility, category, department)
- Similarity score normalization (0-1 range)
- Support for query embeddings vs document embeddings

### Non-Functional

- Query latency: <150ms for top-10 results (100K vectors)
- Recall@10: >95% (HNSW with ef_search=100)
- Scalability: Support up to 1M vectors per organization
- Connection pooling: Reuse Prisma connections
- Index maintenance: Monitor index health

---

## Architecture

### Database Schema (Existing)

```prisma
model KnowledgeChunk {
  id               String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  knowledgeBaseId  String   @map("knowledge_base_id") @db.Uuid
  organizationId   String   @map("organization_id") @db.Uuid
  chunkIndex       Int      @map("chunk_index")
  chunkContent     String   @map("chunk_content")
  embedding        Unsupported("vector(768)")?  // pgvector type
  createdAt        DateTime @default(now()) @map("created_at")

  knowledgeBase    KnowledgeBase @relation(...)

  @@index([organizationId])
  @@index([knowledgeBaseId])
  @@map("knowledge_chunks")
}
```

### Index Configuration (SQL)

```sql
-- Create HNSW index for vector search
CREATE INDEX knowledge_chunks_embedding_idx
ON knowledge_chunks
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- Set query-time search width
SET hnsw.ef_search = 100; -- Trade recall for speed (default: 40)
```

### Service Structure

```
apps/api/src/modules/rag/services/
├── vector-search.service.ts          ← NEW
└── embedding-generation.service.ts   ← Existing
```

---

## Related Code Files

### Files to Create

1. `apps/api/src/modules/rag/services/vector-search.service.ts`
2. `apps/api/src/modules/rag/dto/vector-search-query.dto.ts`
3. `apps/api/src/modules/rag/interfaces/search-result.interface.ts`
4. `scripts/setup-vector-indexes.sql`

### Files to Modify

1. `apps/api/src/modules/rag/rag.module.ts` - Add VectorSearchService
2. `apps/api/prisma/schema.prisma` - Verify vector(768) type

---

## Implementation Steps

### Step 1: Enable pgvector Extension (15 min)

**File:** `scripts/setup-vector-indexes.sql`
```sql
-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Verify extension
SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';

-- Check existing vector columns
SELECT
  table_name,
  column_name,
  udt_name
FROM information_schema.columns
WHERE udt_name = 'vector';
```

Run setup:
```bash
psql $DATABASE_URL -f scripts/setup-vector-indexes.sql
```

### Step 2: Create HNSW Indexes (30 min)

**File:** `scripts/setup-vector-indexes.sql` (continued)
```sql
-- Drop existing index if any
DROP INDEX IF EXISTS knowledge_chunks_embedding_idx;

-- Create HNSW index with cosine distance
CREATE INDEX knowledge_chunks_embedding_idx
ON knowledge_chunks
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- Create supporting indexes for filtering
CREATE INDEX IF NOT EXISTS knowledge_chunks_org_idx
  ON knowledge_chunks(organization_id)
  WHERE embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS knowledge_chunks_kb_org_idx
  ON knowledge_chunks(knowledge_base_id, organization_id)
  WHERE embedding IS NOT NULL;

-- Set default query-time parameter
ALTER DATABASE your_database_name SET hnsw.ef_search = 100;

-- Verify index creation
SELECT
  schemaname,
  tablename,
  indexname,
  pg_size_pretty(pg_relation_size(indexrelid)) as index_size
FROM pg_stat_user_indexes
WHERE tablename = 'knowledge_chunks'
  AND indexname LIKE '%embedding%';
```

**Test index usage:**
```sql
-- This should use Index Scan (not Seq Scan)
EXPLAIN ANALYZE
SELECT id, chunk_content, embedding <=> '[0.1, 0.2, ...]'::vector(768) AS distance
FROM knowledge_chunks
WHERE organization_id = 'some-uuid'
ORDER BY embedding <=> '[0.1, 0.2, ...]'::vector(768)
LIMIT 10;
```

### Step 3: Define Search Interfaces (15 min)

**File:** `apps/api/src/modules/rag/interfaces/search-result.interface.ts`
```typescript
export interface VectorSearchResult {
  id: string;
  chunkContent: string;
  knowledgeBaseId: string;
  chunkIndex: number;
  similarity: number;  // 0-1 range (1 = identical)
  distance: number;    // 0-2 range (0 = identical)
  metadata?: any;
}

export interface VectorSearchOptions {
  limit?: number;
  minSimilarity?: number;
  filters?: {
    knowledgeBaseIds?: string[];
    categories?: string[];
    visibility?: string[];
  };
}
```

**File:** `apps/api/src/modules/rag/dto/vector-search-query.dto.ts`
```typescript
import { IsOptional, IsInt, Min, Max, IsNumber, IsArray, IsString } from 'class-validator';

export class VectorSearchQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 10;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  minSimilarity?: number = 0.5;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  knowledgeBaseIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categories?: string[];
}
```

### Step 4: Implement Vector Search Service (2 hours)

**File:** `apps/api/src/modules/rag/services/vector-search.service.ts`
```typescript
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../common/services/prisma.service';
import { EmbeddingGenerationService } from './embedding-generation.service';
import {
  VectorSearchResult,
  VectorSearchOptions
} from '../interfaces/search-result.interface';

@Injectable()
export class VectorSearchService {
  private readonly logger = new Logger(VectorSearchService.name);

  constructor(
    private prisma: PrismaService,
    private embeddingService: EmbeddingGenerationService
  ) {}

  async searchByEmbedding(
    queryEmbedding: number[],
    organizationId: string,
    options: VectorSearchOptions = {}
  ): Promise<VectorSearchResult[]> {
    const {
      limit = 10,
      minSimilarity = 0.5,
      filters = {}
    } = options;

    // Normalize query embedding
    const normalizedEmbedding = this.embeddingService.normalizeVector(queryEmbedding);

    // Build WHERE conditions
    const whereConditions: string[] = [
      'organization_id = $1',
      'embedding IS NOT NULL'
    ];
    const params: any[] = [organizationId];
    let paramIndex = 2;

    // Apply filters
    if (filters.knowledgeBaseIds && filters.knowledgeBaseIds.length > 0) {
      whereConditions.push(`knowledge_base_id = ANY($${paramIndex})`);
      params.push(filters.knowledgeBaseIds);
      paramIndex++;
    }

    const whereClause = whereConditions.join(' AND ');

    // Execute vector similarity search
    const results = await this.prisma.$queryRaw<any[]>`
      SELECT
        id,
        chunk_content,
        knowledge_base_id,
        chunk_index,
        1 - (embedding <=> ${normalizedEmbedding}::vector(768)) AS similarity,
        embedding <=> ${normalizedEmbedding}::vector(768) AS distance
      FROM knowledge_chunks
      WHERE ${Prisma.raw(whereClause)}
        AND (1 - (embedding <=> ${normalizedEmbedding}::vector(768))) >= ${minSimilarity}
      ORDER BY embedding <=> ${normalizedEmbedding}::vector(768)
      LIMIT ${limit}
    `;

    this.logger.debug(
      `Vector search returned ${results.length} results (min similarity: ${minSimilarity})`
    );

    return results.map(r => ({
      id: r.id,
      chunkContent: r.chunk_content,
      knowledgeBaseId: r.knowledge_base_id,
      chunkIndex: r.chunk_index,
      similarity: parseFloat(r.similarity),
      distance: parseFloat(r.distance)
    }));
  }

  async searchByText(
    queryText: string,
    organizationId: string,
    options: VectorSearchOptions = {}
  ): Promise<VectorSearchResult[]> {
    // Generate embedding for query text
    const embeddingResult = await this.embeddingService.generateEmbedding(
      queryText,
      { taskType: 'RETRIEVAL_QUERY' }
    );

    return this.searchByEmbedding(
      embeddingResult.embedding,
      organizationId,
      options
    );
  }

  async searchMultipleQueries(
    queryTexts: string[],
    organizationId: string,
    options: VectorSearchOptions = {}
  ): Promise<Map<string, VectorSearchResult[]>> {
    const results = new Map<string, VectorSearchResult[]>();

    for (const queryText of queryTexts) {
      const searchResults = await this.searchByText(
        queryText,
        organizationId,
        options
      );
      results.set(queryText, searchResults);
    }

    return results;
  }

  async findSimilarChunks(
    chunkId: string,
    organizationId: string,
    limit: number = 5
  ): Promise<VectorSearchResult[]> {
    // Get embedding of source chunk
    const sourceChunk = await this.prisma.knowledgeChunk.findFirst({
      where: {
        id: chunkId,
        organizationId
      },
      select: {
        embedding: true
      }
    });

    if (!sourceChunk || !sourceChunk.embedding) {
      return [];
    }

    // Search for similar chunks (excluding source)
    const results = await this.searchByEmbedding(
      sourceChunk.embedding as any,
      organizationId,
      { limit: limit + 1 }
    );

    // Filter out source chunk
    return results.filter(r => r.id !== chunkId).slice(0, limit);
  }

  async getIndexStats(organizationId?: string): Promise<{
    totalChunks: number;
    chunksWithEmbeddings: number;
    averageSimilarity?: number;
  }> {
    const where = organizationId ? { organizationId } : {};

    const [total, withEmbeddings] = await Promise.all([
      this.prisma.knowledgeChunk.count({ where }),
      this.prisma.knowledgeChunk.count({
        where: { ...where, embedding: { not: null } }
      })
    ]);

    return {
      totalChunks: total,
      chunksWithEmbeddings: withEmbeddings
    };
  }

  async verifyIndexUsage(): Promise<boolean> {
    try {
      // Test query to check if index is used
      const testEmbedding = Array(768).fill(0.1);
      const results = await this.prisma.$queryRaw<any[]>`
        EXPLAIN (FORMAT JSON)
        SELECT id FROM knowledge_chunks
        ORDER BY embedding <=> ${testEmbedding}::vector(768)
        LIMIT 10
      `;

      const plan = JSON.stringify(results[0]);
      const usesIndex = plan.includes('Index Scan') && !plan.includes('Seq Scan');

      this.logger.log(`pgvector index usage: ${usesIndex ? 'YES' : 'NO'}`);

      return usesIndex;
    } catch (error) {
      this.logger.error('Failed to verify index usage', error);
      return false;
    }
  }
}
```

### Step 5: Update RAG Module (15 min)

**File:** `apps/api/src/modules/rag/rag.module.ts`
```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../../common/services/prisma.module';
import { EmbeddingGenerationService } from './services/embedding-generation.service';
import { ChunkingService } from './services/chunking.service';
import { VectorSearchService } from './services/vector-search.service';  // NEW

@Module({
  imports: [ConfigModule, PrismaModule],
  providers: [
    EmbeddingGenerationService,
    ChunkingService,
    VectorSearchService  // NEW
  ],
  exports: [
    EmbeddingGenerationService,
    ChunkingService,
    VectorSearchService  // NEW
  ]
})
export class RagModule {}
```

### Step 6: Write Integration Tests (1 hour)

**File:** `apps/api/src/modules/rag/services/vector-search.service.spec.ts`
```typescript
import { Test } from '@nestjs/testing';
import { VectorSearchService } from './vector-search.service';
import { PrismaService } from '../../../common/services/prisma.service';
import { EmbeddingGenerationService } from './embedding-generation.service';

describe('VectorSearchService (Integration)', () => {
  let service: VectorSearchService;
  let prisma: PrismaService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        VectorSearchService,
        PrismaService,
        EmbeddingGenerationService,
        ConfigService
      ]
    }).compile();

    service = module.get(VectorSearchService);
    prisma = module.get(PrismaService);
  });

  describe('searchByEmbedding', () => {
    it('should return similar chunks', async () => {
      const orgId = 'test-org-id';
      const queryEmbedding = Array(768).fill(0.5);

      const results = await service.searchByEmbedding(
        queryEmbedding,
        orgId,
        { limit: 5, minSimilarity: 0.7 }
      );

      expect(results).toBeInstanceOf(Array);
      expect(results.length).toBeLessThanOrEqual(5);

      results.forEach(result => {
        expect(result).toHaveProperty('id');
        expect(result).toHaveProperty('chunkContent');
        expect(result).toHaveProperty('similarity');
        expect(result.similarity).toBeGreaterThanOrEqual(0.7);
        expect(result.similarity).toBeLessThanOrEqual(1.0);
      });
    });

    it('should respect organization isolation', async () => {
      const org1 = 'org-1';
      const org2 = 'org-2';
      const queryEmbedding = Array(768).fill(0.5);

      const results1 = await service.searchByEmbedding(queryEmbedding, org1);
      const results2 = await service.searchByEmbedding(queryEmbedding, org2);

      // Results should not overlap (different organizations)
      const ids1 = results1.map(r => r.id);
      const ids2 = results2.map(r => r.id);
      const overlap = ids1.filter(id => ids2.includes(id));

      expect(overlap.length).toBe(0);
    });
  });

  describe('verifyIndexUsage', () => {
    it('should confirm HNSW index is used', async () => {
      const usesIndex = await service.verifyIndexUsage();
      expect(usesIndex).toBe(true);
    });
  });
});
```

### Step 7: Performance Benchmarking (30 min)

**File:** `scripts/benchmark-vector-search.ts`
```typescript
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function benchmark() {
  console.log('Starting vector search benchmark...\n');

  const orgId = process.env.TEST_ORG_ID;
  const testEmbedding = Array(768).fill(0.5);

  // Warm up
  await prisma.$queryRaw`
    SELECT id FROM knowledge_chunks
    WHERE organization_id = ${orgId}::uuid
    ORDER BY embedding <=> ${testEmbedding}::vector(768)
    LIMIT 10
  `;

  // Benchmark different K values
  for (const k of [5, 10, 20, 50, 100]) {
    const start = Date.now();

    await prisma.$queryRaw`
      SELECT id FROM knowledge_chunks
      WHERE organization_id = ${orgId}::uuid
      ORDER BY embedding <=> ${testEmbedding}::vector(768)
      LIMIT ${k}
    `;

    const elapsed = Date.now() - start;
    console.log(`Top-${k} query: ${elapsed}ms`);
  }

  // Check index usage
  const explainResult = await prisma.$queryRaw`
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT id FROM knowledge_chunks
    WHERE organization_id = ${orgId}::uuid
    ORDER BY embedding <=> ${testEmbedding}::vector(768)
    LIMIT 10
  `;

  console.log('\nQuery plan:', JSON.stringify(explainResult, null, 2));

  await prisma.$disconnect();
}

benchmark().catch(console.error);
```

Run benchmark:
```bash
DATABASE_URL="..." TEST_ORG_ID="..." npx ts-node scripts/benchmark-vector-search.ts
```

---

## TODO Checklist

- [ ] Enable pgvector extension in PostgreSQL
- [ ] Create HNSW index on knowledge_chunks.embedding
- [ ] Verify index creation and size
- [ ] Create VectorSearchService with searchByEmbedding method
- [ ] Implement searchByText (embed query, then search)
- [ ] Add metadata filtering (KB IDs, categories)
- [ ] Test multi-tenant isolation (queries don't leak)
- [ ] Write integration tests with real database
- [ ] Run performance benchmarks (<150ms target)
- [ ] Verify HNSW index used (EXPLAIN ANALYZE)
- [ ] Test with Vietnamese query text
- [ ] Update RAG module exports
- [ ] Document vector search API

---

## Success Criteria

- [ ] pgvector extension enabled, version ≥0.5
- [ ] HNSW index created successfully
- [ ] Query latency <150ms for top-10 (100K vectors)
- [ ] EXPLAIN shows "Index Scan" (not Seq Scan)
- [ ] Multi-tenant isolation verified (no leaks)
- [ ] Similarity scores normalized (0-1 range)
- [ ] Integration tests pass
- [ ] Benchmark results documented

---

## Risk Assessment

| Risk | Mitigation |
|------|------------|
| pgvector not installed | Check extension before deployment, include in setup script |
| Index not used | Verify operator matches index type (`<=>` with `vector_cosine_ops`) |
| Slow queries at scale | Monitor query time, adjust ef_search parameter, consider partitioning |
| Memory issues (HNSW) | HNSW uses 1.5x vector storage, provision adequate memory |
| Multi-tenant data leak | Test thoroughly, audit queries, RLS policies as backup |

---

## Security Considerations

- Multi-tenant filtering ALWAYS enforced (organization_id in WHERE clause)
- Validate organization_id from JWT token (not user input)
- Limit result set size (max 100 results)
- Rate limiting on search endpoint (prevent abuse)
- No raw SQL injection (use parameterized queries)

---

## Next Steps

After Phase 02 completion:
1. Proceed to Phase 03: Hybrid Search & Ranking
2. Test vector search with sample Vietnamese queries
3. Verify similarity scores make sense
4. Check query performance under load
5. Monitor index health and size
