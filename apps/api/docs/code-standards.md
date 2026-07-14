# Code Standards & Patterns

## Overview

This document defines the coding standards, architectural patterns, and best practices for the Chatwoot SaaS API project. All code must follow these guidelines to maintain consistency, readability, and maintainability.

## Project Structure

```
src/
├── main.ts                          # NestJS application entry point
├── app.module.ts                    # Root module
│
├── ai-engine/                       # AI processing logic
│   ├── ai-engine.module.ts
│   ├── mock-ai.service.ts           # Mock AI service (Vietnamese responses)
│   └── interfaces/
│       └── ai-response.interface.ts # AI response type definitions
│
├── common/                          # Shared utilities and infrastructure
│   ├── decorators/                  # Custom decorators
│   ├── filters/                     # Exception filters
│   ├── guards/                      # Authentication guards
│   ├── interceptors/                # Request/response interceptors
│   ├── middleware/                  # Custom middleware
│   └── services/
│       ├── prisma.service.ts        # Database service with RLS support
│       └── ...
│
├── config/                          # Configuration services
│   └── ...
│
├── integrations/                    # Third-party integrations
│   └── chatwoot/                    # Chatwoot integration
│       ├── chatwoot.module.ts
│       ├── chatwoot-webhook.controller.ts
│       ├── chatwoot-webhook.service.ts
│       ├── chatwoot-contact.service.ts
│       ├── chatwoot-conversation.service.ts
│       ├── chatwoot-message.service.ts
│       ├── chatwoot-api.service.ts
│       ├── guards/
│       │   └── chatwoot-signature.guard.ts
│       ├── dto/
│       │   └── chatwoot-webhook-event.dto.ts
│       └── interfaces/
│
├── modules/                         # Business logic modules
│   ├── auth/
│   ├── conversations/
│   ├── organizations/
│   ├── knowledge-base/
│   ├── sla/
│   └── ...
│
├── queue/                           # Background job processing
│   ├── queue.module.ts              # Bull queue configuration
│   ├── queue-config.service.ts
│   ├── processors/
│   │   └── ai-message.processor.ts
│   └── interfaces/
│       └── ai-job.interface.ts
│
└── monitoring/                      # Health checks and metrics
```

## Naming Conventions

### Files and Folders
- **Kebab-case** for all filenames: `chatwoot-webhook.service.ts`
- **Descriptive names** that clearly indicate purpose
- Service files: `{feature}.service.ts`
- Controllers: `{feature}.controller.ts`
- DTOs: `{feature}.dto.ts`
- Guards: `{feature}.guard.ts`
- Processors: `{feature}.processor.ts`
- Interfaces: `{feature}.interface.ts`

### Classes and Interfaces
- **PascalCase** for class names: `ChatwootWebhookService`
- **PascalCase** for interface names: `ChatwootWebhookEvent`
- **camelCase** for properties and methods

### Database/Prisma Models
- **PascalCase** in schema definition
- **snake_case** in database (via @map)
- Example: Model `ChatwootContact` maps to `chatwoot_contacts`

### Constants and Enums
- **SCREAMING_SNAKE_CASE** for constants: `CONFIDENCE_THRESHOLD`
- **PascalCase** for enums: `ChatwootEventType`

## NestJS Module Architecture

### Service Pattern

**Template:**
```typescript
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma.service';

@Injectable()
export class MyFeatureService {
  private readonly logger = new Logger(MyFeatureService.name);

  constructor(private prisma: PrismaService) {}

  // Public methods
  async publicMethod(data: Input): Promise<Output> {
    this.logger.log(`Starting operation with data: ${JSON.stringify(data)}`);
    try {
      // Implementation
      return result;
    } catch (error) {
      this.logger.error(`Error occurred: ${error.message}`, error.stack);
      throw error;
    }
  }

  // Private helper methods
  private async helperMethod(): Promise<void> {
    // Implementation
  }
}
```

**Principles:**
- Inject dependencies via constructor
- Use Logger for debugging and monitoring
- Separate public/private methods
- Add try-catch blocks for error handling
- Log significant operations with context

### Controller Pattern

