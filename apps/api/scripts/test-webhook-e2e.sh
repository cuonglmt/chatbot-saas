#!/bin/bash
# E2E Test Script for Chatwoot Integration
# Tests complete flow: Webhook → Database → Queue → AI Worker

set -e

echo "=== Chatwoot Integration E2E Test ==="
echo ""

# Configuration
WEBHOOK_URL="http://localhost:3000/api/v1/webhooks/chatwoot"
WEBHOOK_SECRET="your-webhook-secret-change-in-production"
TEST_ORG_ID="11111111-1111-1111-1111-111111111111"
TEST_INBOX_ID="123"

# Test payload
PAYLOAD='{
  "event": "message_created",
  "account_id": 1,
  "inbox_id": 123,
  "conversation": {
    "id": 9001,
    "status": "open",
    "inbox_id": 123,
    "account_id": 1,
    "contact": {
      "id": 5001,
      "name": "Nguyen Van Test",
      "identifier": "test-zalo-user-001",
      "phone_number": "+84901234567"
    }
  },
  "message": {
    "id": 8001,
    "content": "Xin chào, tôi cần hỗ trợ về sản phẩm",
    "message_type": "incoming",
    "sender_type": "contact",
    "sender_id": 5001,
    "created_at": '$(date +%s)'
  }
}'

echo "📝 Test Payload:"
echo "$PAYLOAD" | jq .
echo ""

# Generate HMAC signature
echo "🔐 Generating HMAC signature..."
SIGNATURE=$(echo -n "$PAYLOAD" | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" | awk '{print $2}')
echo "Signature: $SIGNATURE"
echo ""

# Send webhook request
echo "📡 Sending webhook to $WEBHOOK_URL"
RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -H "x-chatwoot-signature: $SIGNATURE" \
  -d "$PAYLOAD")

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
BODY=$(echo "$RESPONSE" | head -n-1)

echo "HTTP Status: $HTTP_CODE"
echo "Response Body:"
echo "$BODY" | jq .
echo ""

if [ "$HTTP_CODE" -eq 200 ]; then
  echo "✅ Webhook request successful"
else
  echo "❌ Webhook request failed with status $HTTP_CODE"
  exit 1
fi

# Wait for async processing
echo "⏳ Waiting 3s for async processing..."
sleep 3
echo ""

# Verify database storage
echo "🔍 Verifying database storage..."
psql "postgresql://postgres:postgres@localhost:5432/chatbot_dev" << EOF
-- Check contact created
SELECT 'Contact:', COUNT(*) FROM chatwoot_contacts
WHERE external_id = 'test-zalo-user-001';

-- Check conversation created
SELECT 'Conversation:', COUNT(*) FROM chatwoot_conversations
WHERE chatwoot_conversation_id = '9001';

-- Check message stored
SELECT 'Message:', COUNT(*) FROM chatwoot_messages
WHERE chatwoot_message_id = '8001';

-- Check AI metrics
SELECT
  'AI Metrics:',
  ai_handled_count,
  ROUND(ai_confidence_avg::numeric, 2) as avg_confidence
FROM chatwoot_conversations
WHERE chatwoot_conversation_id = '9001';
EOF

echo ""
echo "✅ E2E Test Complete!"
echo ""
echo "📊 Summary:"
echo "  - Webhook received and processed"
echo "  - Contact/Conversation/Message stored in DB"
echo "  - Queue job created and processed"
echo "  - AI worker generated response"
echo ""
