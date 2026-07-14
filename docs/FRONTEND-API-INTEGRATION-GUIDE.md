# Frontend API Integration Guide

**Version:** 1.0.0 | **Updated:** 2026-05-13 | **Backend Status:** Phase 01-02 Complete

---

## Base Configuration

**Base URL:** `http://localhost:3000` (dev) | `https://api.your-domain.com` (prod)

**Authentication:** JWT Bearer Token
- Access Token: 15 minutes
- Refresh Token: 7 days
- Header: `Authorization: Bearer {token}`

**Rate Limiting:**
- Auth endpoints: 5 req/min
- Other endpoints: 100 req/min

---

## API Endpoints

### Authentication APIs

#### 1. Register User
`POST /api/v1/auth/register`

**Request:**
```json
{
  "email": "admin@example.com",
  "password": "SecurePass123",
  "fullName": "John Admin",
  "organizationName": "Acme Corp"
}
```

**Response:** `201 Created`
```json
{
  "accessToken": "jwt-token-here",
  "refreshToken": "refresh-token-here",
  "user": {
    "id": "uuid",
    "email": "admin@example.com",
    "fullName": "John Admin",
    "role": "admin",
    "organizationId": "org-uuid",
    "departmentId": null,
    "createdAt": "2026-05-13T12:00:00.000Z",
    "lastActive": "2026-05-13T12:00:00.000Z"
  }
}
```

**Notes:**
- First user in organization is automatically admin
- Password: Min 8 chars, uppercase, lowercase, number required

---

#### 2. Login
`POST /api/v1/auth/login`

**Request:**
```json
{
  "email": "admin@example.com",
  "password": "SecurePass123"
}
```

**Response:** `200 OK` (same structure as register)

**Error Responses:**
- `401 Unauthorized`: Invalid credentials
- `403 Forbidden`: Organization inactive
- `429 Too Many Requests`: Rate limit exceeded

---

#### 3. Refresh Access Token
`POST /api/v1/auth/refresh`

**Request:**
```json
{
  "refreshToken": "refresh-token-here"
}
```

**Response:** `200 OK`
```json
{
  "accessToken": "new-jwt-token-here"
}
```

---

### User Management APIs

#### 4. List Users
`GET /api/v1/users`

**Query Parameters:**
- `page`: number (default: 1)
- `limit`: number (default: 20, max: 100)
- `search`: string (search by email or fullName, case-insensitive)
- `role`: 'admin' | 'agent' | 'viewer'
- `departmentId`: UUID

**Example:** `/api/v1/users?page=1&limit=20&search=john&role=agent`

**Response:** `200 OK`
```json
{
  "data": [
    {
      "id": "uuid",
      "email": "john@example.com",
      "fullName": "John Doe",
      "role": "agent",
      "organizationId": "org-uuid",
      "departmentId": "dept-uuid",
      "profilePhoto": "https://example.com/photo.jpg",
      "chatwootAgentId": 123,
      "createdAt": "2026-05-13T10:00:00.000Z",
      "updatedAt": "2026-05-13T11:00:00.000Z",
      "lastActive": "2026-05-13T11:30:00.000Z",
      "deletedAt": null
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 45,
    "totalPages": 3
  }
}
```

**Authorization:** All roles (can only see users in same organization)

---

#### 5. Get Current User
`GET /api/v1/users/me`

**Response:** `200 OK` (User object)

**Authorization:** All authenticated users

---

#### 6. Update Own Profile
`PATCH /api/v1/users/me`

**Request:**
```json
{
  "fullName": "John Updated",
  "email": "newemail@example.com",
  "profilePhoto": "https://example.com/new-photo.jpg",
  "departmentId": "dept-uuid"
}
```

**Response:** `200 OK` (Updated User object)

**Notes:**
- All fields optional
- Email must be unique
- Cannot change own role

**Authorization:** All authenticated users

---

#### 7. Change Password
`POST /api/v1/users/me/change-password`

**Request:**
```json
{
  "currentPassword": "OldPass123",
  "newPassword": "NewSecurePass456"
}
```

**Response:** `204 No Content`

**Error Responses:**
- `401 Unauthorized`: Current password incorrect
- `400 Bad Request`: New password doesn't meet requirements

**Authorization:** All authenticated users

---

#### 8. Create User (Admin Only)
`POST /api/v1/users`

**Request:**
```json
{
  "email": "newuser@example.com",
  "password": "TempPass123",
  "fullName": "New User",
  "role": "agent",
  "departmentId": "dept-uuid",
  "chatwootAgentId": 456
}
```

**Response:** `201 Created` (User object)

**Notes:**
- `departmentId` and `chatwootAgentId` are optional
- User created in same organization as creator
- Email must be globally unique

**Authorization:** Admin only (403 for non-admins)

---

#### 9. Get User by ID
`GET /api/v1/users/:id`

**Example:** `/api/v1/users/uuid-here`

**Response:** `200 OK` (User object)

**Error Responses:**
- `404 Not Found`: User doesn't exist or not in same organization

**Authorization:** All roles (within same organization only)

---

#### 10. Update User
`PATCH /api/v1/users/:id`

