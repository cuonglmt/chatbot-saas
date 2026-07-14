# Phase 02: Full-Text Search Implementation

**Duration:** 5 hours
**Priority:** P1
**Status:** Pending
**Dependencies:** Phase 01 (Pattern Alignment) complete

## Context

Implement PostgreSQL full-text search (FTS) for Knowledge Base documents using built-in capabilities. Enable users to search knowledge base by keywords with ranking and relevance scoring.

## Key Insights

**PostgreSQL FTS Features:**
- `to_tsvector()`: Convert text to searchable tokens
- `to_tsquery()`: Parse search queries
- `ts_rank()`: Relevance scoring
- GIN indexes: Fast full-text search
- Language support: Vietnamese + English

**Performance Targets:**
- Search query latency: <100ms
- Index size: ~10% of content size
- Support 10,000+ documents without degradation

## Requirements

### Functional Requirements
- Search across title + content fields
- Support multi-word queries
- Rank results by relevance
- Filter by status, category, tags
- Combine FTS with existing filters
- Return highlighted snippets (optional)

### Non-Functional Requirements
- Query performance <100ms (p95)
- Support Vietnamese text search
- GIN index for fast lookups
- Backward compatible with existing search

## Architecture

### Database Changes

**Migration:** Add tsvector column + GIN index

```sql
-- Add search vector column
ALTER TABLE knowledge_base
ADD COLUMN search_vector tsvector;

-- Create GIN index for fast search
CREATE INDEX idx_knowledge_base_search ON knowledge_base USING GIN(search_vector);

-- Create trigger to auto-update search_vector
CREATE OR REPLACE FUNCTION knowledge_base_search_vector_update()
RETURNS TRIGGER AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('simple', COALESCE(NEW.title, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(NEW.content, '')), 'B');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER knowledge_base_search_vector_trigger
BEFORE INSERT OR UPDATE ON knowledge_base
FOR EACH ROW EXECUTE FUNCTION knowledge_base_search_vector_update();
```

### Service Changes

**Add search methods to KnowledgeBaseService:**
- `searchFullText()`: FTS search with ranking
- `searchWithFilters()`: Combine FTS + filters
- `getSearchSuggestions()`: Autocomplete (future)

## Implementation Steps

### Step 1: Create Migration (30 min)

**File:** `prisma/migrations/XXXXXX_add_knowledge_base_fts/migration.sql`

```sql
-- Add search_vector column
ALTER TABLE knowledge_base
ADD COLUMN IF NOT EXISTS search_vector tsvector;

-- Create GIN index
CREATE INDEX IF NOT EXISTS idx_knowledge_base_search_vector
ON knowledge_base USING GIN(search_vector);

-- Function to update search vector
CREATE OR REPLACE FUNCTION knowledge_base_search_vector_update()
RETURNS TRIGGER AS $$
BEGIN
  -- Weight title higher (A) than content (B)
  NEW.search_vector :=
    setweight(to_tsvector('simple', COALESCE(NEW.title, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(NEW.content, '')), 'B');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger on INSERT/UPDATE
DROP TRIGGER IF EXISTS knowledge_base_search_vector_trigger ON knowledge_base;
CREATE TRIGGER knowledge_base_search_vector_trigger
BEFORE INSERT OR UPDATE ON knowledge_base
FOR EACH ROW EXECUTE FUNCTION knowledge_base_search_vector_update();

-- Populate existing rows
UPDATE knowledge_base
SET search_vector =
  setweight(to_tsvector('simple', COALESCE(title, '')), 'A') ||
  setweight(to_tsvector('simple', COALESCE(content, '')), 'B')
WHERE search_vector IS NULL;
```

**Apply migration:**
```bash
cd /Users/thuclesy/chatbot-saas/apps/api
npx prisma migrate dev --name add_knowledge_base_fts
```

### Step 2: Update Prisma Schema (10 min)

**File:** `prisma/schema.prisma`

