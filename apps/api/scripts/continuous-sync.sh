#!/bin/bash

# Continuous Sync Script for Chatwoot Data
# Syncs all inboxes until no more new data available

API_URL="http://localhost:3000/api/v1/admin/chatwoot/sync?all=true"
BATCH_SIZE=200
MAX_ITERATIONS=50  # Safety limit
SLEEP_BETWEEN_BATCHES=5  # seconds

echo "🚀 Starting Continuous Chatwoot Sync"
echo "📊 Batch Size: $BATCH_SIZE conversations per run"
echo "⏱️  Sleep Between Batches: ${SLEEP_BETWEEN_BATCHES}s"
echo "🔢 Max Iterations: $MAX_ITERATIONS"
echo ""

iteration=0
total_synced=0
last_synced=999  # Start with high number

while [ $iteration -lt $MAX_ITERATIONS ]; do
  iteration=$((iteration + 1))

  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "📦 Iteration $iteration"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

  # Sync all inboxes
  result=$(curl -s -X POST "$API_URL" \
    -H "Content-Type: application/json" \
    -d "{\"limit\": $BATCH_SIZE, \"status\": \"all\"}")

  # Parse results
  success=$(echo $result | jq -r '.success')
  current_synced=$(echo $result | jq -r '.totalSynced')
  errors=$(echo $result | jq -r '.totalErrors')

  if [ "$success" != "true" ]; then
    echo "❌ Sync failed!"
    echo $result | jq .
    exit 1
  fi

  echo "✅ Synced: $current_synced conversations"
  echo "⚠️  Errors: $errors"

  total_synced=$((total_synced + current_synced))

  # Check if we're getting new data
  if [ $current_synced -eq 0 ]; then
    echo ""
    echo "🎉 No more new data! Sync complete."
    echo "📊 Total Synced: $total_synced conversations"
    break
  fi

  # Check if sync is slowing down (less than 10 new conversations)
  if [ $current_synced -lt 10 ]; then
    echo ""
    echo "⚠️  Synced less than 10 new conversations. Likely near completion."
    echo "📊 Total Synced: $total_synced conversations"

    # Do one final sync to be sure
    echo "🔄 Running final sync..."
    sleep $SLEEP_BETWEEN_BATCHES

    final_result=$(curl -s -X POST "$API_URL" \
      -H "Content-Type: application/json" \
      -d "{\"limit\": $BATCH_SIZE, \"status\": \"all\"}")

    final_synced=$(echo $final_result | jq -r '.totalSynced')

    if [ $final_synced -eq 0 ]; then
      echo "✅ Final sync confirmed: No more data."
      break
    else
      echo "📝 Found $final_synced more conversations, continuing..."
      total_synced=$((total_synced + final_synced))
    fi
  fi

  last_synced=$current_synced

  # Sleep before next iteration
  if [ $iteration -lt $MAX_ITERATIONS ]; then
    echo "⏸️  Sleeping ${SLEEP_BETWEEN_BATCHES}s before next batch..."
    sleep $SLEEP_BETWEEN_BATCHES
  fi
done

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🏁 Continuous Sync Complete!"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📊 Iterations: $iteration"
echo "📦 Total Conversations Synced: $total_synced"
echo ""
echo "🔍 Verifying database stats..."

# Get final stats from database
curl -s -X POST "http://localhost:3000/api/v1/admin/chatwoot/sync/stats" \
  -H "Content-Type: application/json" 2>/dev/null || {
  echo "⚠️  Stats endpoint not available. Check database manually:"
  echo "   psql -c \"SELECT COUNT(*) FROM chatwoot_conversations;\""
}

echo ""
echo "✅ Done!"
