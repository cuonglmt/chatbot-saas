# Troubleshooting Guide

**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Status:** Common issues and solutions

---

## API Endpoints

### Metrics Endpoint (401 Unauthorized)

**Symptom:**
```bash
curl http://localhost:3000/api/v1/metrics
# Returns: 401 Unauthorized
```

**Cause:** Missing or invalid API key

**Solution:**
1. Check METRICS_API_KEY is set:
   ```bash
   echo $METRICS_API_KEY
   ```
2. Add bearer token to request:
   ```bash
   curl -H "Authorization: Bearer $METRICS_API_KEY" \
     http://localhost:3000/api/v1/metrics
   ```

### Metrics Endpoint (500 Error)

**Symptom:**
```bash
curl -H "Authorization: Bearer $KEY" \
  http://localhost:3000/api/v1/metrics
# Returns: 500 Internal Server Error
```

**Cause:** Metrics collection failure

**Solution:**
1. Check Redis connectivity
2. Verify queue is initialized
3. Review logs:
   ```bash
   docker logs <container-id> | grep -i metrics
   ```
4. Restart API service

### Health Endpoint (500 Error)

**Symptom:**
```bash
curl http://localhost:3000/api/v1/health/queue
# Returns: 500
```

**Cause:** Health check failure

**Solution:**
1. Verify queue exists and has data
2. Check Redis connection
3. Review application logs

---

## Prometheus Scraping

### Scrape Job Failing

**Symptom:** Prometheus UI shows "DOWN" for chatbot-saas job

**Solution:**
1. Test endpoint manually:
   ```bash
   curl -H "Authorization: Bearer $KEY" \
     http://localhost:3000/api/v1/metrics
   ```
2. Verify prometheus.yml bearer_token matches METRICS_API_KEY
3. Check network connectivity to API
4. Review Prometheus logs:
   ```bash
   docker logs prometheus | grep -i "scrape"
   ```

### Missing Metrics in Prometheus

**Symptom:** Prometheus targets are "UP" but no metrics visible

**Solution:**
1. Verify queue has processed jobs
2. Check metrics endpoint returns data:
   ```bash
   curl -s -H "Authorization: Bearer $KEY" \
     http://localhost:3000/api/v1/metrics | head -20
   ```
3. Wait 2-3 scrape intervals (60-90 seconds) for data to appear
4. Search for specific metric in Prometheus:
   - Go to Graph
   - Search: `bull_queue_jobs_waiting`

### Old Metrics Displayed

**Symptom:** Prometheus shows stale data

**Cause:** Queue not processing new jobs

**Solution:**
1. Trigger job processing
2. Wait for collection interval (15 seconds)
3. Check health endpoint:
   ```bash
   curl http://localhost:3000/api/v1/health/queue
   ```
4. If unhealthy, investigate queue issues

---

## Queue Health Monitoring

### Health Shows "Unhealthy" But System Works

**Symptom:** Queue reports unhealthy status incorrectly

**Cause:** Thresholds too aggressive

**Solution:**
1. Check current metrics:
   ```bash
   curl http://localhost:3000/api/v1/metrics/json
   ```
2. Review thresholds in QueueHealthService:
   - Max waiting: 1,000 (degraded), 2,000 (unhealthy)
   - Failure rate: 1%
3. Adjust thresholds if business needs differ
4. Document any custom thresholds

### No Issues Detected But Queue Slow

**Symptom:** Health endpoint shows healthy but messages delayed

**Cause:** Metrics lag or threshold not covering scenario

**Solution:**
1. Check actual job latency:
   ```bash
   curl http://localhost:3000/api/v1/metrics/json | \
     grep "job_wait_time"
   ```
2. Review P95 job wait time
3. Consider adding custom health checks
4. Investigate queue processing delays

---

## Alerts

### Slack Alerts Not Sending

**Symptom:** Queue goes unhealthy but no Slack message

**Check:**
1. Is SLACK_WEBHOOK_URL configured?
   ```bash
   echo $SLACK_WEBHOOK_URL
   ```
