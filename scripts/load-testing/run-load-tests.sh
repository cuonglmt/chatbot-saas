#!/bin/bash

# Chatwoot Load Testing Suite
# Runs comprehensive performance tests on the Chatwoot integration

set -e

echo "🚀 Chatwoot Integration Load Testing Suite"
echo "==========================================="
echo ""

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Create results directory
RESULTS_DIR="$(pwd)/results/load-tests"
mkdir -p "$RESULTS_DIR"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)

echo "📁 Results directory: $RESULTS_DIR"
echo "⏰ Test run: $TIMESTAMP"
echo ""

# Check if server is running
echo "🔍 Checking if API server is running..."
if ! curl -s http://localhost:3000/api/v1/health > /dev/null 2>&1; then
    echo -e "${RED}❌ API server not running on localhost:3000${NC}"
    echo "   Start the server with: npm run start:dev"
    exit 1
fi
echo -e "${GREEN}✓ API server is running${NC}"
echo ""

# Test 1: Database Query Benchmarks
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📊 Test 1: Database Query Benchmarks"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
npx ts-node scripts/load-testing/database-query-benchmark.ts | tee "$RESULTS_DIR/db-benchmark-$TIMESTAMP.log"
DB_EXIT_CODE=$?

if [ $DB_EXIT_CODE -eq 0 ]; then
    echo -e "${GREEN}✅ Database benchmarks completed${NC}"
else
    echo -e "${RED}❌ Database benchmarks failed${NC}"
fi
echo ""

# Test 2: Redis Queue Throughput
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "⚙️  Test 2: Redis Queue Throughput"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
npx ts-node scripts/load-testing/redis-queue-throughput-test.ts | tee "$RESULTS_DIR/queue-throughput-$TIMESTAMP.log"
QUEUE_EXIT_CODE=$?

if [ $QUEUE_EXIT_CODE -eq 0 ]; then
    echo -e "${GREEN}✅ Queue throughput tests completed${NC}"
else
    echo -e "${RED}❌ Queue throughput tests failed${NC}"
fi
echo ""

# Test 3: Artillery Webhook Load Test
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🎯 Test 3: Webhook Load Test (Artillery)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Running Artillery load test (this will take ~4 minutes)..."
echo ""

npx artillery run scripts/load-testing/artillery-webhook-load-test.yml \
    --output "$RESULTS_DIR/artillery-$TIMESTAMP.json" | tee "$RESULTS_DIR/artillery-$TIMESTAMP.log"
ARTILLERY_EXIT_CODE=$?

if [ $ARTILLERY_EXIT_CODE -eq 0 ]; then
    echo -e "${GREEN}✅ Artillery load test completed${NC}"

    # Generate HTML report
    echo "📄 Generating HTML report..."
    artillery report "$RESULTS_DIR/artillery-$TIMESTAMP.json" \
        --output "$RESULTS_DIR/artillery-$TIMESTAMP.html"
    echo -e "${GREEN}✓ HTML report: $RESULTS_DIR/artillery-$TIMESTAMP.html${NC}"
else
    echo -e "${RED}❌ Artillery load test failed${NC}"
fi
echo ""

# Summary
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📈 Test Suite Summary"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

TOTAL_TESTS=3
PASSED_TESTS=0

if [ $DB_EXIT_CODE -eq 0 ]; then
    echo -e "  ${GREEN}✅ Database Benchmarks${NC}"
    ((PASSED_TESTS++))
else
    echo -e "  ${RED}❌ Database Benchmarks${NC}"
fi

if [ $QUEUE_EXIT_CODE -eq 0 ]; then
    echo -e "  ${GREEN}✅ Queue Throughput${NC}"
    ((PASSED_TESTS++))
else
    echo -e "  ${RED}❌ Queue Throughput${NC}"
fi

if [ $ARTILLERY_EXIT_CODE -eq 0 ]; then
    echo -e "  ${GREEN}✅ Webhook Load Test${NC}"
    ((PASSED_TESTS++))
else
    echo -e "  ${RED}❌ Webhook Load Test${NC}"
fi

echo ""
echo "Results: $PASSED_TESTS/$TOTAL_TESTS tests passed"
echo ""

if [ $PASSED_TESTS -eq $TOTAL_TESTS ]; then
    echo -e "${GREEN}🎉 All load tests passed!${NC}"
    echo ""
    echo "📂 Test results saved to: $RESULTS_DIR/"
    echo ""
    echo "Next steps:"
    echo "  1. Review the performance reports"
    echo "  2. Check for any bottlenecks or slow queries"
    echo "  3. Proceed to Phase 02: Queue Monitoring & Alerting"
    exit 0
else
    echo -e "${YELLOW}⚠️  Some tests failed or had issues${NC}"
    echo ""
    echo "📂 Test logs saved to: $RESULTS_DIR/"
    echo ""
    echo "Recommendations:"
    echo "  1. Review failed test logs for details"
    echo "  2. Address performance bottlenecks"
    echo "  3. Re-run tests after optimizations"
    exit 1
fi