**Template:**
```typescript
import { Controller, Post, Body, UseGuards, Logger } from '@nestjs/common';
import { MyFeatureService } from './my-feature.service';
import { MyFeatureDto } from './dto/my-feature.dto';

@Controller('features')
@UseGuards(SomeGuard)
export class MyFeatureController {
  private readonly logger = new Logger(MyFeatureController.name);

  constructor(private service: MyFeatureService) {}

  @Post()
  async create(@Body() dto: MyFeatureDto) {
    this.logger.log(`Creating feature with data: ${JSON.stringify(dto)}`);
    return this.service.create(dto);
  }
}
```

**Principles:**
- Keep controllers thin (route handling only)
- Delegate business logic to services
- Apply guards for authentication/authorization
- Validate input via DTOs
- Log incoming requests

### DTO Pattern

**Template:**
```typescript
import { IsString, IsEmail, IsOptional, IsUUID } from 'class-validator';

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  fullName: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;
}
```

**Principles:**
- Use class-validator decorators for validation
- Define all required fields
- Mark optional fields with @IsOptional
- Use specific validators (IsEmail, IsUUID, etc.)
- Export DTO classes for reuse

### Guard Pattern

**Template:**
```typescript
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';

@Injectable()
export class MyGuard implements CanActivate {
  private readonly logger = new Logger(MyGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();

    // Validation logic
    if (!isValid) {
      this.logger.error('Guard check failed');
      throw new UnauthorizedException();
    }

    return true;
  }
}
```

**Principles:**
- Guards validate request conditions
- Throw exceptions for failures
- Log security events
- Use constant-time comparison for cryptographic checks

## Chatwoot Integration Patterns

### Webhook Handling

**Pattern:**
```typescript
async handleWebhook(event: ChatwootWebhookEventDto) {
  const organizationId = this.extractOrganizationId(event);

  switch (event.event) {
    case ChatwootEventType.MESSAGE_CREATED:
      return this.handleMessageCreated(organizationId, event);
    // ... other cases
    default:
      this.logger.debug(`Unhandled event: ${event.event}`);
      return { success: true, message: 'Event ignored' };
  }
}
```

**Principles:**
- Extract tenant context from event
- Route to specific handlers
- Handle unknown events gracefully
- Log all operations

### Queue Job Processing

**Pattern:**
```typescript
@Process('process-message')
async processMessage(job: Job<AiProcessMessageJob>) {
  const { organizationId, conversationId } = job.data;

  try {
    // 1. Load context
    const context = await this.loadContext(conversationId);

    // 2. Process
    const result = await this.process(context);

    // 3. Store result
    await this.store(organizationId, result);

    return result;
  } catch (error) {
    this.logger.error(`Job failed: ${error.message}`);
    throw error; // Trigger retry
  }
}
```

**Principles:**
- Validate job data structure
- Load context before processing
- Process with clear steps
- Store results with error handling
- Throw errors for automatic retries

### Database Access with RLS

**Pattern:**
```typescript
async getUserData(organizationId: string, userId: string) {
  // RLS middleware automatically adds WHERE clause:
  // SELECT * FROM users WHERE organization_id = 'org-uuid'

  return this.prisma.user.findUnique({
    where: { id: userId },
  });
}
```

**Principles:**
- Pass organizationId to Prisma middleware
- No explicit WHERE organization_id clauses needed
- Database enforces tenant isolation
- Trust RLS policies for security

## Error Handling

### Standard Error Pattern

```typescript
try {
  // Operation
} catch (error) {
  this.logger.error(`Failed to perform operation: ${error.message}`, error.stack);

  if (error instanceof PrismaClientKnownRequestError) {
    throw new BadRequestException('Invalid input data');
  }

  throw new InternalServerErrorException('Operation failed');
}
```

**Principles:**
- Always log errors with context
- Convert exceptions to appropriate HTTP status codes
- Never expose internal error details to client
- Include error tracking for debugging

### Common HTTP Exceptions

| Exception | Status | Use Case |
|-----------|--------|----------|
| `BadRequestException` | 400 | Invalid input, validation failure |
| `UnauthorizedException` | 401 | Missing or invalid credentials |
| `ForbiddenException` | 403 | Access denied (authorized but no permission) |
| `NotFoundException` | 404 | Resource not found |
| `ConflictException` | 409 | Duplicate resource, state conflict |
| `InternalServerErrorException` | 500 | Unexpected error |

## Logging Standards

### Log Levels

- **error**: Exceptions, failed operations, security violations
- **warn**: Deprecated APIs, missing configs, unusual conditions
- **log**: Major operations (start/end), important state changes
- **debug**: Detailed operation flows, data values (not in production)

### Log Format

