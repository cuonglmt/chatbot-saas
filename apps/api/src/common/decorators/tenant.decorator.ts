import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Get current organization ID from request context
 *
 * Usage:
 * @Get()
 * async findAll(@CurrentOrganization() orgId: string) {
 *   // orgId is already validated by TenantContextMiddleware
 * }
 */
export const CurrentOrganization = createParamDecorator((data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  // Prefer the organizationId from the JWT payload VERIFIED by passport (req.user),
  // falling back to the value set by TenantContextMiddleware (used by webhook/service routes
  // that have no authenticated user). This avoids trusting an unverified decoded JWT.
  return request.user?.organizationId ?? request['organizationId'];
});

/**
 * Get current department ID from request context
 *
 * Usage:
 * @Get()
 * async findAll(@CurrentDepartment() deptId: string) {
 *   // deptId is already validated by TenantContextMiddleware
 * }
 */
export const CurrentDepartment = createParamDecorator((data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  return request['departmentId'];
});

/**
 * Get full tenant context (org + dept)
 *
 * Usage:
 * @Get()
 * async findAll(@TenantContext() context: { orgId: string; deptId?: string }) {
 *   // Access context.orgId and context.deptId
 * }
 */
export const TenantContext = createParamDecorator((data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  return {
    orgId: request['organizationId'],
    deptId: request['departmentId'],
  };
});
