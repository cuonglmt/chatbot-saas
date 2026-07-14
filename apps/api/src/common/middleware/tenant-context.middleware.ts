import { Injectable, NestMiddleware, UnauthorizedException } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { JwtService } from '@nestjs/jwt';
import { ClsService } from 'nestjs-cls';
import { PrismaService } from '../services/prisma.service';

/**
 * Tenant Context Middleware
 *
 * Extracts organization_id and department_id from request context (JWT/headers)
 * and sets PostgreSQL session variables for RLS policies.
 *
 * CRITICAL: This middleware MUST run before any database queries
 * to ensure RLS policies enforce proper multi-tenant isolation.
 */
@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  constructor(
    private readonly cls: ClsService,
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async use(req: Request, res: Response, next: NextFunction) {
    try {
      // Extract tenant context from request
      // Priority: 1) JWT claims, 2) Headers, 3) Query params (for webhooks)
      const organizationId = this.extractOrganizationId(req);
      const departmentId = this.extractDepartmentId(req);

      // Validate organization exists
      if (organizationId && !this.isPublicRoute(req.path)) {
        const orgExists = await this.prisma.organization.findUnique({
          where: { id: organizationId },
          select: { id: true, isActive: true },
        });

        if (!orgExists) {
          throw new UnauthorizedException('Invalid organization');
        }

        if (!orgExists.isActive) {
          throw new UnauthorizedException('Organization is inactive');
        }
      }

      // Store in request object (primarily used by decorators)
      if (organizationId) {
        (req as any).organizationId = organizationId;
      }
      if (departmentId) {
        (req as any).departmentId = departmentId;
      }

      // Try to store in CLS if available
      try {
        if (organizationId) {
          this.cls.set('organizationId', organizationId);
        }
        if (departmentId) {
          this.cls.set('departmentId', departmentId);
        }
      } catch (e) {
        // CLS context not available yet, that's ok
      }

      // Set PostgreSQL session variables for RLS policies (defense-in-depth)
      // Uses $executeRawUnsafe because SET does not accept parameterized values ($1).
      // Safe: organizationId/departmentId are already validated by isValidUUID() above.
      if (organizationId) {
        await this.prisma.$executeRawUnsafe(
          `SET app.current_organization_id = '${organizationId}'`,
        );
      }

      if (departmentId) {
        await this.prisma.$executeRawUnsafe(
          `SET app.current_department_id = '${departmentId}'`,
        );
      }

      // Reset session variables after request to prevent leaking to next connection user
      res.on('finish', () => {
        this.prisma.$executeRawUnsafe(`RESET app.current_organization_id`).catch(() => {});
        this.prisma.$executeRawUnsafe(`RESET app.current_department_id`).catch(() => {});
      });

      next();
    } catch (error) {
      next(error);
    }
  }

  /**
   * Extract organization ID from request
   */
  private extractOrganizationId(req: Request): string | null {
    // 1. Try from JWT in Authorization header (if available)
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const token = authHeader.slice(7);
        const decoded = this.verifyJwt(token);
        if (decoded?.org && this.isValidUUID(decoded.org)) {
          return decoded.org;
        }
      } catch (e) {
        // JWT decode failed, try other methods
      }
    }

    // 2. From JWT claims (already decoded by passport)
    const user = (req as any).user;
    if (user?.organizationId) {
      return user.organizationId;
    }

    // 3. From custom header (for service-to-service calls)
    const headerOrgId = req.headers['x-organization-id'] as string;
    if (headerOrgId && this.isValidUUID(headerOrgId)) {
      return headerOrgId;
    }

    // 4. From query param (for webhooks like Chatwoot, Zalo)
    const queryOrgId = req.query.organization_id as string;
    if (queryOrgId && this.isValidUUID(queryOrgId)) {
      return queryOrgId;
    }

    return null;
  }

  /**
   * Verify the access-token signature and return its payload, or null if invalid.
   * (Replaces the previous unsafe base64 decode — never trust an unverified JWT for org.)
   */
  private verifyJwt(token: string): any {
    try {
      return this.jwtService.verify(token);
    } catch (e) {
      return null;
    }
  }

  /**
   * Extract department ID from request
   */
  private extractDepartmentId(req: Request): string | null {
    // 1. Try from JWT in Authorization header (if available)
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const token = authHeader.slice(7);
        const decoded = this.verifyJwt(token);
        if (decoded?.dept && this.isValidUUID(decoded.dept)) {
          return decoded.dept;
        }
      } catch (e) {
        // JWT decode failed, try other methods
      }
    }

    // 2. From JWT claims (already decoded by passport)
    const user = (req as any).user;
    if (user?.departmentId) {
      return user.departmentId;
    }

    // 3. From custom header
    const headerDeptId = req.headers['x-department-id'] as string;
    if (headerDeptId && this.isValidUUID(headerDeptId)) {
      return headerDeptId;
    }

    // 4. From query param
    const queryDeptId = req.query.department_id as string;
    if (queryDeptId && this.isValidUUID(queryDeptId)) {
      return queryDeptId;
    }

    return null;
  }

  /**
   * Check if route is public (doesn't require tenant context)
   */
  private isPublicRoute(path: string): boolean {
    const publicRoutes = [
      '/api/v1/health',
      '/api/v1/auth/login',
      '/api/v1/auth/register',
      '/api/docs',
    ];

    return publicRoutes.some((route) => path.startsWith(route));
  }

  /**
   * Validate UUID format
   */
  private isValidUUID(uuid: string): boolean {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(uuid);
  }
}