Add `search_vector` field to `KnowledgeBase` model:

```prisma
model KnowledgeBase {
  // ... existing fields ...

  // Full-text search
  searchVector Unsupported("tsvector")? @map("search_vector")

  // ... rest of model ...

  @@index([searchVector], type: Gin, map: "idx_knowledge_base_search_vector")
}
```

**Regenerate Prisma Client:**
```bash
npx prisma generate
```

### Step 3: Add Search DTO (15 min)

**File:** `dto/search-knowledge-base.dto.ts`

```typescript
import { IsString, IsOptional, IsInt, Min, Max, IsEnum, IsArray } from 'class-validator';
import { Type } from 'class-transformer';
import { ProcessingStatus } from './list-knowledge-base.dto';

export class SearchKnowledgeBaseDto {
  @IsString()
  query: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  pageSize?: number = 20;

  @IsOptional()
  @IsEnum(ProcessingStatus)
  status?: ProcessingStatus;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  departmentId?: string;
}
```

Update `dto/index.ts`:
```typescript
export * from './search-knowledge-base.dto';
```

### Step 4: Implement Search Service Methods (120 min)

**File:** `knowledge-base.service.ts`

Add search methods:

```typescript
import { Prisma } from '@prisma/client';

@Injectable()
export class KnowledgeBaseService {
  // ... existing methods ...

  /**
   * Full-text search with ranking
   */
  async searchFullText(
    organizationId: string,
    dto: SearchKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    const { query, page = 1, pageSize = 20, ...filters } = dto;
    const skip = (page - 1) * pageSize;

    // Sanitize search query (prevent SQL injection)
    const sanitizedQuery = query
      .trim()
      .replace(/[^\w\sáàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ]/gi, '')
      .split(/\s+/)
      .filter((word) => word.length > 0)
      .join(' & ');

    if (!sanitizedQuery) {
      // Empty query, return list instead
      return this.list(organizationId, { page, pageSize, ...filters });
    }

    const where: Prisma.KnowledgeBaseWhereInput = {
      organizationId,
      isActive: true,
    };

    // Apply filters
    if (filters.status) {
      where.processingStatus = filters.status;
    }

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.tags && filters.tags.length > 0) {
      where.tags = { hasSome: filters.tags };
    }

    if (filters.departmentId) {
      where.departmentId = filters.departmentId;
    }

    // Build search SQL with ranking
    const searchSql = Prisma.sql`
      SELECT
        kb.*,
        ts_rank(kb.search_vector, to_tsquery('simple', ${sanitizedQuery})) as rank
      FROM knowledge_base kb
      WHERE
        kb.organization_id = ${organizationId}::uuid
        AND kb.is_active = true
        AND kb.search_vector @@ to_tsquery('simple', ${sanitizedQuery})
        ${filters.status ? Prisma.sql`AND kb.processing_status = ${filters.status}` : Prisma.empty}
        ${filters.category ? Prisma.sql`AND kb.category = ${filters.category}` : Prisma.empty}
        ${filters.departmentId ? Prisma.sql`AND kb.department_id = ${filters.departmentId}::uuid` : Prisma.empty}
      ORDER BY rank DESC, kb.created_at DESC
      LIMIT ${pageSize}
      OFFSET ${skip}
    `;

    const countSql = Prisma.sql`
      SELECT COUNT(*) as count
      FROM knowledge_base kb
      WHERE
        kb.organization_id = ${organizationId}::uuid
        AND kb.is_active = true
        AND kb.search_vector @@ to_tsquery('simple', ${sanitizedQuery})
        ${filters.status ? Prisma.sql`AND kb.processing_status = ${filters.status}` : Prisma.empty}
        ${filters.category ? Prisma.sql`AND kb.category = ${filters.category}` : Prisma.empty}
        ${filters.departmentId ? Prisma.sql`AND kb.department_id = ${filters.departmentId}::uuid` : Prisma.empty}
    `;

    const [results, countResult] = await Promise.all([
      this.prisma.$queryRaw<any[]>(searchSql),
      this.prisma.$queryRaw<[{ count: bigint }]>(countSql),
    ]);

    const total = Number(countResult[0]?.count || 0);

    // Fetch related data for each result
    const enrichedResults = await Promise.all(
      results.map(async (result) => {
        const kb = await this.prisma.knowledgeBase.findUnique({
          where: { id: result.id },
          include: {
            organization: {
              select: { id: true, name: true, slug: true },
            },
            department: {
              select: { id: true, name: true, slug: true },
            },
            _count: {
              select: { chunks: true },
            },
          },
        });

        return {
          ...kb,
          searchRank: result.rank, // Include relevance score
        };
      }),
    );

    this.logger.debug(
      `FTS search: "${query}" → ${total} results (org: ${organizationId})`,
    );

    return {
      data: enrichedResults,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  /**
   * Get search statistics (for debugging)
   */
  async getSearchStats(organizationId: string) {
    const stats = await this.prisma.$queryRaw<any[]>`
      SELECT
        COUNT(*) as total_docs,
        COUNT(CASE WHEN search_vector IS NOT NULL THEN 1 END) as indexed_docs,
        pg_size_pretty(pg_total_relation_size('knowledge_base')) as table_size,
        pg_size_pretty(pg_relation_size('idx_knowledge_base_search_vector')) as index_size
      FROM knowledge_base
      WHERE organization_id = ${organizationId}::uuid
    `;

    return stats[0];
  }
}
```

