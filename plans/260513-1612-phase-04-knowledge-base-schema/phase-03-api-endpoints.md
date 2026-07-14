# Phase 03: API Endpoints

**Duration:** 45 minutes
**Priority:** P1
**Status:** Pending
**Dependencies:** Phase 02 (CRUD Service Layer) COMPLETE

## Context

Create minimal REST API endpoints for Knowledge Base management. Follow established patterns from Chatwoot integration with authentication guards and organization context extraction.

## Key Insights

1. **Authentication:** Reuse existing JWT guards from auth module
2. **Tenant Context:** Extract organizationId from authenticated user
3. **Minimal MVP:** Only essential CRUD endpoints, no advanced features
4. **Standard REST:** Follow RESTful conventions for consistency
5. **Documentation:** Use Swagger decorators for API docs (optional)

## Requirements

### Functional Requirements
- Create knowledge base document
- Get single document by ID
- List documents with filters
- Update document
- Delete document (soft delete)
- Create chunks for document
- List chunks for document

### Non-Functional Requirements
- All endpoints require authentication
- Organization context extracted from user token
- Input validation via DTOs
- Consistent response format
- Proper HTTP status codes
- Error messages clear and actionable

## Architecture

### API Endpoints

```
POST   /api/v1/knowledge-base              Create document
GET    /api/v1/knowledge-base              List documents (with filters)
GET    /api/v1/knowledge-base/:id          Get document by ID
PATCH  /api/v1/knowledge-base/:id          Update document
DELETE /api/v1/knowledge-base/:id          Delete document (soft)

POST   /api/v1/knowledge-base/:id/chunks   Create chunks for document
GET    /api/v1/knowledge-base/:id/chunks   List chunks for document
```

### Response Format

```typescript
// Success response
{
  "success": true,
  "data": { ... },
  "message": "Operation successful"
}

// List response
{
  "success": true,
  "data": {
    "items": [...],
    "total": 100,
    "limit": 25,
    "offset": 0
  }
}

// Error response
{
  "success": false,
  "error": "Error message",
  "statusCode": 400
}
```

## Implementation Steps

### Step 1: Implement Controller

**File:** `knowledge-base.controller.ts`

