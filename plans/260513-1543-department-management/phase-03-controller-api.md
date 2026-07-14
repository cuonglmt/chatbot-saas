# Phase 03: Controller & API Implementation

**Duration:** 25 minutes
**Priority:** P0
**Status:** Pending

## Overview

Implement REST API controller with RBAC guards, request validation, and proper HTTP responses.

## Context Links

- Plan: `/Users/thuclesy/chatbot-saas/plans/260513-1543-department-management/plan.md`
- Phase 02: `/Users/thuclesy/chatbot-saas/plans/260513-1543-department-management/phase-02-service-layer.md`
- Reference: `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/users.controller.ts`
- Guards: `/Users/thuclesy/chatbot-saas/apps/api/src/modules/auth/guards/`

## Key Insights

- Use JwtAuthGuard + RolesGuard for all endpoints
- Admin-only for mutations (POST/PATCH/DELETE)
- All roles can read (GET)
- Extract organizationId from JWT via @CurrentOrganization decorator
- Extract userId from JWT via @CurrentUser decorator
- Return 204 No Content for DELETE
- Validation happens automatically via DTOs

## Requirements

### Functional
- 5 REST endpoints (list, findOne, create, update, delete)
- RBAC enforcement (admin-only mutations)
- Multi-tenant context injection
- Request validation via DTOs
- Proper HTTP status codes

### Non-functional
- RESTful API design
- Consistent error responses
- OpenAPI documentation ready
- Type-safe decorators

## API Specification

### Endpoints

```
GET    /api/v1/departments          - List departments (paginated)
GET    /api/v1/departments/:id      - Get single department
POST   /api/v1/departments          - Create department (admin)
PATCH  /api/v1/departments/:id      - Update department (admin)
DELETE /api/v1/departments/:id      - Delete department (admin)
```

### RBAC Matrix

| Endpoint | Admin | Agent | Viewer |
|----------|-------|-------|--------|
| GET /departments | ✅ | ✅ | ✅ |
| GET /departments/:id | ✅ | ✅ | ✅ |
| POST /departments | ✅ | ❌ | ❌ |
| PATCH /departments/:id | ✅ | ❌ | ❌ |
| DELETE /departments/:id | ✅ | ❌ | ❌ |

## Related Code Files

**To Create:**
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/departments/departments.controller.ts`

**Reference:**
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/users/users.controller.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/auth/guards/jwt-auth.guard.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/auth/guards/roles.guard.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/modules/auth/decorators/current-user.decorator.ts`
- `/Users/thuclesy/chatbot-saas/apps/api/src/common/decorators/tenant.decorator.ts`

## Implementation Steps

### Step 1: Controller Class Structure

**File:** `departments.controller.ts`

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
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { DepartmentsService } from './departments.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import {
  CreateDepartmentDto,
  UpdateDepartmentDto,
  ListDepartmentsQueryDto,
} from './dto';
import { UserPayload } from '../users/interfaces/user.interface';