2. Test webhook manually:
   ```bash
   curl -X POST -H 'Content-type: application/json' \
     --data '{"text":"Test message"}' \
     $SLACK_WEBHOOK_URL
   ```

**Solutions:**
1. Verify webhook is not deleted in Slack
2. Check webhook URL is still valid
3. Review application logs for send errors:
   ```bash
   docker logs <container-id> | grep -i slack
   ```
4. Verify network access to Slack webhook

### Email Alerts Not Sending

**Symptom:** Queue alerts triggered but no emails received

**Check:**
1. Are SMTP variables configured?
   ```bash
   echo $SMTP_HOST $SMTP_USER $ALERT_EMAIL_TO
   ```
2. Test SMTP connection:
   ```bash
   nc -zv $SMTP_HOST $SMTP_PORT
   ```

**Solutions:**
1. Verify SMTP credentials work:
   ```bash
   # Use telnet or manual SMTP test
   telnet $SMTP_HOST $SMTP_PORT
   ```
2. Check firewall allows outbound SMTP
3. Verify email address is valid
4. Review logs for SMTP errors:
   ```bash
   docker logs <container-id> | grep -i smtp
   ```
5. Check email spam folder

### Alert Spam (Too Many Alerts)

**Symptom:** Receiving same alert repeatedly

**Cause:** Alert cooldown expired or queue keeps exceeding threshold

**Solution:**
1. Identify root cause of alerts
2. Review queue health:
   ```bash
   curl http://localhost:3000/api/v1/health/queue
   ```
3. Check job processing:
   - Are workers running?
   - Are there job errors?
4. Increase cooldown if tuning needed
5. Fix underlying queue issue

---

## Configuration Issues

### Wrong Environment Variables Loaded

**Symptom:** Changes to .env not reflected

**Solution:**
1. Stop API process
2. Verify .env file:
   ```bash
   grep METRICS_API_KEY .env
   ```
3. Clear any in-memory cache
4. Restart application:
   ```bash
   npm run start:dev
   ```

### API Key Not Recognized

**Symptom:** Authorization always returns 401

**Solution:**
1. Verify exact key value:
   ```bash
   env | grep METRICS_API_KEY
   ```
2. Check for whitespace issues
3. Ensure no newline characters at end
4. Re-generate if corrupted:
   ```bash
   METRICS_API_KEY=$(openssl rand -hex 32)
   ```

---

## Performance Issues

### High CPU Usage

**Symptom:** Metrics collection consuming excessive CPU

**Cause:** Queue with millions of jobs, frequent collection

**Solution:**
1. Increase collection interval:
   - Modify MetricsService: `setInterval(..., 30000)` instead of 15000
2. Reduce histogram bucket count
3. Archive old jobs from Bull queue

### Memory Growth

**Symptom:** API memory usage continuously increasing

**Cause:** Metrics registry not releasing old data

**Solution:**
1. Restart API service (memory cleared)
2. Implement metrics rotation
3. Monitor queue size:
   ```bash
   curl http://localhost:3000/api/v1/metrics/json | wc -l
   ```

---

## Advanced Debugging

### Enable Debug Logging

Add debug output to logs:
```typescript
// In metrics.service.ts
console.debug('Collecting metrics for queue:', queueName);
console.debug('Queue counts:', counts);
```

Restart and check logs:
```bash
docker logs <container-id> | grep "Collecting metrics"
```

### Manual Metric Collection Test

```bash
# Get raw metrics
curl -s -H "Authorization: Bearer $METRICS_API_KEY" \
  http://localhost:3000/api/v1/metrics | \
  grep "bull_queue_jobs" | head -20

# Count total metrics
curl -s -H "Authorization: Bearer $METRICS_API_KEY" \
  http://localhost:3000/api/v1/metrics | wc -l

# Get JSON representation
curl -H "Authorization: Bearer $METRICS_API_KEY" \
  http://localhost:3000/api/v1/metrics/json | jq '.metrics | length'
```

---

**Related Documentation:**
- [Configuration Guide](./configuration.md) - Setup instructions
- [API Reference](./api-reference.md) - Endpoint specifications
- [Architecture](./architecture.md) - System design details