**Request:**
```json
{
  "fullName": "Updated Name",
  "email": "updated@example.com",
  "role": "admin",
  "departmentId": "dept-uuid",
  "chatwootAgentId": 789
}
```

**Response:** `200 OK` (Updated User object)

**Notes:**
- All fields optional
- Only admin can change role
- Non-admin can only update own profile

**Authorization:** Admin or self (non-admin cannot change role)

---

#### 11. Delete User (Soft Delete)
`DELETE /api/v1/users/:id`

**Response:** `204 No Content`

**Error Responses:**
- `400 Bad Request`: Cannot delete self
- `404 Not Found`: User not found
- `403 Forbidden`: Non-admin attempt

**Notes:**
- Soft delete (sets `deletedAt` timestamp)
- User cannot login after deletion
- Data retained for audit purposes

**Authorization:** Admin only

---

## TypeScript Types

```typescript
// User Entity
interface User {
  id: string;
  email: string;
  fullName: string;
  role: 'admin' | 'agent' | 'viewer';
  organizationId: string;
  departmentId: string | null;
  profilePhoto: string | null;
  chatwootAgentId: number | null;
  createdAt: string;
  updatedAt: string;
  lastActive: string;
  deletedAt: string | null;
}

// Auth DTOs
interface RegisterDto {
  email: string;
  password: string;
  fullName: string;
  organizationName: string;
}

interface LoginDto {
  email: string;
  password: string;
}

interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

interface RefreshResponse {
  accessToken: string;
}

// User Management DTOs
interface CreateUserDto {
  email: string;
  password: string;
  fullName: string;
  role: 'admin' | 'agent' | 'viewer';
  departmentId?: string;
  chatwootAgentId?: number;
}

interface UpdateUserDto {
  fullName?: string;
  email?: string;
  role?: 'admin' | 'agent' | 'viewer';
  departmentId?: string;
  chatwootAgentId?: number;
}

interface ChangePasswordDto {
  currentPassword: string;
  newPassword: string;
}

interface ListUsersQuery {
  page?: number;
  limit?: number;
  search?: string;
  role?: 'admin' | 'agent' | 'viewer';
  departmentId?: string;
}

// Response Types
interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface ErrorResponse {
  statusCode: number;
  message: string | string[];
  error: string;
}
```

---

## Error Handling

### HTTP Status Codes

| Code | Error | When |
|------|-------|------|
| 200 | OK | Successful request |
| 201 | Created | Resource created (register, create user) |
| 204 | No Content | Successful with no response (delete, change password) |
| 400 | Bad Request | Validation failed, invalid data |
| 401 | Unauthorized | Missing/invalid token, wrong credentials |
| 403 | Forbidden | Insufficient permissions (RBAC) |
| 404 | Not Found | Resource doesn't exist or cross-org access |
| 409 | Conflict | Email already exists |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Internal Server Error | Server error |

### Error Response Format

```json
{
  "statusCode": 400,
  "message": ["email must be an email", "password is too short"],
  "error": "Bad Request"
}
```

---

## Security Features

### Multi-Tenancy
- `organizationId` extracted from JWT token
- All data automatically filtered by organization
- Users can only access data within their organization
- No need to pass `organizationId` in requests

### RBAC (Role-Based Access Control)

| Action | Admin | Agent | Viewer |
|--------|-------|-------|--------|
| View users list | ✅ | ✅ | ✅ |
| View user profile | ✅ | ✅ | ✅ |
| Update own profile | ✅ | ✅ | ✅ |
| Change own password | ✅ | ✅ | ✅ |
| Create user | ✅ | ❌ | ❌ |
| Update other user | ✅ | ❌ | ❌ |
| Change user role | ✅ | ❌ | ❌ |
| Delete user | ✅ | ❌ | ❌ |

### Token Management
- **Access Token:** 15 minutes expiration
- **Refresh Token:** 7 days expiration
- Refresh token used to get new access token
- Both tokens required for full authentication flow

### Audit Logging
Backend automatically logs:
- User creation
- User updates (especially role changes)
- User deletion
- Password changes

---

## Implementation Notes

### Token Storage
- Store `accessToken` in memory (React state/context)
- Store `refreshToken` in localStorage or httpOnly cookie
- Never expose tokens in URL parameters

### Token Refresh Flow
1. Make API request
2. If 401 response, try refresh
3. Use refresh token to get new access token
4. Retry original request with new access token
5. If refresh fails, logout and redirect to login

### Request Headers
All authenticated requests must include:
```
Authorization: Bearer {accessToken}
Content-Type: application/json
```

---

## FAQ

**Q: How long do tokens last?**
A: Access token: 15 minutes, Refresh token: 7 days

**Q: Can users change their email?**
A: Yes, but email verification not yet implemented

**Q: What happens when a user is deleted?**
A: Soft delete - `deletedAt` set, cannot login, data retained

**Q: Can non-admins create users?**
A: No, only admin. Non-admin gets 403 Forbidden

**Q: How does multi-tenancy work?**
A: `organizationId` from JWT token, automatically filters all data

**Q: What are password requirements?**
A: Minimum 8 characters, must contain uppercase, lowercase, and number

**Q: Can a user belong to multiple organizations?**
A: No, each user belongs to exactly one organization

---

**Support:** Backend Team | **Last Update:** 2026-05-13
