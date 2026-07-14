---
phase: 01
title: "Authentication System"
effort: 3h
priority: P0
status: review_complete
date: 2026-05-13
---

# Phase 01: Authentication System

**Effort:** 3 hours
**Priority:** P0 (Critical)
**Status:** Pending

## Context Links

- [Prisma Schema](../../../apps/api/prisma/schema.prisma) - User and Organization models
- [System Architecture](../../../docs/system-architecture.md)
- [Code Standards](../../../docs/code-standards.md)
- [Existing Tenant Middleware](../../../apps/api/src/common/middleware/tenant-context.middleware.ts)

## Overview

Implement JWT-based authentication system with Passport.js for multi-tenant access control. Provide login, register, token refresh, and password management.

## Key Insights

- **Existing Infrastructure**: TenantContextMiddleware already extracts orgId from JWT
- **Multi-tenant JWT**: Token must include `sub` (userId), `org` (organizationId), `role`
- **Security**: Use bcrypt (10+ rounds), short-lived access tokens (15min), long-lived refresh tokens (7d)
- **NestJS Pattern**: PassportStrategy + AuthGuard + JwtService

## Requirements

### Functional Requirements

1. User registration with email + password
2. User login returning JWT access + refresh tokens
3. Token refresh mechanism
4. Password change functionality
5. JWT validation on protected routes
6. Role extraction from JWT claims

### Non-Functional Requirements

- Token expiration: Access 15min, Refresh 7 days
- Password hashing: bcrypt with 10 rounds minimum
- Rate limiting: 5 login attempts per minute per IP
- Response time: <100ms for token validation
- Security: No passwords in logs, secure token storage

## Architecture

### JWT Token Structure

```typescript
{
  sub: "user-uuid",              // User ID
  org: "organization-uuid",       // Organization ID
  role: "admin" | "agent" | "viewer",
  dept: "department-uuid",        // Optional
  email: "user@example.com",
  iat: 1234567890,                // Issued at
  exp: 1234567890                 // Expires at
}
```

### Authentication Flow

```
1. User submits credentials
   ↓
2. Validate email + password
   ↓
3. Generate JWT tokens (access + refresh)
   ↓
4. Return tokens to client
   ↓
5. Client stores tokens (secure httpOnly cookie or localStorage)
   ↓
6. Client sends access token in Authorization header
   ↓
7. JwtAuthGuard validates token
   ↓
8. TenantContextMiddleware extracts orgId from token
   ↓
9. Request proceeds with user context
```

### Token Refresh Flow

```
1. Client detects access token expiration (401)
   ↓
2. Client sends refresh token to /auth/refresh
   ↓
3. Validate refresh token
   ↓
4. Generate new access token
   ↓
5. Return new access token
```

## Related Code Files

### Files to Create

```
apps/api/src/modules/auth/
├── auth.module.ts              # Auth module definition
├── auth.controller.ts          # Login, register, refresh endpoints
├── auth.service.ts             # Business logic
├── strategies/
│   ├── jwt.strategy.ts         # Passport JWT strategy
│   └── jwt-refresh.strategy.ts # Refresh token strategy
├── guards/
│   ├── jwt-auth.guard.ts       # JWT authentication guard
│   └── roles.guard.ts          # Role-based authorization guard
├── decorators/
│   ├── current-user.decorator.ts  # Extract user from request
│   └── roles.decorator.ts         # Set required roles
└── dto/
    ├── register.dto.ts         # Registration payload
    ├── login.dto.ts            # Login payload
    ├── change-password.dto.ts  # Password change payload
    └── auth-response.dto.ts    # Token response
```

### Files to Modify

- `apps/api/src/app.module.ts` - Import AuthModule
- `apps/api/src/common/middleware/tenant-context.middleware.ts` - Ensure compatibility with JWT claims

## Implementation Steps

### Step 1: Install Dependencies (Already installed ✅)

```bash
# Verify installation
npm list @nestjs/jwt @nestjs/passport passport passport-jwt bcrypt
```

### Step 2: Create DTOs

