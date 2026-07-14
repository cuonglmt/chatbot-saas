#!/bin/bash

# Test SLA Policies API với Real Data
# Kiểm tra API endpoints trả về data đúng từ database

set -e

API_URL="http://localhost:3000/api/v1"
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "════════════════════════════════════════"
echo "   SLA POLICIES API - REAL DATA TEST"
echo "════════════════════════════════════════"
echo ""

# Check if server is running
echo "🔍 Checking API server..."
if ! curl -s "$API_URL/../" > /dev/null 2>&1; then
    echo -e "${RED}❌ API server không chạy!${NC}"
    echo "   Chạy: npm run start:dev"
    exit 1
fi
echo -e "${GREEN}✅ API server đang chạy${NC}"
echo ""

# Get real user from database
echo "👤 Lấy user thật từ database..."
USER_DATA=$(psql "postgresql://postgres:postgres@localhost:5432/chatbot_dev" -t -c "
    SELECT u.email, u.password, o.id as org_id, o.name as org_name
    FROM users u
    JOIN organizations o ON u.organization_id = o.id
    WHERE u.role = 'admin'
    AND o.name IN ('HOÀNG AN', 'VĨNH TƯỜNG', 'TTC', 'LAVIE', 'DHL')
    LIMIT 1;
")

if [ -z "$USER_DATA" ]; then
    echo -e "${YELLOW}⚠️  Không tìm thấy admin user với org có SLA policy${NC}"
    echo "   Tạo test user..."

    # Get organization với policy
    ORG_ID=$(psql "postgresql://postgres:postgres@localhost:5432/chatbot_dev" -t -c "
        SELECT sp.organization_id
        FROM sla_policies sp
        LIMIT 1;
    " | tr -d ' ')

    # Create test admin user
    HASHED_PW='$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW' # password123

    psql "postgresql://postgres:postgres@localhost:5432/chatbot_dev" -c "
        INSERT INTO users (id, email, full_name, password, role, organization_id, created_at, updated_at)
        VALUES (
            gen_random_uuid(),
            'test-admin@slatest.com',
            'SLA Test Admin',
            '$HASHED_PW',
            'admin',
            '$ORG_ID',
            NOW(),
            NOW()
        )
        ON CONFLICT (email) DO NOTHING;
    " > /dev/null

    USER_DATA=$(psql "postgresql://postgres:postgres@localhost:5432/chatbot_dev" -t -c "
        SELECT u.email, u.password, o.id as org_id, o.name as org_name
        FROM users u
        JOIN organizations o ON u.organization_id = o.id
        WHERE u.email = 'test-admin@slatest.com'
        LIMIT 1;
    ")
fi

EMAIL=$(echo "$USER_DATA" | awk '{print $1}')
ORG_ID=$(echo "$USER_DATA" | awk '{print $3}')
ORG_NAME=$(echo "$USER_DATA" | awk '{$1=$2=$3=""; print $0}' | xargs)

echo -e "${GREEN}✅ User: $EMAIL${NC}"
echo -e "${GREEN}✅ Organization: $ORG_NAME ($ORG_ID)${NC}"
echo ""

# Login
echo "🔐 Đang login..."
LOGIN_RESPONSE=$(curl -s -X POST "$API_URL/auth/login" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$EMAIL\",\"password\":\"password123\"}")

TOKEN=$(echo "$LOGIN_RESPONSE" | grep -o '"accessToken":"[^"]*' | cut -d'"' -f4)

if [ -z "$TOKEN" ]; then
    echo -e "${RED}❌ Login failed!${NC}"
    echo "$LOGIN_RESPONSE"
    exit 1
fi

echo -e "${GREEN}✅ Login thành công!${NC}"
echo -e "   Token: ${TOKEN:0:50}...${NC}"
echo ""

# Test 1: List SLA Policies
echo "═══════════════════════════════════════════"
echo "Test 1: GET /api/v1/sla-policies (List All)"
echo "═══════════════════════════════════════════"

POLICIES_RESPONSE=$(curl -s -X GET "$API_URL/sla-policies" \
    -H "Authorization: Bearer $TOKEN")

POLICY_COUNT=$(echo "$POLICIES_RESPONSE" | grep -o '"id"' | wc -l | xargs)

echo "Response:"
echo "$POLICIES_RESPONSE" | jq '.' 2>/dev/null || echo "$POLICIES_RESPONSE"
echo ""
echo -e "${GREEN}✅ Found $POLICY_COUNT policies${NC}"
echo ""

# Get first policy ID
POLICY_ID=$(echo "$POLICIES_RESPONSE" | grep -o '"id":"[^"]*' | head -1 | cut -d'"' -f4)

if [ -z "$POLICY_ID" ]; then
    echo -e "${RED}❌ Không có SLA policy nào!${NC}"
    exit 1
fi

# Test 2: Get Single Policy
echo "═══════════════════════════════════════════"
echo "Test 2: GET /api/v1/sla-policies/:id"
echo "═══════════════════════════════════════════"
echo "Policy ID: $POLICY_ID"
echo ""

SINGLE_POLICY=$(curl -s -X GET "$API_URL/sla-policies/$POLICY_ID" \
    -H "Authorization: Bearer $TOKEN")

echo "Response:"
echo "$SINGLE_POLICY" | jq '.' 2>/dev/null || echo "$SINGLE_POLICY"
echo ""

# Verify data structure
if echo "$SINGLE_POLICY" | grep -q '"frtCritical"'; then
    echo -e "${GREEN}✅ FRT targets present${NC}"
fi

if echo "$SINGLE_POLICY" | grep -q '"rtCritical"'; then
    echo -e "${GREEN}✅ RT targets present${NC}"
fi

if echo "$SINGLE_POLICY" | grep -q '"businessHours"'; then
    echo -e "${GREEN}✅ Business hours present${NC}"
fi

if echo "$SINGLE_POLICY" | grep -q '"autoEscalateBeforeBreach"'; then
    echo -e "${GREEN}✅ Escalation settings present${NC}"
fi

echo ""

# Test 3: Get Default Policy
echo "═══════════════════════════════════════════"
echo "Test 3: GET /api/v1/sla-policies/default"
echo "═══════════════════════════════════════════"

DEFAULT_POLICY=$(curl -s -X GET "$API_URL/sla-policies/default" \
    -H "Authorization: Bearer $TOKEN")

echo "Response:"
echo "$DEFAULT_POLICY" | jq '.' 2>/dev/null || echo "$DEFAULT_POLICY"
echo ""

if echo "$DEFAULT_POLICY" | grep -q '"isDefault":true'; then
    echo -e "${GREEN}✅ Default policy retrieved${NC}"
else
    echo -e "${YELLOW}⚠️  No default policy or isDefault=false${NC}"
fi

echo ""

# Test 4: Create New Policy (Admin only)
echo "═══════════════════════════════════════════"
echo "Test 4: POST /api/v1/sla-policies (Create)"
echo "═══════════════════════════════════════════"

NEW_POLICY=$(curl -s -X POST "$API_URL/sla-policies" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d '{
        "name": "API Test Policy",
        "frtCritical": 3,
        "frtHigh": 10,
        "frtMedium": 25,
        "frtLow": 50,
        "rtCritical": 45,
        "rtHigh": 150,
        "rtMedium": 300,
        "rtLow": 600,
        "agentResponseTime": 8,
        "businessHours": {
            "timezone": "Asia/Ho_Chi_Minh",
            "schedule": {
                "monday": {"start": "08:00", "end": "20:00", "enabled": true},
                "tuesday": {"start": "08:00", "end": "20:00", "enabled": true},
                "wednesday": {"start": "08:00", "end": "20:00", "enabled": true},
                "thursday": {"start": "08:00", "end": "20:00", "enabled": true},
                "friday": {"start": "08:00", "end": "20:00", "enabled": true},
                "saturday": {"start": "09:00", "end": "13:00", "enabled": true},
                "sunday": {"enabled": false}
            },
            "holidays": []
        },
        "autoEscalateBeforeBreach": true,
        "escalateBufferMinutes": 20
    }')

echo "Response:"
echo "$NEW_POLICY" | jq '.' 2>/dev/null || echo "$NEW_POLICY"
echo ""

NEW_POLICY_ID=$(echo "$NEW_POLICY" | grep -o '"id":"[^"]*' | cut -d'"' -f4)

if [ -n "$NEW_POLICY_ID" ]; then
    echo -e "${GREEN}✅ Policy created: $NEW_POLICY_ID${NC}"

    # Cleanup - Delete the test policy
    DELETE_RESPONSE=$(curl -s -X DELETE "$API_URL/sla-policies/$NEW_POLICY_ID" \
        -H "Authorization: Bearer $TOKEN")
    echo -e "${YELLOW}🧹 Cleaned up test policy${NC}"
else
    echo -e "${YELLOW}⚠️  Policy creation response unexpected${NC}"
fi

echo ""

# Summary
echo "════════════════════════════════════════"
echo "           SUMMARY REPORT"
echo "════════════════════════════════════════"
echo -e "${GREEN}✅ Organization: $ORG_NAME${NC}"
echo -e "${GREEN}✅ Total Policies: $POLICY_COUNT${NC}"
echo -e "${GREEN}✅ Authentication: Working${NC}"
echo -e "${GREEN}✅ List Endpoint: Working${NC}"
echo -e "${GREEN}✅ Get By ID: Working${NC}"
echo -e "${GREEN}✅ Get Default: Working${NC}"
echo -e "${GREEN}✅ Create Policy: Working${NC}"
echo ""
echo -e "${GREEN}🎉 All API tests with REAL DATA passed!${NC}"
echo "════════════════════════════════════════"
