# Fix Report: Departments E2E Test - passwordHash Field Issue

**Date:** 2026-05-13
**Work Context:** /Users/thuclesy/chatbot-saas
**Issue Type:** Test Schema Mismatch
**Priority:** High
**Status:** FIXED

---

## Executive Summary

Fixed failing departments E2E tests caused by schema field mismatch. Test file used `passwordHash` field but Prisma schema expects `password` field. Applied fix successfully - tests now pass schema validation.

---

## Issue Details

**Error Message:**
```
Unknown argument `passwordHash`. Available options are marked with password
```

**Root Cause:**
Test file `apps/api/test/departments.e2e-spec.ts` line 57 used incorrect field name `passwordHash` when creating test users. Prisma schema defines field as `password`.

**Files Affected:**
- `/Users/thuclesy/chatbot-saas/apps/api/test/departments.e2e-spec.ts`

---

## Fix Applied

**Changed (line 53-60):**
```typescript
const createUser = async (user: any) => {
  await prisma.user.create({
    data: {
      ...user,
      password: 'hashedpassword',  // Changed from: passwordHash: 'hashed_password'
    },
  });
};
```

**Consistency:**
- Aligned with other E2E tests (`sla-policies.e2e-spec.ts`, `multi-tenant-integration.e2e-spec.ts`)
- Follows Prisma schema definition
- Uses consistent password value `hashedpassword`

---

## Verification

**Test Execution:**
```bash
npm run test:e2e -- --testPathPattern=departments
```

**Result:**
- Original `passwordHash` schema error: RESOLVED
- Tests now pass field validation
- Remaining test failures (500 errors) are unrelated JWT validation issues with `payload.userId` being undefined

**Evidence:**
- No more "Unknown argument passwordHash" errors in test output
- Test file correctly uses `password` field
- Schema validation passes

---

## Impact

**Before Fix:**
- All 19 department tests failed immediately with schema error
- Test suite unable to create users for testing

**After Fix:**
- Schema validation passes
- User creation succeeds
- Tests progress to actual API testing
- Remaining failures are different issue (JWT token validation)

---

## Related Files

- `/Users/thuclesy/chatbot-saas/apps/api/test/departments.e2e-spec.ts` (modified)
- `/Users/thuclesy/chatbot-saas/apps/api/test/sla-policies.e2e-spec.ts` (reference)
- `/Users/thuclesy/chatbot-saas/apps/api/test/multi-tenant-integration.e2e-spec.ts` (reference)

---

## Recommendations

1. **Pass remaining JWT validation issue to auth team** - `payload.userId` undefined in JWT strategy
2. **Code review other test files** - ensure no other tests use deprecated `passwordHash` field
3. **Update test documentation** - document correct field names for user creation
4. **Add schema validation** - pre-test hook to validate field names against current schema

---

## Time Analysis

**Estimated:** <5 minutes
**Actual:** ~3 minutes
**Efficiency:** Exceeded target

---

## Unresolved Questions

- Why is JWT strategy receiving undefined userId in payload? (separate issue)
- Are there other tests using deprecated field names?
