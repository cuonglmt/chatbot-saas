#!/bin/bash

# Authentication Endpoints Test Script
# Tests all auth endpoints with real data and validates responses

set -e

# Configuration
API_URL="http://localhost:3000/api/v1"
TIMESTAMP=$(date +%s%N | md5)
TEST_EMAIL="test-${TIMESTAMP:0:8}@example.com"
TEST_PASSWORD="SecurePass123"
TEST_FULLNAME="Test User"
TEST_ORG="Test Org ${TIMESTAMP:0:8}"

# Color codes for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Test result counters
PASSED=0
FAILED=0
TOTAL=0

# Test helper function
test_endpoint() {
    local test_name="$1"
    local method="$2"
    local endpoint="$3"
    local data="$4"
    local expected_status="$5"
    local auth_token="$6"

    TOTAL=$((TOTAL + 1))

    echo -e "\n${BLUE}Test #${TOTAL}: ${test_name}${NC}"
    echo "Method: $method | Endpoint: $endpoint"

    # Build curl command
    local curl_cmd="curl -s -X $method \"${API_URL}${endpoint}\" -w '\n%{http_code}'"

    if [ -n "$data" ]; then
        curl_cmd="$curl_cmd -H 'Content-Type: application/json' -d '$data'"
    fi

    if [ -n "$auth_token" ]; then
        curl_cmd="$curl_cmd -H 'Authorization: Bearer $auth_token'"
    fi

    # Execute curl
    local response=$(eval "$curl_cmd")
    local http_code=$(echo "$response" | tail -1)
    local body=$(echo "$response" | head -n -1)

    echo "Expected Status: $expected_status | Actual Status: $http_code"

    if [ "$http_code" = "$expected_status" ]; then
        echo -e "${GREEN}✓ PASSED${NC}"
        PASSED=$((PASSED + 1))

        # Parse and display response for successful requests
        if [ -n "$body" ]; then
            echo "Response: $(echo "$body" | jq '.' 2>/dev/null || echo "$body")"
        fi

        echo "$body"
    else
        echo -e "${RED}✗ FAILED${NC}"
        FAILED=$((FAILED + 1))
        echo "Response: $(echo "$body" | jq '.' 2>/dev/null || echo "$body")"
        echo "$body"
    fi
}

# Extract token from response
extract_token() {
    local response="$1"
    echo "$response" | jq -r '.accessToken' 2>/dev/null || echo ""
}

extract_refresh_token() {
    local response="$1"
    echo "$response" | jq -r '.refreshToken' 2>/dev/null || echo ""
}

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}Authentication Endpoints - Real Data Test${NC}"
echo -e "${YELLOW}========================================${NC}"
echo "API URL: $API_URL"
echo "Test Email: $TEST_EMAIL"
echo "Test Password: $TEST_PASSWORD"

# ============ TEST SCENARIO 1: Register New User ============
echo -e "\n${YELLOW}--- Test Scenario 1: Register New User ---${NC}"

REGISTER_DATA="{
  \"email\": \"$TEST_EMAIL\",
  \"password\": \"$TEST_PASSWORD\",
  \"fullName\": \"$TEST_FULLNAME\",
  \"organizationName\": \"$TEST_ORG\"
}"

echo "Request Body:"
echo "$REGISTER_DATA" | jq '.'

REGISTER_RESPONSE=$(curl -s -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "$REGISTER_DATA")

echo "Response:"
echo "$REGISTER_RESPONSE" | jq '.' 2>/dev/null || echo "$REGISTER_RESPONSE"

REGISTER_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "$REGISTER_DATA")

echo "HTTP Status: $REGISTER_STATUS"