```typescript
this.logger.log(`Operation started: ${operationName}`, {
  organizationId,
  userId,
  duration: '150ms'
});

this.logger.error(`Failed to create conversation: ${error.message}`, error.stack);
```

**Principles:**
- Include context identifiers (organizationId, userId)
- Add operation timing for performance monitoring
- Include relevant data for debugging
- Never log sensitive data (passwords, tokens)

## Testing Standards

### Unit Test Structure

```typescript
describe('ChatwootWebhookService', () => {
  let service: ChatwootWebhookService;
  let mockPrisma: jest.Mocked<PrismaService>;

  beforeEach(() => {
    mockPrisma = {
      // Setup mocks
    };
    service = new ChatwootWebhookService(mockPrisma);
  });

  describe('handleWebhook', () => {
    it('should process MESSAGE_CREATED event', async () => {
      const event = { event: 'message_created', ... };
      const result = await service.handleWebhook(event);
      expect(result).toBeDefined();
    });

    it('should throw on invalid signature', async () => {
      await expect(() => service.handleWebhook(null)).rejects.toThrow();
    });
  });
});
```

## Code Quality Rules

### Complexity Limits
- **Methods**: Max 30 lines
- **Functions**: Max 50 lines
- **Cyclomatic complexity**: Max 5
- **File size**: Max 200 lines (split if exceeded)

### Performance Guidelines
- Cache frequently accessed data
- Use indexes for database queries
- Limit context window in AI processing (max 10 messages)
- Set timeouts for external API calls

### Security Requirements
- Validate all external inputs
- Use parameterized queries (Prisma handles this)
- Implement HMAC validation for webhooks
- Sanitize error messages in responses
- Use environment variables for secrets

## Import Paths

Use path aliases for clean imports:

```typescript
// Good
import { PrismaService } from '@/common/services/prisma.service';
import { ChatwootWebhookService } from '@/integrations/chatwoot/chatwoot-webhook.service';

// Avoid
import { PrismaService } from '../../common/services/prisma.service';
```

Configuration in `tsconfig.json`:
```json
{
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"]
    }
  }
}
```

## Prisma Best Practices

### Query Optimization
```typescript
// Avoid N+1 queries
const conversations = await this.prisma.conversation.findMany({
  include: {
    messages: { take: 10 }, // Limit related records
    contact: true,
  },
});

// Use select for specific fields
const data = await this.prisma.user.findUnique({
  where: { id: userId },
  select: { id: true, email: true, fullName: true },
});
```

### Transaction Support
```typescript
const result = await this.prisma.$transaction(async (tx) => {
  const conversation = await tx.conversation.create({ ... });
  const message = await tx.message.create({ ... });
  return { conversation, message };
});
```

## Dependencies Management

### Version Pinning
- Pin major.minor versions in package.json
- Use `~` for patch updates only
- Review security advisories regularly

### Dependency Categories

| Type | Usage | Examples |
|------|-------|----------|
| Core | Framework & runtime | @nestjs/core, express, @prisma/client |
| Feature | Specific functionality | bull, redis, class-validator |
| Dev | Build & test only | typescript, jest, @nestjs/testing |
| DevOps | Deployment & monitoring | node, docker |

## File Size Targets

- **Services**: 150-200 lines
- **Controllers**: 50-80 lines
- **DTOs**: 20-40 lines
- **Guards**: 30-50 lines
- **Processors**: 80-120 lines
- **Models/Types**: 10-50 lines

When a file exceeds target size:
1. Extract helper methods to utilities
2. Split related logic into separate files
3. Create focused service classes
4. Move common patterns to base classes

## Documentation Standards

### Code Comments
- Explain "why", not "what"
- Document public API signatures
- Add JSDoc for complex functions
- Keep comments synchronized with code

### Example JSDoc
```typescript
/**
 * Processes a customer message and generates AI response
 *
 * @param conversationId - The conversation ID
 * @param message - Customer message content
 * @returns Promise resolving to AI response or null if not confident
 * @throws Error if database query fails
 */
async processMessage(conversationId: string, message: string): Promise<string | null> {
  // Implementation
}
```

## Version Control

### Commit Standards
- Use conventional commits: `feat:`, `fix:`, `refactor:`, `docs:`
- Keep commits focused and atomic
- Write clear commit messages

### Branch Naming
- Feature: `feature/chatwoot-integration`
- Fix: `fix/webhook-validation`
- Refactor: `refactor/service-extraction`
