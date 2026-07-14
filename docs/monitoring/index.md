# Monitoring & Observability

**Project:** Multi-Tenant AI Chatbot SaaS
**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Status:** Production Ready (Phase 02 Hardening)

---

## Overview

This section covers the monitoring, metrics, and alerting systems implemented for the chatbot platform. The system provides real-time visibility into queue health, job processing metrics, and system performance.

## Contents

- [**Architecture**](./architecture.md) - Monitoring system design and components
- [**API Reference**](./api-reference.md) - Endpoint documentation and examples
- [**Configuration**](./configuration.md) - Setup and environment variables
- [**Observability**](./observability.md) - Prometheus, Grafana, and dashboards
- [**Troubleshooting**](./troubleshooting.md) - Common issues and solutions

## Quick Start

### 1. Metrics Collection

The system automatically collects metrics every 15 seconds:
- Queue depth (waiting jobs)
- Job processing rates
- Failure rates and reasons
- Job duration and wait times

### 2. Health Monitoring

Automatic health checks run every 60 seconds:
- **Healthy**: All metrics within thresholds
- **Degraded**: Some metrics elevated, investigation recommended
- **Unhealthy**: Critical thresholds exceeded, immediate action required

### 3. Alerting

Alerts are sent via Slack and Email when issues are detected:
- **Critical** (5 min cooldown): Queue failure rate >1%
- **Warning** (30 min cooldown): Queue degraded or high wait time
- **Info** (30 min cooldown): Queue health updates

## Key Concepts

### Thresholds

| Metric | Threshold | Severity |
|--------|-----------|----------|
| Waiting jobs | 1,000+ | Degraded |
| Waiting jobs | 2,000+ | Unhealthy |
| Failure rate | 1%+ | Degraded/Unhealthy |
| Failed jobs | 100+ | Degraded |

### Metrics Endpoints

| Endpoint | Format | Auth | Purpose |
|----------|--------|------|---------|
| `/api/v1/metrics` | Prometheus text | Bearer token | Metrics scraping |
| `/api/v1/metrics/json` | JSON | Bearer token | Debugging |
| `/api/v1/health/queue` | JSON | None | Health status |

## Configuration

### Required Environment Variables

```bash
METRICS_API_KEY=your-secret-key-here
```

### Optional Environment Variables

```bash
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=alerts@example.com
SMTP_PASS=password
ALERT_EMAIL_TO=team@example.com
```

## Integration Examples

### Prometheus Scrape

```yaml
scrape_configs:
  - job_name: 'chatbot-saas'
    bearer_token: 'YOUR_METRICS_API_KEY'
    static_configs:
      - targets: ['api.example.com:3000']
    metrics_path: '/api/v1/metrics'
    scrape_interval: 30s
```

### Kubernetes Probe

```yaml
livenessProbe:
  httpGet:
    path: /api/v1/health/queue
    port: 3000
  initialDelaySeconds: 30
  periodSeconds: 10
```

## Best Practices

1. **Prometheus Integration**
   - Use 30s scrape interval minimum
   - Implement bearer token authentication
   - Configure 15 day+ retention

2. **Alerting**
   - Create Prometheus alert rules for your SLAs
   - Set up on-call routing for critical alerts
   - Regular alert tuning to prevent fatigue

3. **Dashboards**
   - Monitor queue depth trends
   - Track job success rates
   - Watch failure patterns
   - Analyze latency percentiles

4. **Logging**
   - Correlate with structured logs
   - Archive alert events for audit
   - Review daily for patterns

## Documentation Structure

### For Operations Teams
Start with [Configuration](./configuration.md) to set up monitoring, then review [Troubleshooting](./troubleshooting.md) for common issues.

### For Monitoring Engineers
Read [Architecture](./architecture.md) for system design, then [API Reference](./api-reference.md) for endpoint details.

### For Platform Engineers
Review [Observability](./observability.md) for Prometheus/Grafana integration and dashboard setup.

---

**Next Steps:**
- [Configure monitoring environment →](./configuration.md)
- [Explore API endpoints →](./api-reference.md)
- [Set up dashboards →](./observability.md)

**Related Documentation:**
- [System Architecture](../system-architecture.md) - Full system design
- [Chatwoot Integration](../chatwoot-integration.md) - Integration details
- [Code Standards](../code-standards.md) - Development guidelines