**register.dto.ts**
```typescript
import { IsEmail, IsString, MinLength, Matches } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, {
    message: 'Password must contain uppercase, lowercase, and number',
  })
  password: string;

  @IsString()
  @MinLength(2)
  fullName: string;

  @IsString()
  organizationName: string;  // For new org creation
}

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  password: string;
}

export class AuthResponseDto {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    organizationId: string;
  };
}
```

### Step 3: Create JWT Strategy

**jwt.strategy.ts**
```typescript
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../common/services/prisma.service';

interface JwtPayload {
  sub: string;
  org: string;
  role: string;
  dept?: string;
  email: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload) {
    // Verify user still exists and is active
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { organization: true },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (!user.organization.isActive) {
      throw new UnauthorizedException('Organization inactive');
    }

    // Return user object that will be attached to request
    return {
      userId: user.id,
      email: user.email,
      organizationId: user.organizationId,
      departmentId: user.departmentId,
      role: user.role,
    };
  }
}
```

### Step 4: Create Auth Service

**auth.service.ts**
```typescript
import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../common/services/prisma.service';
import { RegisterDto, LoginDto, AuthResponseDto } from './dto';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    // Check if user exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      throw new ConflictException('Email already registered');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(dto.password, 10);

    // Create organization and user in transaction
    const result = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.organizationName,
          slug: this.generateSlug(dto.organizationName),
        },
      });

      const user = await tx.user.create({
        data: {
          email: dto.email,
          fullName: dto.fullName,
          password: hashedPassword,
          role: 'admin',  // First user is admin
          organizationId: org.id,
        },
      });

      return { org, user };
    });

    // Generate tokens
    const tokens = await this.generateTokens(result.user);

    return {
      ...tokens,
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        role: result.user.role,
        organizationId: result.user.organizationId,
      },
    };
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { organization: true },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!user.organization.isActive) {
      throw new UnauthorizedException('Organization inactive');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.password);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Update last active
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastActive: new Date() },
    });

    const tokens = await this.generateTokens(user);

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        organizationId: user.organizationId,
      },
    };
  }

  async refreshToken(userId: string): Promise<{ accessToken: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const accessToken = this.jwtService.sign(
      {
        sub: user.id,
        org: user.organizationId,
        role: user.role,
        dept: user.departmentId,
        email: user.email,
      },
      { expiresIn: '15m' },
    );

    return { accessToken };
  }

  private async generateTokens(user: any) {
    const payload = {
      sub: user.id,
      org: user.organizationId,
      role: user.role,
      dept: user.departmentId,
      email: user.email,
    };

    const accessToken = this.jwtService.sign(payload, { expiresIn: '15m' });
    const refreshToken = this.jwtService.sign(payload, { expiresIn: '7d' });

    return { accessToken, refreshToken };
  }

  private generateSlug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  }
}
```

### Step 5: Create Auth Controller

**auth.controller.ts**
```typescript
import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto, LoginDto } from './dto';

@Controller('api/v1/auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() body: { refreshToken: string }) {
    // Decode and validate refresh token
    // Return new access token
  }
}
```

### Step 6: Create Guards and Decorators

**jwt-auth.guard.ts**
```typescript
import { Injectable, ExecutionContext } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.get<boolean>(
      'isPublic',
      context.getHandler(),
    );

    if (isPublic) {
      return true;
    }

    return super.canActivate(context);
  }
}
```

**roles.guard.ts**
```typescript
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.get<string[]>(
      'roles',
      context.getHandler(),
    );

    if (!requiredRoles) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    return requiredRoles.includes(user.role);
  }
}
```

### Step 7: Update Auth Module

**auth.module.ts**
```typescript
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { PrismaModule } from '../../common/services/prisma.module';

@Module({
  imports: [
    PrismaModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get('JWT_SECRET'),
        signOptions: { expiresIn: '15m' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [AuthService],
})
export class AuthModule {}
```

### Step 8: Add Password Field to Prisma Schema

**Update schema.prisma**
```prisma
model User {
  id             String   @id @default(dbgenerated("uuid_generate_v4()")) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  departmentId   String?  @map("department_id") @db.Uuid

  email          String   @unique
  password       String?  // Add this field
  fullName       String?  @map("full_name")
  role           String   // 'admin', 'agent', 'viewer'

  // ... rest of fields
}
```

