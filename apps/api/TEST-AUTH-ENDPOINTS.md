# Authentication Endpoints - Testing Guide

## Prerequisites
1. Start the API server: `npm run start:dev`
2. Ensure PostgreSQL is running
3. Database migrations applied

## API Base URL
```
http://localhost:3000
```

## Test Endpoints

### 1. Health Check (Public)
```bash
curl -X GET http://localhost:3000/health
```

**Expected Response:**
```json
{
  "status": "ok",
  "timestamp": "2026-05-13T00:00:00.000Z",
  "uptime": 123.456,
  "environment": "development"
}
```

---

### 2. Register New User
```bash
curl -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@example.com",
    "password": "SecurePass123",
    "fullName": "Admin User",
    "organizationName": "Example Corp"
  }'
```

**Expected Response (201):**
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "admin@example.com",
    "fullName": "Admin User",
    "role": "admin",
    "organizationId": "660e8400-e29b-41d4-a716-446655440000"
  }
}
```

**Validation Errors to Test:**
- Email already exists: 409 Conflict
- Invalid email format: 400 Bad Request
- Password too short (< 8 chars): 400 Bad Request
- Password missing uppercase: 400 Bad Request
- Password missing lowercase: 400 Bad Request
- Password missing number: 400 Bad Request
- Missing required fields: 400 Bad Request

---

### 3. Login Existing User
```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@example.com",
    "password": "SecurePass123"
  }'
```

**Expected Response (200):**
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "admin@example.com",
    "fullName": "Admin User",
    "role": "admin",
    "organizationId": "660e8400-e29b-41d4-a716-446655440000"
  }
}
```

**Error Cases:**
- Wrong password: 401 Unauthorized
- User not found: 401 Unauthorized
- Inactive organization: 401 Unauthorized

---

### 4. Refresh Access Token
```bash
curl -X POST http://localhost:3000/api/v1/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }'
```

**Expected Response (200):**
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Error Cases:**
- Invalid refresh token: 401 Unauthorized
- Expired refresh token: 401 Unauthorized
- Malformed token: 401 Unauthorized

---

### 5. Test Protected Route (Without Token)
```bash
curl -X GET http://localhost:3000/api/v1/some-protected-route
```

**Expected Response (401):**
```json
{
  "statusCode": 401,
  "message": "Unauthorized"
}
```

---

### 6. Test Protected Route (With Valid Token)
```bash
# First, save the access token from login/register
ACCESS_TOKEN="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."

curl -X GET http://localhost:3000/api/v1/some-protected-route \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

**Expected Response:**
- Should successfully authenticate
- Request.user should be populated with user info

---

## JWT Token Verification

You can decode the JWT token at https://jwt.io to verify the payload:

**Expected Payload:**
```json
{
  "sub": "550e8400-e29b-41d4-a716-446655440000",
  "org": "660e8400-e29b-41d4-a716-446655440000",
  "role": "admin",
  "dept": null,
  "email": "admin@example.com",
  "iat": 1715558400,
  "exp": 1715559300
}
```

**Token Expiration:**
- Access Token: 15 minutes (900 seconds)
- Refresh Token: 7 days (604800 seconds)

---

## Postman Collection

You can import this collection into Postman:

```json
{
  "info": {
    "name": "Chatbot SaaS - Authentication",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "item": [
    {
      "name": "Health Check",
      "request": {
        "method": "GET",
        "url": "http://localhost:3000/health"
      }
    },
    {
      "name": "Register",
      "request": {
        "method": "POST",
        "url": "http://localhost:3000/api/v1/auth/register",
        "header": [{"key": "Content-Type", "value": "application/json"}],
        "body": {
          "mode": "raw",
          "raw": "{\n  \"email\": \"admin@example.com\",\n  \"password\": \"SecurePass123\",\n  \"fullName\": \"Admin User\",\n  \"organizationName\": \"Example Corp\"\n}"
        }
      }
    },
    {
      "name": "Login",
      "request": {
        "method": "POST",
        "url": "http://localhost:3000/api/v1/auth/login",
        "header": [{"key": "Content-Type", "value": "application/json"}],
        "body": {
          "mode": "raw",
          "raw": "{\n  \"email\": \"admin@example.com\",\n  \"password\": \"SecurePass123\"\n}"
        }
      }
    },
    {
      "name": "Refresh Token",
      "request": {
        "method": "POST",
        "url": "http://localhost:3000/api/v1/auth/refresh",
        "header": [{"key": "Content-Type", "value": "application/json"}],
        "body": {
          "mode": "raw",
          "raw": "{\n  \"refreshToken\": \"{{refreshToken}}\"\n}"
        }
      }
    }
  ]
}
```

---

## Database Verification

Check if user was created:
```sql
-- Connect to database
psql chatbot_dev

-- Check users
SELECT id, email, full_name, role, organization_id, created_at
FROM users
WHERE email = 'admin@example.com';

-- Check organizations
SELECT id, name, slug, is_active
FROM organizations
WHERE id = (SELECT organization_id FROM users WHERE email = 'admin@example.com');

-- Verify password is hashed (should start with $2b$)
SELECT email, LEFT(password, 10) as password_prefix
FROM users
WHERE email = 'admin@example.com';
```

---

## Testing Scenarios

### Scenario 1: New User Registration Flow
1. Register new user
2. Verify user receives access + refresh tokens
3. Verify user is created in database with hashed password
4. Verify organization is created
5. Verify user role is 'admin' (first user)

### Scenario 2: Login Flow
1. Login with registered credentials
2. Verify tokens are returned
3. Verify user.lastActive is updated in database
4. Try login with wrong password (should fail)
5. Try login with non-existent user (should fail)

### Scenario 3: Token Refresh Flow
1. Login to get refresh token
2. Wait 1 minute
3. Use refresh token to get new access token
4. Verify new access token works
5. Try with invalid refresh token (should fail)

### Scenario 4: Protected Routes
1. Try accessing protected route without token (should fail)
2. Login to get access token
3. Access protected route with token (should succeed)
4. Wait for token to expire (15+ minutes)
5. Try accessing with expired token (should fail)

### Scenario 5: Role-Based Access
1. Create route with @Roles('admin') decorator
2. Login as admin user
3. Access should succeed
4. Create agent user (future phase)
5. Login as agent
6. Access should fail (403 Forbidden)

---

## Expected Errors

| Status Code | Error | Scenario |
|-------------|-------|----------|
| 400 | Bad Request | Invalid input data, validation failed |
| 401 | Unauthorized | Invalid credentials, invalid/expired token |
| 403 | Forbidden | Insufficient permissions (role check) |
| 409 | Conflict | Email already exists |
| 500 | Internal Server Error | Database error, unexpected error |

---

## Notes

1. **Password Security:** Passwords are hashed with bcrypt (10 rounds) and never stored or logged in plaintext
2. **Token Storage:** In production, store tokens in httpOnly cookies, not localStorage
3. **HTTPS:** Always use HTTPS in production
4. **Rate Limiting:** Should be added to prevent brute force attacks
5. **Multi-Tenancy:** JWT includes organizationId, which TenantContextMiddleware uses for RLS
