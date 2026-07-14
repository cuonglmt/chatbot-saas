# Monitoring Architecture

**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Status:** Production Ready

---

## Overview

The monitoring system provides real-time visibility into queue health, job processing metrics, and system performance. It integrates with Prometheus for metrics collection and supports Slack/Email alerting for critical issues.

**Components:**
- **MetricsService**: Collects queue metrics and performance data
- **MetricsController**: Exposes metrics in Prometheus and JSON formats
- **QueueHealthService**: Performs health checks every 60 seconds
- **QueueHealthController**: Provides queue health status API
- **AlertService**: Sends notifications via Slack/Email

---

## Metrics Collection

### MetricsService

Located at `src/monitoring/metrics.service.ts`

Collects both standard and custom metrics from the Bull queue.

**Default Metrics (via Prometheus client library):**
- CPU usage
- Memory usage
- Node.js heap size
- Event loop lag
- GC statistics

**Custom Queue Metrics:**

| Metric | Type | Labels | Description |
|--------|------|--------|-------------|
| `bull_queue_jobs_processed_total` | Counter | queue, status | Total jobs completed/failed |
| `bull_queue_jobs_failed_total` | Counter | queue, reason | Total failed jobs |
| `bull_queue_jobs_waiting` | Gauge | queue | Jobs awaiting processing |
| `bull_queue_jobs_active` | Gauge | queue | Jobs currently processing |
| `bull_queue_jobs_delayed` | Gauge | queue | Jobs scheduled for later |
| `bull_queue_jobs_completed` | Gauge | queue | Total completed jobs |
| `bull_queue_job_duration_seconds` | Histogram | queue | Job processing time |
| `bull_queue_job_wait_time_seconds` | Histogram | queue | Queue wait time |

**Collection Interval:** Every 15 seconds

**Usage Example:**
```typescript
// Record job completion
metricsService.recordJobCompleted('ai-response', 2.5);

// Record job failure
metricsService.recordJobFailed('ai-response', 'timeout');

// Record wait time
metricsService.recordJobWaitTime('ai-response', 1.2);
```

---

## Queue Health Monitoring

### QueueHealthService

Located at `src/monitoring/queue-health.service.ts`

Performs automatic health checks every 60 seconds with configurable thresholds.

**Health Status Levels:**
- **Healthy**: No issues detected
- **Degraded**: Some metrics exceeding soft thresholds
- **Unhealthy**: Critical thresholds exceeded or multiple issues

**Default Thresholds:**

| Metric | Threshold | Severity |
|--------|-----------|----------|
| Max waiting jobs | 1,000 | Degraded at 1,000+, Unhealthy at 2,000+ |
| Failure rate | 1% | Degraded at 1%+, Unhealthy at 1%+ |
| Failed jobs count | 100 | Degraded at 100+ |
| Wait time | 10s | Warning alert at 10s+ |

**Health Check Logic:**
```
Check Queue Metrics
    ↓
Calculate Failure Rate (failed / (completed + failed))
    ↓
Compare Against Thresholds
    ↓
Generate Issues List
    ↓
Determine Status (healthy/degraded/unhealthy)
    ↓
Send Alerts if Degraded/Unhealthy
```

---

## Alert System

### AlertService

Located at `src/monitoring/alert.service.ts`

Sends notifications via Slack and Email with cooldown periods to prevent spam.

**Alert Severity Levels:**
- **Critical**: Immediate attention required (5 min cooldown)
- **Warning**: Should investigate soon (30 min cooldown)
- **Info**: FYI notification (30 min cooldown)

**Alert Types:**

1. **Queue Health Alert (Warning)**
   - Triggered on degraded status
   - Includes current metrics
   - Slack emoji: ⚠️

2. **Queue Failure Alert (Critical)**
   - Triggered on high failure rate (>1%)
   - Detailed failure metrics
   - Slack emoji: 🚨

3. **Queue Delay Alert (Warning)**
   - Triggered on high average wait time
   - Affects user experience
   - Slack emoji: ⏱️

**Slack Integration:**
```typescript
// Automatic formatting with severity color
// Red (#ff0000) for critical
// Orange (#ffaa00) for warning
// Blue (#0099ff) for info

// Example Slack message:
{
  "text": "🚨 *High Failure Rate: ai-response*",
  "attachments": [{
    "color": "#ff0000",
    "fields": [
      {"title": "Severity", "value": "CRITICAL", "short": true},
      {"title": "Time", "value": "2026-05-12T10:30:45Z", "short": true},
      {"title": "Message", "value": "Queue ai-response has 2.5% failure rate", "short": false},
      {"title": "Failed Jobs", "value": "15", "short": true},
      {"title": "Completed Jobs", "value": "600", "short": true}
    ]
  }]
}
```

**Email Integration:**
```
From: alerts@example.com
To: team@example.com
Subject: [CRITICAL] High Failure Rate: ai-response

Title: High Failure Rate: ai-response
Severity: CRITICAL
Time: 2026-05-12T10:30:45Z
Message: Queue ai-response has 2.5% failure rate

Details:
- Failed Jobs: 15
- Completed Jobs: 600
- Active Jobs: 3
- Waiting Jobs: 25
```