### Step 9: Environment Variables

Add to `.env`:
```bash
JWT_SECRET=your-secret-key-minimum-32-characters
JWT_REFRESH_SECRET=your-refresh-secret-key
```

### Step 10: Integration with App Module

Update `app.module.ts`:
```typescript
@Module({
  imports: [
    // ... other imports
    AuthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,  // Apply JWT guard globally
    },
  ],
})
export class AppModule {}
```

## TODO Checklist

- [ ] Add password field to User model in Prisma schema
- [ ] Run `npx prisma migrate dev --name add-user-password`
- [ ] Create auth module structure
- [ ] Implement DTOs with validation
- [ ] Implement JwtStrategy with Passport
- [ ] Implement AuthService (register, login, refresh)
- [ ] Implement AuthController
- [ ] Create JwtAuthGuard
- [ ] Create RolesGuard
- [ ] Create @CurrentUser() decorator
- [ ] Create @Roles() decorator
- [ ] Add JWT_SECRET to environment
- [ ] Import AuthModule in AppModule
- [ ] Apply JwtAuthGuard globally
- [ ] Add @Public() decorator for public routes
- [ ] Write unit tests for AuthService
- [ ] Write e2e tests for auth endpoints
- [ ] Test token refresh flow
- [ ] Test role-based access
- [ ] Document API endpoints in Swagger

## Success Criteria

- [ ] User can register with email + password
- [ ] User can login and receive JWT tokens
- [ ] Access token expires after 15 minutes
- [ ] Refresh token can generate new access token
- [ ] JWT includes organizationId, role, userId
- [ ] Protected routes require valid JWT
- [ ] Invalid tokens return 401 Unauthorized
- [ ] Passwords are hashed with bcrypt
- [ ] No passwords appear in logs
- [ ] Role-based access control enforced
- [ ] Unit test coverage > 80%
- [ ] E2E tests pass

## Risk Assessment

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| Token leakage | High | Medium | Short expiration, HTTPS only, httpOnly cookies |
| Brute force attacks | Medium | High | Rate limiting, account lockout after 5 attempts |
| JWT secret exposure | Critical | Low | Environment variables, rotation policy |
| Password storage | High | Low | bcrypt with 10+ rounds, salted |

## Security Considerations

1. **Token Storage**: Use httpOnly cookies or secure localStorage
2. **HTTPS Only**: Enforce HTTPS in production
3. **Rate Limiting**: Apply throttle guard on auth endpoints
4. **Password Policy**: Minimum 8 chars, uppercase, lowercase, number
5. **Token Expiration**: Short-lived access tokens (15min)
6. **Refresh Token Rotation**: Invalidate old refresh tokens
7. **Audit Logging**: Log all authentication attempts
8. **CORS**: Configure allowed origins
9. **CSRF Protection**: Use CSRF tokens for cookie-based auth
10. **Account Lockout**: Lock after 5 failed attempts

## Next Steps

- Phase 02: User Management (CRUD operations, profile management)
- Phase 03: Department Management
- Phase 04: Knowledge Base Schema
- Phase 05: SLA Policies
- Phase 06: Testing

---

## Code Review Completed

**Date:** 2026-05-13
**Review Report:** [/Users/thuclesy/chatbot-saas/plans/reports/code-review-phase-01-authentication.md](../reports/code-review-phase-01-authentication.md)
**Rating:** 7/10
**Status:** Review Complete - Critical fixes required before Phase 02

### Critical Issues Identified
1. SQL injection vulnerability in TenantContextMiddleware
2. Weak placeholder JWT secrets in .env
3. Missing refresh token strategy implementation
4. RolesGuard lacks null safety checks
5. No rate limiting on auth endpoints
6. Zero test coverage (0%)

### Action Required
- Fix all critical security issues
- Implement comprehensive test suite (target 80% coverage)
- Run database migration
- Add missing features (password change, account lockout)

### Blockers for Phase 02
- MUST fix SQL injection
- MUST replace weak JWT secrets
- MUST add rate limiting
- MUST write tests