@Controller('departments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DepartmentsController {
  constructor(private departmentsService: DepartmentsService) {}

  // Endpoints implemented below
}
```

**Key Points:**
- Global guards applied at class level
- All endpoints require authentication
- RBAC checked per method

### Step 2: List Endpoint (GET /)

```typescript
@Get()
@Roles('admin', 'agent', 'viewer')
async list(
  @CurrentOrganization() orgId: string,
  @Query() query: ListDepartmentsQueryDto,
) {
  return this.departmentsService.list(orgId, query);
}
```

**Details:**
- All roles allowed
- Auto-validates query params via DTO
- Returns paginated response

**Response Example:**
```json
{
  "data": [
    {
      "id": "uuid",
      "name": "Engineering",
      "description": "Tech team",
      "organizationId": "uuid",
      "createdAt": "2026-05-13T...",
      "updatedAt": "2026-05-13T..."
    }
  ],
  "pagination": {
    "total": 10,
    "page": 1,
    "pageSize": 20,
    "totalPages": 1
  }
}
```

### Step 3: FindOne Endpoint (GET /:id)

```typescript
@Get(':id')
@Roles('admin', 'agent', 'viewer')
async findOne(
  @Param('id') id: string,
  @CurrentOrganization() orgId: string,
) {
  return this.departmentsService.findById(id, orgId);
}
```

**Details:**
- All roles allowed
- Returns single department
- 404 if not found or wrong org

**Response Example:**
```json
{
  "id": "uuid",
  "name": "Engineering",
  "description": "Tech team",
  "organizationId": "uuid",
  "createdAt": "2026-05-13T...",
  "updatedAt": "2026-05-13T..."
}
```

### Step 4: Create Endpoint (POST /)

```typescript
@Post()
@Roles('admin')
async create(
  @Body() dto: CreateDepartmentDto,
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
) {
  return this.departmentsService.create(dto, orgId, user.userId);
}
```

**Details:**
- Admin-only
- Auto-validates body via DTO
- Returns created department

**Request Example:**
```json
{
  "name": "Engineering",
  "description": "Tech team"
}
```

**Response:** 201 Created with department object

### Step 5: Update Endpoint (PATCH /:id)

```typescript
@Patch(':id')
@Roles('admin')
async update(
  @Param('id') id: string,
  @Body() dto: UpdateDepartmentDto,
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
) {
  return this.departmentsService.update(id, dto, orgId, user.userId);
}
```

**Details:**
- Admin-only
- Partial update (all fields optional)
- Returns updated department

**Request Example:**
```json
{
  "name": "Engineering Team"
}
```

**Response:** 200 OK with updated department

### Step 6: Delete Endpoint (DELETE /:id)

```typescript
@Delete(':id')
@Roles('admin')
@HttpCode(HttpStatus.NO_CONTENT)
async delete(
  @Param('id') id: string,
  @CurrentOrganization() orgId: string,
  @CurrentUser() user: UserPayload,
) {
  await this.departmentsService.delete(id, orgId, user.userId);
}
```

**Details:**
- Admin-only
- Returns 204 No Content on success
- No response body

## Todo List

- [ ] Create DepartmentsController class
- [ ] Implement GET / (list with pagination)
- [ ] Implement GET /:id (find one)
- [ ] Implement POST / (create, admin-only)
- [ ] Implement PATCH /:id (update, admin-only)
- [ ] Implement DELETE /:id (delete, admin-only)
- [ ] Apply guards (@UseGuards, @Roles)
- [ ] Add decorators (@CurrentOrganization, @CurrentUser)
- [ ] Verify HTTP status codes (201, 204)
- [ ] Test compile with: `npm run build`

## Success Criteria

- All 5 endpoints implemented
- RBAC guards applied correctly
- Admin-only mutations enforced
- Multi-tenant context injected
- Proper HTTP status codes
- No TypeScript errors
- Ready for E2E testing

## HTTP Status Codes

| Endpoint | Success | Not Found | Forbidden | Conflict |
|----------|---------|-----------|-----------|----------|
| GET / | 200 | - | - | - |
| GET /:id | 200 | 404 | - | - |
| POST / | 201 | - | 403 | 409 |
| PATCH /:id | 200 | 404 | 403 | 409 |
| DELETE /:id | 204 | 404 | 403 | - |

## Error Response Format

```json
{
  "statusCode": 404,
  "message": "Department not found",
  "timestamp": "2026-05-13T15:43:00.000Z",
  "path": "/api/v1/departments/invalid-id"
}
```

## Security Considerations

- JwtAuthGuard validates token
- RolesGuard enforces RBAC
- organizationId from JWT (not request body)
- Cannot access other org's departments
- Input validation via class-validator

## Query Parameters

**GET /departments**
- `page` (optional, default: 1)
- `pageSize` (optional, default: 20, max: 100)
- `search` (optional, string)

**Example:**
```
GET /api/v1/departments?page=2&pageSize=10&search=eng
```

## Request/Response Examples

### Create Department
```bash
curl -X POST http://localhost:3000/api/v1/departments \
  -H "Authorization: Bearer <jwt-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Engineering",
    "description": "Tech team"
  }'
```

### Update Department
```bash
curl -X PATCH http://localhost:3000/api/v1/departments/{id} \
  -H "Authorization: Bearer <jwt-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "description": "Updated description"
  }'
```

### Delete Department
```bash
curl -X DELETE http://localhost:3000/api/v1/departments/{id} \
  -H "Authorization: Bearer <jwt-token>"
```

## Next Steps

After completion, proceed to Phase 04: E2E Testing