### Step 5: Add Search Endpoint (30 min)

**File:** `knowledge-base.controller.ts`

Add search endpoint:

```typescript
import { SearchKnowledgeBaseDto } from './dto';

@Controller('knowledge-base')
@UseGuards(JwtAuthGuard, RolesGuard)
export class KnowledgeBaseController {
  // ... existing methods ...

  @Get('search')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'Full-text search knowledge base' })
  @ApiResponse({ status: 200, description: 'Search results with ranking' })
  async search(
    @CurrentOrganization() orgId: string,
    @Query() searchDto: SearchKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    this.logger.log(`FTS search: "${searchDto.query}" (org: ${orgId})`);
    return this.knowledgeBaseService.searchFullText(orgId, searchDto);
  }

  @Get('search/stats')
  @Roles('admin')
  @ApiOperation({ summary: 'Get search statistics' })
  @ApiResponse({ status: 200, description: 'Search index stats' })
  async searchStats(@CurrentOrganization() orgId: string) {
    return this.knowledgeBaseService.getSearchStats(orgId);
  }
}
```

**Important:** Place `@Get('search')` **BEFORE** `@Get(':id')` to avoid route conflicts.

### Step 6: Update ListKnowledgeBaseDto (15 min)

Enhance simple search to use FTS when available:

**File:** `knowledge-base.service.ts`

Update `list()` method to use FTS for search parameter:

```typescript
async list(
  organizationId: string,
  query: ListKnowledgeBaseDto,
): Promise<PaginatedKnowledgeBase> {
  const { page = 1, pageSize = 20, search, ...filters } = query;

  // If search query provided, use FTS
  if (search && search.trim().length > 0) {
    return this.searchFullText(organizationId, {
      query: search,
      page,
      pageSize,
      ...filters,
    });
  }

  // Otherwise, use regular list with filters
  const skip = (page - 1) * pageSize;

  const where: Prisma.KnowledgeBaseWhereInput = {
    organizationId,
    isActive: true,
  };

  // ... rest of existing list logic ...
}
```

### Step 7: Add Tests (60 min)

**File:** `knowledge-base.service.spec.ts`

Add FTS tests:

