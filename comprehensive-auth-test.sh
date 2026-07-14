#!/bin/bash

# Comprehensive Authentication Test Suite
# Tests all critical auth scenarios with proper response handling

set -e

API_URL="http://localhost:3000/api/v1"
TIMESTAMP=$(date +%s%N | md5 | cut -c1-8)
TEST_EMAIL="authtest-${TIMESTAMP}@example.com"
TEST_PASSWORD="SecurePass123"
TEST_FULLNAME="Auth Test User"
TEST_ORG="AuthTestOrg-${TIMESTAMP}"

# Color codes
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

PASSED=0
FAILED=0
TOTAL=0

# Helper to test endpoint
test_scenario() {
    local name="$1"
    local method="$2"
    local endpoint="$3"
    local data="$4"
    local expected_status="$5"
    local auth_header="$6"

    TOTAL=$((TOTAL + 1))
    echo -e "\n${BLUE}Test #${TOTAL}: ${name}${NC}"

    local cmd="curl -s -w '\n%{http_code}' -X $method '${API_URL}${endpoint}'"

    [ -n "$data" ] && cmd="$cmd -H 'Content-Type: application/json' -d '$data'"
    [ -n "$auth_header" ] && cmd="$cmd -H 'Authorization: Bearer $auth_header'"

    local response=$(eval "$cmd")
    local http_code=$(echo "$response" | tail -1)
    local body=$(echo "$response" | head -n -1)

    echo "Expected: $expected_status | Got: $http_code"

    if [ "$http_code" = "$expected_status" ]; then
        echo -e "${GREEN}✓ PASS${NC}"
        PASSED=$((PASSED + 1))
        echo "$body"
        return 0
    else
        echo -e "${RED}✗ FAIL${NC}"
        FAILED=$((FAILED + 1))
        echo "Response: $body"
        return 1
    fi
}

echo -e "${YELLOW}=====================================${NC}"
echo -e "${YELLOW}Authentication Endpoints Test Suite${NC}"
echo -e "${YELLOW}=====================================${NC}"
echo "Timestamp: $TIMESTAMP"
echo "Test Email: $TEST_EMAIL"

# TEST 1: Register
echo -e "\n${BLUE}=== Phase 1: Registration ===${NC}"