```typescript
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Logger,
  Request,
} from '@nestjs/common';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard';
import { KnowledgeBaseService } from './knowledge-base.service';
import { KnowledgeChunkService } from './knowledge-chunk.service';
import { CreateKnowledgeBaseDto } from './dto/create-knowledge-base.dto';
import { UpdateKnowledgeBaseDto } from './dto/update-knowledge-base.dto';
import { QueryKnowledgeBaseDto } from './dto/query-knowledge-base.dto';
import { CreateKnowledgeChunkDto } from './dto/create-knowledge-chunk.dto';

@Controller('api/v1/knowledge-base')
@UseGuards(JwtAuthGuard)
export class KnowledgeBaseController {
  private readonly logger = new Logger(KnowledgeBaseController.name);

  constructor(
    private readonly knowledgeBaseService: KnowledgeBaseService,
    private readonly knowledgeChunkService: KnowledgeChunkService,
  ) {}

  /**
   * Create a new knowledge base document
   * POST /api/v1/knowledge-base
   */
  @Post()
  async create(@Request() req, @Body() createDto: CreateKnowledgeBaseDto) {
    this.logger.log(`Creating knowledge base: ${createDto.title}`);

    const organizationId = req.user.organizationId;
    const userId = req.user.userId;

    const result = await this.knowledgeBaseService.create(
      organizationId,
      createDto,
      userId,
    );

    return {
      success: true,
      data: result,
      message: 'Knowledge base document created successfully',
    };
  }

  /**
   * List knowledge base documents with filters
   * GET /api/v1/knowledge-base?status=indexed&limit=25&offset=0
   */
  @Get()
  async findAll(@Request() req, @Query() query: QueryKnowledgeBaseDto) {
    this.logger.log(`Listing knowledge base documents`);

    const organizationId = req.user.organizationId;
    const result = await this.knowledgeBaseService.findMany(organizationId, query);

    return {
      success: true,
      data: result,
    };
  }

  /**
   * Get a single knowledge base document by ID
   * GET /api/v1/knowledge-base/:id
   */
  @Get(':id')
  async findOne(@Request() req, @Param('id') id: string) {
    this.logger.log(`Getting knowledge base: ${id}`);

    const organizationId = req.user.organizationId;
    const result = await this.knowledgeBaseService.findOne(organizationId, id);

    return {
      success: true,
      data: result,
    };
  }

  /**
   * Update a knowledge base document
   * PATCH /api/v1/knowledge-base/:id
   */
  @Patch(':id')
  async update(
    @Request() req,
    @Param('id') id: string,
    @Body() updateDto: UpdateKnowledgeBaseDto,
  ) {
    this.logger.log(`Updating knowledge base: ${id}`);

    const organizationId = req.user.organizationId;
    const result = await this.knowledgeBaseService.update(organizationId, id, updateDto);

    return {
      success: true,
      data: result,
      message: 'Knowledge base document updated successfully',
    };
  }

  /**
   * Delete a knowledge base document (soft delete)
   * DELETE /api/v1/knowledge-base/:id
   */
  @Delete(':id')
  async remove(@Request() req, @Param('id') id: string) {
    this.logger.log(`Deleting knowledge base: ${id}`);

    const organizationId = req.user.organizationId;
    const result = await this.knowledgeBaseService.remove(organizationId, id);

    return {
      success: true,
      message: 'Knowledge base document deleted successfully',
    };
  }

  /**
   * Create chunks for a knowledge base document
   * POST /api/v1/knowledge-base/:id/chunks
   */
  @Post(':id/chunks')
  async createChunks(
    @Request() req,
    @Param('id') id: string,
    @Body() chunks: CreateKnowledgeChunkDto[],
  ) {
    this.logger.log(`Creating ${chunks.length} chunks for KB: ${id}`);

    const organizationId = req.user.organizationId;

    // Verify KB exists
    await this.knowledgeBaseService.findOne(organizationId, id);

    // Create all chunks
    const results = await Promise.all(
      chunks.map((chunk) =>
        this.knowledgeChunkService.create(organizationId, {
          ...chunk,
          knowledgeBaseId: id,
        }),
      ),
    );

    return {
      success: true,
      data: results,
      message: `${results.length} chunks created successfully`,
    };
  }

  /**
   * List chunks for a knowledge base document
   * GET /api/v1/knowledge-base/:id/chunks
   */
  @Get(':id/chunks')
  async listChunks(@Request() req, @Param('id') id: string) {
    this.logger.log(`Listing chunks for KB: ${id}`);

    const organizationId = req.user.organizationId;

    // Verify KB exists
    await this.knowledgeBaseService.findOne(organizationId, id);

    const chunks = await this.knowledgeChunkService.findByKnowledgeBase(
      organizationId,
      id,
    );

    return {
      success: true,
      data: chunks,
    };
  }
}
```

### Step 2: Add Global Exception Filter (if not exists)

**File:** `src/common/filters/http-exception.filter.ts`

```typescript
import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      message =
        typeof exceptionResponse === 'string'
          ? exceptionResponse
          : (exceptionResponse as any).message || message;
    }

    this.logger.error(`Exception: ${message}`, exception);

    response.status(status).json({
      success: false,
      error: message,
      statusCode: status,
      timestamp: new Date().toISOString(),
    });
  }
}
```

### Step 3: Register Global Filter (if not exists)

**File:** `src/main.ts`

```typescript
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global exception filter
  app.useGlobalFilters(new AllExceptionsFilter());

  // ... rest of bootstrap
}
```

### Step 4: Add Validation Pipe (if not exists)

**File:** `src/main.ts`

```typescript
import { ValidationPipe } from '@nestjs/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // Strip unknown properties
      forbidNonWhitelisted: true, // Throw error for unknown properties
      transform: true, // Auto-transform to DTO types
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // ... rest of bootstrap
}
```

### Step 5: Test Endpoints

**Create test script:** `test-knowledge-base-api.sh`