```typescript
describe('searchFullText', () => {
  it('should search by title', async () => {
    const result = await service.searchFullText(orgId, {
      query: 'authentication',
      page: 1,
      pageSize: 10,
    });

    expect(result.data).toBeDefined();
    expect(result.pagination.total).toBeGreaterThan(0);
  });

  it('should rank results by relevance', async () => {
    const result = await service.searchFullText(orgId, {
      query: 'user management',
    });

    // Higher ranked results should come first
    if (result.data.length > 1) {
      expect(result.data[0].searchRank).toBeGreaterThanOrEqual(
        result.data[1].searchRank,
      );
    }
  });

  it('should combine FTS with filters', async () => {
    const result = await service.searchFullText(orgId, {
      query: 'authentication',
      status: 'indexed',
      category: 'security',
    });

    result.data.forEach((item) => {
      expect(item.processingStatus).toBe('indexed');
      expect(item.category).toBe('security');
    });
  });

  it('should handle Vietnamese text', async () => {
    const result = await service.searchFullText(orgId, {
      query: 'xác thực người dùng',
    });

    expect(result.data).toBeDefined();
  });

  it('should sanitize SQL injection attempts', async () => {
    const result = await service.searchFullText(orgId, {
      query: "'; DROP TABLE knowledge_base; --",
    });

    // Should not crash, returns empty or filtered results
    expect(result).toBeDefined();
  });
});
```

### Step 8: Performance Testing (30 min)

**File:** `scripts/test-fts-performance.ts`

```typescript
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function testSearchPerformance() {
  const orgId = 'YOUR_ORG_ID';
  const queries = [
    'authentication',
    'user management system',
    'xác thực người dùng',
    'API documentation',
  ];

  console.log('FTS Performance Test\n');

  for (const query of queries) {
    const start = Date.now();

    const result = await prisma.$queryRaw`
      SELECT COUNT(*) as count
      FROM knowledge_base
      WHERE
        organization_id = ${orgId}::uuid
        AND search_vector @@ to_tsquery('simple', ${query})
    `;

    const duration = Date.now() - start;
    console.log(`Query: "${query}"`);
    console.log(`Results: ${result[0].count}`);
    console.log(`Duration: ${duration}ms\n`);
  }
}

testSearchPerformance();
```

Run test:
```bash
npx ts-node scripts/test-fts-performance.ts
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/prisma/schema.prisma`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.service.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/dto/search-knowledge-base.dto.ts`

## Todo List

- [ ] Create FTS migration (tsvector + GIN index)
- [ ] Update Prisma schema (add searchVector field)
- [ ] Apply migration and regenerate Prisma client
- [ ] Create SearchKnowledgeBaseDto
- [ ] Implement searchFullText() method
- [ ] Add search endpoint to controller
- [ ] Update list() to use FTS when search provided
- [ ] Add search statistics endpoint
- [ ] Write unit tests for FTS
- [ ] Run performance tests
- [ ] Update API documentation

## Success Criteria

- [ ] FTS search working on title + content
- [ ] Search query latency <100ms (p95)
- [ ] Results ranked by relevance
- [ ] Vietnamese text search supported
- [ ] SQL injection prevented
- [ ] Filters combine with FTS
- [ ] All tests pass
- [ ] Performance benchmarks meet targets

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| FTS query performance | High | GIN index, query optimization |
| Vietnamese text accuracy | Medium | Use 'simple' config, test thoroughly |
| SQL injection | Critical | Sanitize input, use parameterized queries |
| Index size growth | Low | Monitor disk usage, regular maintenance |

## Security Considerations

- Sanitize search queries to prevent SQL injection
- Use parameterized queries with Prisma
- Limit search result size (max 100 per page)
- Rate limit search endpoint (future)

## Performance Considerations

**Index Maintenance:**
- Automatic via trigger on INSERT/UPDATE
- Reindex command: `REINDEX INDEX idx_knowledge_base_search_vector;`

**Query Optimization:**
- GIN index for fast lookups
- Limit results per page
- Cache frequent queries (future)

## Next Steps

After completion, proceed to:
- **Phase 03:** Visibility Filtering & RBAC Enhancement