---

## API Endpoints

### GET /api/v1/metrics

Returns metrics in Prometheus text format (OpenMetrics 0.0.4)

**Security:** Requires valid API key via header:
```bash
Authorization: Bearer YOUR_METRICS_API_KEY
```

**Response:** Content-Type `text/plain; version=0.0.4`

See [API Reference](./api-reference.md) for detailed endpoint documentation.

### GET /api/v1/metrics/json

Returns metrics as JSON (for debugging)

**Security:** Requires valid API key

See [API Reference](./api-reference.md) for examples.

### GET /api/v1/health/queue

Returns overall queue health status

**Security:** No authentication required (public endpoint)

See [API Reference](./api-reference.md) for response examples.

---

## NestJS Module Integration

### MonitoringModule

Located at `src/monitoring/monitoring.module.ts`

Registers all monitoring components:
- MetricsService
- MetricsController
- QueueHealthService
- QueueHealthController
- AlertService

**Module exports:**
```typescript
@Module({
  imports: [ConfigModule, BullModule.registerQueue({name: 'ai-response'})],
  controllers: [MetricsController, QueueHealthController],
  providers: [MetricsService, QueueHealthService, AlertService],
})
export class MonitoringModule {}
```

---

## Architecture Decisions

### ADR-004: Prometheus-Based Metrics Collection
**Decision:** Use Prometheus client library for metrics with custom queue instrumentation
**Rationale:** Industry standard, supports horizontal scaling, integrates with existing monitoring stacks
**Trade-offs:** Requires separate Prometheus server or managed service
**Implications:**
- Can use Prometheus or managed alternatives (Grafana Cloud, Datadog)
- Integrates with standard observability tools
- Supports long-term metrics storage and analysis

### ADR-005: Proactive Queue Health Monitoring
**Decision:** Automatic health checks every 60 seconds with Slack/Email alerts
**Rationale:** Early detection of issues before they impact users, prevents cascading failures
**Trade-offs:** Alert cooldowns needed to prevent alert fatigue
**Implications:**
- Operators get warnings before user impact
- Enables proactive scaling and resource management
- Requires alert response procedures

### ADR-006: API Key Protection for Metrics Endpoint
**Decision:** Protect /api/v1/metrics with API key guard (optional in dev, mandatory in prod)
**Rationale:** Prevents metrics data exposure, protects system internals from external visibility
**Trade-offs:** Requires key management and rotation strategy
**Implications:**
- Metrics data is protected from unauthorized access
- Must implement key rotation for security
- Health endpoint remains public for Kubernetes probes

---

## Observability Patterns

### Metric Recording in Queue Processing

When recording job completion:
```typescript
const startTime = Date.now();

try {
  await processJob(job);
  const duration = (Date.now() - startTime) / 1000;
  metricsService.recordJobCompleted('ai-response', duration);
} catch (error) {
  metricsService.recordJobFailed('ai-response', error.code);
}
```

### Custom Metrics

To add custom metrics for your domain:
```typescript
const customMetric = new promClient.Counter({
  name: 'custom_metric_name',
  help: 'What this metric measures',
  labelNames: ['label1', 'label2'],
  registers: [this.register],
});
```

### Alerting Integration

To trigger custom alerts:
```typescript
await this.alertService.sendAlert({
  severity: 'warning',
  title: 'Custom Alert Title',
  message: 'Alert message with context',
  details: {customField: value},
  timestamp: new Date(),
});
```

---

## Performance Considerations

**CPU Impact:**
- Metrics collection: <1% (runs every 15s)
- Health check: <0.5% (runs every 60s)
- Alert processing: Negligible

**Memory Impact:**
- Metrics registry: ~10MB
- Alert cooldown map: <1MB
- Total overhead: ~11MB

**Network Impact:**
- Metrics scrape: ~10-20KB per request
- Alert webhooks: ~1KB per alert
- Email alerts: ~5-10KB per message

---

## Troubleshooting

### Metrics endpoint returns 401 Unauthorized
- Verify METRICS_API_KEY is set
- Check Authorization header format: `Authorization: Bearer {key}`
- Ensure key matches environment variable

### No alerts received
- Check SLACK_WEBHOOK_URL is valid
- Verify SMTP credentials for email alerts
- Check cooldown period (5min for critical, 30min for others)
- Review logs for send failures

### Queue health shows unhealthy but system seems fine
- Verify thresholds in QueueHealthService (may need tuning)
- Check if high failure rate includes expected errors
- Review failed job reasons in Bull Board dashboard

---

**Related Documentation:**
- [API Reference](./api-reference.md) - Endpoint documentation
- [Configuration](./configuration.md) - Setup guide
- [Observability](./observability.md) - Prometheus & Grafana setup
- [System Architecture](../system-architecture.md) - Full system design