```bash
#!/bin/bash

# Configuration
API_URL="http://localhost:3000"
AUTH_TOKEN="your_jwt_token_here"

# Test 1: Create knowledge base
echo "=== Test 1: Create knowledge base ==="
curl -X POST "$API_URL/api/v1/knowledge-base" \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "API Testing Guide",
    "content": "This is a comprehensive guide for testing REST APIs...",
    "contentType": "text",
    "sourceType": "manual",
    "category": "documentation",
    "tags": ["api", "testing", "guide"],
    "language": "en"
  }'
echo -e "\n"

# Test 2: List knowledge base
echo "=== Test 2: List knowledge base ==="
curl -X GET "$API_URL/api/v1/knowledge-base?limit=10&offset=0" \
  -H "Authorization: Bearer $AUTH_TOKEN"
echo -e "\n"

# Test 3: Get by ID (replace with actual ID)
KB_ID="replace-with-actual-id"
echo "=== Test 3: Get knowledge base by ID ==="
curl -X GET "$API_URL/api/v1/knowledge-base/$KB_ID" \
  -H "Authorization: Bearer $AUTH_TOKEN"
echo -e "\n"

# Test 4: Update
echo "=== Test 4: Update knowledge base ==="
curl -X PATCH "$API_URL/api/v1/knowledge-base/$KB_ID" \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "API Testing Guide (Updated)",
    "processingStatus": "indexed"
  }'
echo -e "\n"

# Test 5: Create chunks
echo "=== Test 5: Create chunks ==="
curl -X POST "$API_URL/api/v1/knowledge-base/$KB_ID/chunks" \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '[
    {
      "content": "This is the first chunk of content...",
      "chunkIndex": 0,
      "startOffset": 0,
      "endOffset": 100,
      "tokenCount": 25
    },
    {
      "content": "This is the second chunk of content...",
      "chunkIndex": 1,
      "startOffset": 80,
      "endOffset": 180,
      "tokenCount": 25
    }
  ]'
echo -e "\n"

# Test 6: List chunks
echo "=== Test 6: List chunks ==="
curl -X GET "$API_URL/api/v1/knowledge-base/$KB_ID/chunks" \
  -H "Authorization: Bearer $AUTH_TOKEN"
echo -e "\n"

# Test 7: Delete
echo "=== Test 7: Delete knowledge base ==="
curl -X DELETE "$API_URL/api/v1/knowledge-base/$KB_ID" \
  -H "Authorization: Bearer $AUTH_TOKEN"
echo -e "\n"
```

## Related Code Files

- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/knowledge-base/knowledge-base.controller.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/common/filters/http-exception.filter.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/main.ts`

## Todo List

- [ ] Implement KnowledgeBaseController with all endpoints
- [ ] Add JwtAuthGuard to protect endpoints
- [ ] Extract organizationId from authenticated user
- [ ] Implement consistent response format
- [ ] Add AllExceptionsFilter if not exists
- [ ] Add ValidationPipe to main.ts if not exists
- [ ] Create test script for manual API testing
- [ ] Test all endpoints with valid JWT token
- [ ] Test error cases (404, 400, 401)
- [ ] Verify RLS isolation with different organizations

## Success Criteria

- [ ] All 7 endpoints implemented and functional
- [ ] Authentication required on all endpoints
- [ ] Organization context properly extracted
- [ ] Consistent JSON response format
- [ ] Proper HTTP status codes (200, 201, 400, 404)
- [ ] Input validation working via DTOs
- [ ] Error messages clear and actionable
- [ ] Manual testing successful with test script

## Testing Checklist

### Happy Path
- [ ] Create document with valid data
- [ ] List documents with filters
- [ ] Get document by ID
- [ ] Update document fields
- [ ] Create chunks for document
- [ ] List chunks
- [ ] Delete document

### Error Cases
- [ ] Create without authentication → 401
- [ ] Create with invalid data → 400
- [ ] Get non-existent document → 404
- [ ] Update document from different org → 404
- [ ] Create chunks for non-existent KB → 404
- [ ] Invalid UUID format → 400

### Edge Cases
- [ ] List with no results → empty array
- [ ] Large content (>10MB) → handle gracefully
- [ ] Many chunks (>1000) → pagination
- [ ] Concurrent updates → last write wins

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Missing authentication | Critical | Always use JwtAuthGuard |
| Cross-tenant access | Critical | Verify RLS working, add integration tests |
| Large payloads | Medium | Add size limits, streaming for files |
| Invalid input | Low | DTOs with class-validator |

## Security Considerations

- JwtAuthGuard protects all endpoints
- Organization context from authenticated user only
- No direct organizationId in request body
- RLS enforces database-level isolation
- Input validation prevents injection attacks
- Soft delete preserves audit trail

## Performance Considerations

- List endpoint supports pagination (limit/offset)
- Indexes on common filter fields (status, contentType, category)
- Chunk creation in parallel with Promise.all
- Consider implementing cursor-based pagination for large datasets

## Next Steps

After completion, proceed to:
- [Phase 04: Testing & Integration](./phase-04-testing-integration.md)