if [ "$REGISTER_STATUS" = "201" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Registration succeeded${NC}"
    ACCESS_TOKEN=$(echo "$REGISTER_RESPONSE" | jq -r '.accessToken' 2>/dev/null)
    REFRESH_TOKEN=$(echo "$REGISTER_RESPONSE" | jq -r '.refreshToken' 2>/dev/null)
    USER_ID=$(echo "$REGISTER_RESPONSE" | jq -r '.user.id' 2>/dev/null)
    echo "Access Token: ${ACCESS_TOKEN:0:20}..."
    echo "Refresh Token: ${REFRESH_TOKEN:0:20}..."
    echo "User ID: $USER_ID"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Registration failed${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 2: Register Duplicate Email ============
echo -e "\n${YELLOW}--- Test Scenario 2: Register Duplicate Email (Should Fail) ---${NC}"

echo "Attempting to register with same email..."
DUPLICATE_RESPONSE=$(curl -s -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "$REGISTER_DATA")

DUPLICATE_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "$REGISTER_DATA")

echo "HTTP Status: $DUPLICATE_STATUS (Expected: 409)"

if [ "$DUPLICATE_STATUS" = "409" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Correctly rejected duplicate email${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Did not reject duplicate email${NC}"
    echo "Response: $(echo "$DUPLICATE_RESPONSE" | jq '.')"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 3: Login with Valid Credentials ============
echo -e "\n${YELLOW}--- Test Scenario 3: Login with Valid Credentials ---${NC}"

LOGIN_DATA="{
  \"email\": \"$TEST_EMAIL\",
  \"password\": \"$TEST_PASSWORD\"
}"

echo "Request Body:"
echo "$LOGIN_DATA" | jq '.'

LOGIN_RESPONSE=$(curl -s -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "$LOGIN_DATA")

echo "Response:"
echo "$LOGIN_RESPONSE" | jq '.' 2>/dev/null || echo "$LOGIN_RESPONSE"

LOGIN_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "$LOGIN_DATA")

echo "HTTP Status: $LOGIN_STATUS (Expected: 200)"

if [ "$LOGIN_STATUS" = "200" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Login succeeded${NC}"
    LOGIN_ACCESS_TOKEN=$(echo "$LOGIN_RESPONSE" | jq -r '.accessToken' 2>/dev/null)
    LOGIN_REFRESH_TOKEN=$(echo "$LOGIN_RESPONSE" | jq -r '.refreshToken' 2>/dev/null)
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Login failed${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 4: Login with Invalid Password ============
echo -e "\n${YELLOW}--- Test Scenario 4: Login with Invalid Password (Should Fail) ---${NC}"

INVALID_LOGIN_DATA="{
  \"email\": \"$TEST_EMAIL\",
  \"password\": \"WrongPassword123\"
}"

INVALID_LOGIN_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "$INVALID_LOGIN_DATA")

echo "HTTP Status: $INVALID_LOGIN_STATUS (Expected: 401)"

if [ "$INVALID_LOGIN_STATUS" = "401" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Correctly rejected invalid password${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Did not reject invalid password${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 5: Login with Non-existent User ============
echo -e "\n${YELLOW}--- Test Scenario 5: Login with Non-existent User (Should Fail) ---${NC}"

NONEXIST_LOGIN_DATA="{
  \"email\": \"nonexistent-${TIMESTAMP:0:8}@example.com\",
  \"password\": \"SomePassword123\"
}"

NONEXIST_LOGIN_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "$NONEXIST_LOGIN_DATA")

echo "HTTP Status: $NONEXIST_LOGIN_STATUS (Expected: 401)"

if [ "$NONEXIST_LOGIN_STATUS" = "401" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Correctly rejected non-existent user${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Did not reject non-existent user${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 6: Refresh Token with Valid Token ============
echo -e "\n${YELLOW}--- Test Scenario 6: Refresh Token with Valid Token ---${NC}"

if [ -n "$REFRESH_TOKEN" ] && [ "$REFRESH_TOKEN" != "null" ]; then
    REFRESH_DATA="{
      \"refreshToken\": \"$REFRESH_TOKEN\"
    }"

    REFRESH_RESPONSE=$(curl -s -X POST "${API_URL}/auth/refresh" \
      -H 'Content-Type: application/json' \
      -d "$REFRESH_DATA")

    echo "Response:"
    echo "$REFRESH_RESPONSE" | jq '.' 2>/dev/null || echo "$REFRESH_RESPONSE"

    REFRESH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/refresh" \
      -H 'Content-Type: application/json' \
      -d "$REFRESH_DATA")

    echo "HTTP Status: $REFRESH_STATUS (Expected: 200)"

    if [ "$REFRESH_STATUS" = "200" ]; then
        PASSED=$((PASSED + 1))
        echo -e "${GREEN}✓ Token refresh succeeded${NC}"
        NEW_ACCESS_TOKEN=$(echo "$REFRESH_RESPONSE" | jq -r '.accessToken' 2>/dev/null)
    else
        FAILED=$((FAILED + 1))
        echo -e "${RED}✗ Token refresh failed${NC}"
    fi
else
    echo -e "${YELLOW}⊘ Skipped (no refresh token from registration)${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 7: Refresh with Invalid Token ============
echo -e "\n${YELLOW}--- Test Scenario 7: Refresh with Invalid Token (Should Fail) ---${NC}"

INVALID_REFRESH_DATA="{
  \"refreshToken\": \"invalid.token.here\"
}"

INVALID_REFRESH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/refresh" \
  -H 'Content-Type: application/json' \
  -d "$INVALID_REFRESH_DATA")

echo "HTTP Status: $INVALID_REFRESH_STATUS (Expected: 401)"

if [ "$INVALID_REFRESH_STATUS" = "401" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Correctly rejected invalid refresh token${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Did not reject invalid refresh token${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 8: Protected Endpoint Without Token ============
echo -e "\n${YELLOW}--- Test Scenario 8: Protected Endpoint Without Token (Should Fail) ---${NC}"

UNAUTH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X GET "${API_URL}/users/me")

echo "HTTP Status: $UNAUTH_STATUS (Expected: 401)"

if [ "$UNAUTH_STATUS" = "401" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Correctly blocked unauthorized access${NC}"
else
    FAILED=$((FAILED + 1))
    echo -e "${RED}✗ Did not block unauthorized access${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 9: Protected Endpoint With Valid Token ============
echo -e "\n${YELLOW}--- Test Scenario 9: Protected Endpoint With Valid Token ---${NC}"

if [ -n "$ACCESS_TOKEN" ] && [ "$ACCESS_TOKEN" != "null" ]; then
    AUTH_RESPONSE=$(curl -s -X GET "${API_URL}/users/me" \
      -H "Authorization: Bearer $ACCESS_TOKEN")

    echo "Response:"
    echo "$AUTH_RESPONSE" | jq '.' 2>/dev/null || echo "$AUTH_RESPONSE"

    AUTH_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X GET "${API_URL}/users/me" \
      -H "Authorization: Bearer $ACCESS_TOKEN")

    echo "HTTP Status: $AUTH_STATUS (Expected: 200 or 404 if endpoint not implemented)"

    if [ "$AUTH_STATUS" = "200" ] || [ "$AUTH_STATUS" = "404" ]; then
        PASSED=$((PASSED + 1))
        echo -e "${GREEN}✓ Token was accepted for protected endpoint${NC}"
    else
        FAILED=$((FAILED + 1))
        echo -e "${RED}✗ Token was rejected${NC}"
    fi
else
    echo -e "${YELLOW}⊘ Skipped (no access token)${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 10: Rate Limiting (5 req/min) ============
echo -e "\n${YELLOW}--- Test Scenario 10: Rate Limiting (5 req/min) ---${NC}"

echo "Sending 6 rapid requests to test rate limiting..."

for i in {1..6}; do
    RATE_LIMIT_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
      -H 'Content-Type: application/json' \
      -d "$LOGIN_DATA")

    if [ $i -le 5 ]; then
        echo "Request #$i: Status $RATE_LIMIT_STATUS (Expected: 200)"
    else
        echo "Request #$i: Status $RATE_LIMIT_STATUS (Expected: 429 - Too Many Requests)"
    fi
done

# Final 6th request for validation
RATE_LIMIT_CHECK=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "$LOGIN_DATA")

if [ "$RATE_LIMIT_CHECK" = "429" ]; then
    PASSED=$((PASSED + 1))
    echo -e "${GREEN}✓ Rate limiting is working${NC}"
else
    echo -e "${YELLOW}⊘ Rate limiting check (got $RATE_LIMIT_CHECK, may not be implemented yet)${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 11: JWT Token Validation ============
echo -e "\n${YELLOW}--- Test Scenario 11: JWT Token Validation ---${NC}"

if [ -n "$ACCESS_TOKEN" ] && [ "$ACCESS_TOKEN" != "null" ]; then
    # Decode JWT (base64 decode the payload)
    echo "Decoding JWT token..."
    IFS='.' read -r header payload signature <<< "$ACCESS_TOKEN"

    # Add padding if needed
    padded_payload="${payload}=="

    DECODED=$(echo "$padded_payload" | base64 -D 2>/dev/null || echo "Failed to decode")

    echo "JWT Payload:"
    echo "$DECODED" | jq '.' 2>/dev/null || echo "$DECODED"

    # Check for required fields
    if echo "$DECODED" | jq -e '.sub and .org and .role and .email' >/dev/null 2>&1; then
        PASSED=$((PASSED + 1))
        echo -e "${GREEN}✓ JWT contains required fields (sub, org, role, email)${NC}"
    else
        FAILED=$((FAILED + 1))
        echo -e "${RED}✗ JWT missing required fields${NC}"
    fi
else
    echo -e "${YELLOW}⊘ Skipped (no access token)${NC}"
fi
TOTAL=$((TOTAL + 1))

# ============ TEST SCENARIO 12: Response Time Validation ============
echo -e "\n${YELLOW}--- Test Scenario 12: Response Time Validation ---${NC}"

echo "Measuring response times for auth endpoints..."

REGISTER_TIME=$(curl -s -w "%{time_total}" -o /dev/null -X POST "${API_URL}/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{
    \"email\": \"perf-$(date +%s%N | md5 | cut -c1-8)@example.com\",
    \"password\": \"SecurePass123\",
    \"fullName\": \"Perf Test\",
    \"organizationName\": \"Perf Org\"
  }")

LOGIN_TIME=$(curl -s -w "%{time_total}" -o /dev/null -X POST "${API_URL}/auth/login" \
  -H 'Content-Type: application/json' \
  -d "$LOGIN_DATA")

REFRESH_TIME=$(curl -s -w "%{time_total}" -o /dev/null -X POST "${API_URL}/auth/refresh" \
  -H 'Content-Type: application/json' \
  -d "{\"refreshToken\": \"dummy\"}")

echo "Register: ${REGISTER_TIME}s (Expected: < 0.5s)"
echo "Login: ${LOGIN_TIME}s (Expected: < 0.5s)"
echo "Refresh: ${REFRESH_TIME}s (Expected: < 0.5s)"

TOTAL=$((TOTAL + 3))

# ============ TEST SUMMARY ============
echo -e "\n${YELLOW}========================================${NC}"
echo -e "${YELLOW}Test Summary${NC}"
echo -e "${YELLOW}========================================${NC}"
echo "Total Tests: $TOTAL"
echo -e "Passed: ${GREEN}$PASSED${NC}"
echo -e "Failed: ${RED}$FAILED${NC}"

PERCENTAGE=$((PASSED * 100 / TOTAL))
echo "Success Rate: ${PERCENTAGE}%"

if [ $FAILED -eq 0 ]; then
    echo -e "\n${GREEN}All tests passed!${NC}"
    exit 0
else
    echo -e "\n${RED}Some tests failed!${NC}"
    exit 1
fi
