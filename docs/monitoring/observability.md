# Observability & Dashboard Setup

**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Status:** Guidelines and examples

---

## Overview

This guide covers setting up Prometheus, Grafana, and creating effective dashboards for queue monitoring.

## Prometheus Setup

### Installation

**Docker:**
```bash
docker run -d \
  -p 9090:9090 \
  -v prometheus.yml:/etc/prometheus/prometheus.yml \
  prom/prometheus
```

### Configuration

See [Configuration Guide](./configuration.md) for Prometheus scrape setup.

## Grafana Dashboard

### Datasource Setup

1. Open Grafana (default: http://localhost:3000)
2. Add Prometheus datasource
   - URL: http://prometheus:9090
   - Scrape interval: 30s

### Key Metrics to Monitor

**Queue Depth Over Time:**
```promql
bull_queue_jobs_waiting{queue="ai-response"}
```

**Job Success Rate:**
```promql
rate(bull_queue_jobs_processed_total{status="completed"}[1m])
/
rate(bull_queue_jobs_processed_total[1m]) * 100
```

**Failure Rate Trending:**
```promql
rate(bull_queue_jobs_failed_total[5m])
/
rate(bull_queue_jobs_processed_total[5m]) * 100
```

**P95 Job Duration:**
```promql
histogram_quantile(0.95,
  rate(bull_queue_job_duration_seconds_bucket[5m]))
```

## Alerting Rules

See [Configuration Guide](./configuration.md) for Prometheus alert rules and Alertmanager setup.

---

**Related Documentation:**
- [Configuration Guide](./configuration.md) - Environment setup
- [API Reference](./api-reference.md) - Endpoint details
- [Architecture](./architecture.md) - System design