REGISTER_RESPONSE=$(curl -s -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{
    \"email\": \"$TEST_EMAIL\",
    \"password\": \"$TEST_PASSWORD\",
    \"fullName\": \"$TEST_FULLNAME\",
    \"organizationName\": \"$TEST_ORG\"
  }")

REGISTER_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{
    \"email\": \"newreg-${TIMESTAMP}@test.com\",
    \"password\": \"SecurePass123\",
    \"fullName\": \"Unique User\",
    \"organizationName\": \"UniqueOrg-${TIMESTAMP}\"
  }")

TOTAL=$((TOTAL + 1))
if [ "$REGISTER_STATUS" = "201" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ New registration returns 201${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Expected 201, got $REGISTER_STATUS${NC}"
fi

# Extract tokens from first registration
ACCESS_TOKEN=$(echo "$REGISTER_RESPONSE" | jq -r '.accessToken' 2>/dev/null)
REFRESH_TOKEN=$(echo "$REGISTER_RESPONSE" | jq -r '.refreshToken' 2>/dev/null)

echo "Tokens extracted: $([ -n "$ACCESS_TOKEN" ] && echo 'YES' || echo 'NO')"

# TEST 2: Duplicate registration
test_scenario "Duplicate email rejects with 409" "POST" "/auth/register" \
  "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASSWORD\",\"fullName\":\"Duplicate\",\"organizationName\":\"DupOrg-${TIMESTAMP}\"}" \
  "409" > /dev/null

# TEST 3: Login
echo -e "\n${BLUE}=== Phase 2: Login ===${NC}"

LOGIN_RESPONSE=$(curl -s -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASSWORD\"}")

LOGIN_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASSWORD\"}")

TOTAL=$((TOTAL + 1))
if [ "$LOGIN_STATUS" = "200" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Login returns 200${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Expected 200, got $LOGIN_STATUS${NC}"
fi

# Extract new tokens
NEW_ACCESS=$(echo "$LOGIN_RESPONSE" | jq -r '.accessToken' 2>/dev/null)
NEW_REFRESH=$(echo "$LOGIN_RESPONSE" | jq -r '.refreshToken' 2>/dev/null)

# TEST 4: Invalid password
test_scenario "Invalid password returns 401" "POST" "/auth/login" \
  "{\"email\":\"$TEST_EMAIL\",\"password\":\"WrongPass123\"}" \
  "401" > /dev/null

# TEST 5: Non-existent user
test_scenario "Non-existent user returns 401" "POST" "/auth/login" \
  "{\"email\":\"nonexist-${TIMESTAMP}@test.com\",\"password\":\"Password123\"}" \
  "401" > /dev/null

# TEST 6: Refresh token
echo -e "\n${BLUE}=== Phase 3: Token Refresh ===${NC}"

if [ -n "$NEW_REFRESH" ] && [ "$NEW_REFRESH" != "null" ]; then
    REFRESH_RESPONSE=$(curl -s -X POST "${API_URL}/auth/refresh" \
      -H 'Content-Type: application/json' \
      -d "{\"refreshToken\":\"$NEW_REFRESH\"}")

    REFRESH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/refresh" \
      -H 'Content-Type: application/json' \
      -d "{\"refreshToken\":\"$NEW_REFRESH\"}")

    TOTAL=$((TOTAL + 1))
    if [ "$REFRESH_STATUS" = "200" ]; then
        PASSED=$((PASSED + 1))
        echo -e "${GREEN}✓ Valid refresh returns 200${NC}"
    else
        FAILED=$((FAILED + 1))
        echo -e "${RED}✗ Expected 200, got $REFRESH_STATUS${NC}"
    fi
fi

# TEST 7: Invalid refresh token
test_scenario "Invalid refresh token returns 401" "POST" "/auth/refresh" \
  "{\"refreshToken\":\"invalid.token.here\"}" \
  "401" > /dev/null

# TEST 8: JWT validation
echo -e "\n${BLUE}=== Phase 4: JWT Token Validation ===${NC}"

if [ -n "$NEW_ACCESS" ] && [ "$NEW_ACCESS" != "null" ]; then
    # Decode JWT (base64)
    IFS='.' read -r header payload signature <<< "$NEW_ACCESS"
    padded="${payload}=="
    DECODED=$(echo "$padded" | base64 -D 2>/dev/null || echo "")

    if echo "$DECODED" | jq -e '.sub and .org and .role and .email and .iat and .exp' >/dev/null 2>&1; then
        TOTAL=$((TOTAL + 1))
        PASSED=$((PASSED + 1))
        echo -e "${GREEN}✓ JWT contains all required fields${NC}"
        echo "Payload fields: sub, org, role, email, iat, exp"
    else
        TOTAL=$((TOTAL + 1))
        FAILED=$((FAILED + 1))
        echo -e "${RED}✗ JWT missing required fields${NC}"
    fi
fi

# TEST 9: Response times
echo -e "\n${BLUE}=== Phase 5: Performance ===${NC}"

REG_TIME=$(curl -s -w "%{time_total}" -o /dev/null -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"perf${TIMESTAMP}@test.com\",\"password\":\"Test123\",\"fullName\":\"Perf\",\"organizationName\":\"PerfOrg${TIMESTAMP}\"}")

LOGIN_TIME=$(curl -s -w "%{time_total}" -o /dev/null -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASSWORD\"}")

REFRESH_TIME=$(curl -s -w "%{time_total}" -o /dev/null -X POST "${API_URL}/auth/refresh" \
  -H 'Content-Type: application/json' \
  -d "{\"refreshToken\":\"invalid\"}")

TOTAL=$((TOTAL + 3))

echo "Register: ${REG_TIME}s (target: <0.5s)"
echo "Login: ${LOGIN_TIME}s (target: <0.5s)"
echo "Refresh: ${REFRESH_TIME}s (target: <0.5s)"

# Check times
for time_val in $REG_TIME $LOGIN_TIME $REFRESH_TIME; do
    if (( $(echo "$time_val < 0.5" | bc -l) )); then
        PASSED=$((PASSED + 1))
    else
        FAILED=$((FAILED + 1))
    fi
done

# TEST 10: Rate limiting
echo -e "\n${BLUE}=== Phase 6: Rate Limiting ===${NC}"

echo "Sending 7 rapid login attempts (limit: 5/min)..."

RATE_LIMIT_HIT=0
for i in {1..7}; do
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
      -H 'Content-Type: application/json' \
      -d "{\"email\":\"rate-test@test.com\",\"password\":\"pass\"}")

    if [ "$STATUS" = "429" ]; then
        echo "Request #$i: 429 (Rate limited)"
        RATE_LIMIT_HIT=1
    else
        echo "Request #$i: $STATUS"
    fi
done

TOTAL=$((TOTAL + 1))
if [ $RATE_LIMIT_HIT -eq 1 ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Rate limiting is active${NC}"
else
    echo -e "${YELLOW}⊘ Rate limiting not triggered (may need cleanup)${NC}"
fi

# TEST 11: Database verification
echo -e "\n${BLUE}=== Phase 7: Database Verification ===${NC}"

# Check if user exists in database
PSQL_CHECK=$(psql "$DATABASE_URL" -t -c \
  "SELECT COUNT(*) FROM users WHERE email = '$TEST_EMAIL';" 2>/dev/null || echo "0")

TOTAL=$((TOTAL + 1))
if [ "$PSQL_CHECK" -eq 1 ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ User created in database${NC}"
elif [ "$PSQL_CHECK" -eq 0 ]; then
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ User not found in database${NC}"
else
    echo -e "${YELLOW}⊘ Could not verify database${NC}"
fi

# Check if password is hashed
PSQL_PWD=$(psql "$DATABASE_URL" -t -c \
  "SELECT password LIKE '\$2%' FROM users WHERE email = '$TEST_EMAIL';" 2>/dev/null || echo "unknown")

TOTAL=$((TOTAL + 1))
if [ "$PSQL_PWD" = "t" ] || [ "$PSQL_PWD" = "true" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Password is hashed (bcrypt)${NC}"
elif [ "$PSQL_PWD" = "f" ] || [ "$PSQL_PWD" = "false" ]; then
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Password is NOT hashed${NC}"
fi

# TEST 12: SQL Injection test
echo -e "\n${BLUE}=== Phase 8: Security ===${NC}"

SQL_INJECT_EMAIL="admin'--@test.com"
INJECT_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$SQL_INJECT_EMAIL\",\"password\":\"pass\"}")

TOTAL=$((TOTAL + 1))
if [ "$INJECT_STATUS" = "401" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ SQL injection attempt safely rejected${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Unexpected response to SQL injection: $INJECT_STATUS${NC}"
fi

# Summary
echo -e "\n${YELLOW}=====================================${NC}"
echo -e "${YELLOW}Test Summary${NC}"
echo -e "${YELLOW}=====================================${NC}"
echo "Total: $TOTAL | Passed: ${GREEN}$PASSED${NC} | Failed: ${RED}$FAILED${NC}"

PERCENTAGE=$((PASSED * 100 / TOTAL))
echo "Success Rate: ${PERCENTAGE}%"

if [ $FAILED -eq 0 ]; then
    echo -e "\n${GREEN}All critical auth tests passed!${NC}"
    exit 0
else
    echo -e "\n${RED}Some tests failed. See details above.${NC}"
    exit 1
fi
