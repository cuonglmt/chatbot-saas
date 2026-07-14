# Monitoring API Reference

**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Status:** Production Ready

---

## Overview

The Monitoring API provides real-time queue metrics, health status, and supports integration with Prometheus for observability. All endpoints return JSON responses except `/api/v1/metrics` which returns Prometheus text format.

## Authentication

### Metrics Endpoint
- **Requires:** Bearer token authentication
- **Header:** `Authorization: Bearer {METRICS_API_KEY}`
- **Dev Mode:** Optional (can be disabled)
- **Prod Mode:** Mandatory

### Health Endpoint
- **Requires:** None (public endpoint)
- **Purpose:** External health checks, Kubernetes probes

## Endpoints

### 1. GET /api/v1/metrics

Retrieve queue metrics in Prometheus-compatible text format (OpenMetrics 0.0.4).

**Authentication:** Required (Bearer token)

**Headers:**
```
Authorization: Bearer your-metrics-api-key
Content-Type: text/plain; version=0.0.4; charset=utf-8
```

**Response:**
```
# HELP bull_queue_jobs_processed_total Total number of processed jobs
# TYPE bull_queue_jobs_processed_total counter
bull_queue_jobs_processed_total{app="chatbot-saas-api",environment="production",queue="ai-response",status="completed"} 1245
bull_queue_jobs_processed_total{app="chatbot-saas-api",environment="production",queue="ai-response",status="failed"} 12

# HELP bull_queue_jobs_failed_total Total number of failed jobs
# TYPE bull_queue_jobs_failed_total counter
bull_queue_jobs_failed_total{app="chatbot-saas-api",environment="production",queue="ai-response",reason="timeout"} 5
bull_queue_jobs_failed_total{app="chatbot-saas-api",environment="production",queue="ai-response",reason="error"} 7

# HELP bull_queue_jobs_waiting Number of jobs waiting in queue
# TYPE bull_queue_jobs_waiting gauge
bull_queue_jobs_waiting{app="chatbot-saas-api",environment="production",queue="ai-response"} 12

# HELP bull_queue_jobs_active Number of jobs currently being processed
# TYPE bull_queue_jobs_active gauge
bull_queue_jobs_active{app="chatbot-saas-api",environment="production",queue="ai-response"} 3

# HELP bull_queue_jobs_completed Number of completed jobs
# TYPE bull_queue_jobs_completed gauge
bull_queue_jobs_completed{app="chatbot-saas-api",environment="production",queue="ai-response"} 1245

# HELP bull_queue_jobs_failed Number of failed jobs
# TYPE bull_queue_jobs_failed gauge
bull_queue_jobs_failed{app="chatbot-saas-api",environment="production",queue="ai-response"} 12

# HELP bull_queue_jobs_delayed Number of jobs delayed
# TYPE bull_queue_jobs_delayed gauge
bull_queue_jobs_delayed{app="chatbot-saas-api",environment="production",queue="ai-response"} 0

# HELP bull_queue_job_duration_seconds Job processing duration in seconds
# TYPE bull_queue_job_duration_seconds histogram
bull_queue_job_duration_seconds_bucket{le="0.1",queue="ai-response"} 150
bull_queue_job_duration_seconds_bucket{le="0.5",queue="ai-response"} 300
bull_queue_job_duration_seconds_bucket{le="1",queue="ai-response"} 450
bull_queue_job_duration_seconds_bucket{le="+Inf",queue="ai-response"} 1245
bull_queue_job_duration_seconds_sum{queue="ai-response"} 2340.5
bull_queue_job_duration_seconds_count{queue="ai-response"} 1245

# HELP bull_queue_job_wait_time_seconds Job wait time in queue in seconds
# TYPE bull_queue_job_wait_time_seconds histogram
bull_queue_job_wait_time_seconds_bucket{le="0.1",queue="ai-response"} 800
bull_queue_job_wait_time_seconds_bucket{le="0.5",queue="ai-response"} 1100
bull_queue_job_wait_time_seconds_bucket{le="1",queue="ai-response"} 1200
bull_queue_job_wait_time_seconds_bucket{le="+Inf",queue="ai-response"} 1245
bull_queue_job_wait_time_seconds_sum{queue="ai-response"} 450.3
bull_queue_job_wait_time_seconds_count{queue="ai-response"} 1245
```

**Status Codes:**
- `200 OK` - Metrics retrieved successfully
- `401 Unauthorized` - Missing or invalid API key
- `500 Internal Server Error` - Metrics collection failed

**cURL Example:**
```bash
curl -H "Authorization: Bearer YOUR_METRICS_API_KEY" \
  http://localhost:3000/api/v1/metrics
```

**Prometheus Scrape Config:**
```yaml
global:
  scrape_interval: 30s
  evaluation_interval: 30s

scrape_configs:
  - job_name: 'chatbot-saas'
    bearer_token: 'YOUR_METRICS_API_KEY'
    static_configs:
      - targets: ['localhost:3000']
    metrics_path: '/api/v1/metrics'
```

---

### 2. GET /api/v1/metrics/json

Retrieve queue metrics in JSON format (debugging/development).

**Authentication:** Required (Bearer token)

**Response:**
```json
{
  "metrics": [
    {
      "name": "bull_queue_jobs_processed_total",
      "help": "Total number of processed jobs",
      "type": "counter",
      "values": [
        {
          "labels": {
            "queue": "ai-response",
            "status": "completed"
          },
          "value": 1245
        },
        {
          "labels": {
            "queue": "ai-response",
            "status": "failed"
          },
          "value": 12
        }
      ]
    },
    {
      "name": "bull_queue_jobs_waiting",
      "help": "Number of jobs waiting in queue",
      "type": "gauge",
      "values": [
        {
          "labels": {
            "queue": "ai-response"
          },
          "value": 12
        }
      ]
    },
    {
      "name": "bull_queue_job_duration_seconds",
      "help": "Job processing duration in seconds",
      "type": "histogram",
      "values": [
        {
          "labels": {
            "queue": "ai-response",
            "le": "0.1"
          },
          "value": 150
        },
        {
          "labels": {
            "queue": "ai-response",
            "le": "0.5"
          },
          "value": 300
        }
      ]
    }
  ]
}
```

**Status Codes:**
- `200 OK` - Metrics retrieved successfully
- `401 Unauthorized` - Missing or invalid API key
- `500 Internal Server Error` - Metrics collection failed

**cURL Example:**
```bash
curl -H "Authorization: Bearer YOUR_METRICS_API_KEY" \
  http://localhost:3000/api/v1/metrics/json | jq
```

---

### 3. GET /api/v1/health/queue

Retrieve queue health status (no authentication required).

**Authentication:** None

**Response (Healthy):**
```json
{
  "status": "healthy",
  "queues": [
    {
      "queue": "ai-response",
      "status": "healthy",
      "metrics": {
        "waiting": 12,
        "active": 3,
        "completed": 1245,
        "failed": 5,
        "delayed": 0,
        "failureRate": 0.004
      },
      "issues": [],
      "timestamp": "2026-05-12T10:30:45.123Z"
    }
  ],
  "timestamp": "2026-05-12T10:30:45.123Z"
}
```

**Response (Degraded):**
```json
{
  "status": "degraded",
  "queues": [
    {
      "queue": "ai-response",
      "status": "degraded",
      "metrics": {
        "waiting": 1500,
        "active": 5,
        "completed": 2000,
        "failed": 45,
        "delayed": 100,
        "failureRate": 0.022
      },
      "issues": [
        "High queue depth: 1500 jobs waiting",
        "High failure rate: 2.2%"
      ],
      "timestamp": "2026-05-12T10:30:45.123Z"
    }
  ],
  "timestamp": "2026-05-12T10:30:45.123Z"
}
```

**Response (Unhealthy):**
```json
{
  "status": "unhealthy",
  "queues": [
    {
      "queue": "ai-response",
      "status": "unhealthy",
      "metrics": {
        "waiting": 5000,
        "active": 0,
        "completed": 2000,
        "failed": 120,
        "delayed": 500,
        "failureRate": 0.057
      },
      "issues": [
        "High queue depth: 5000 jobs waiting",
        "High failure rate: 5.7%",
        "Many failed jobs: 120"
      ],
      "timestamp": "2026-05-12T10:30:45.123Z"
    }
  ],
  "timestamp": "2026-05-12T10:30:45.123Z"
}
```

**Status Codes:**
- `200 OK` - Health status retrieved (regardless of health state)
- `500 Internal Server Error` - Failed to retrieve health status

**Health Status Levels:**
- `healthy`: No issues detected, all metrics within thresholds
- `degraded`: Some metrics slightly elevated, investigation recommended
- `unhealthy`: Critical thresholds exceeded, immediate action required

**Health Thresholds:**
- Max waiting jobs: 1,000 (degraded), 2,000 (unhealthy)
- Max failure rate: 1% (degraded), 1% (unhealthy)
- Max failed jobs: 100 (degraded), unlimited (unhealthy with other issues)

**cURL Example:**
```bash
# Check health
curl http://localhost:3000/api/v1/health/queue | jq

# Use in monitoring/K8s liveness probe
curl -f http://localhost:3000/api/v1/health/queue && echo "Healthy"
```

**Kubernetes Probe Configuration:**
```yaml
apiVersion: v1
kind: Pod
metadata:
  name: chatbot-api
spec:
  containers:
  - name: api
    image: chatbot-saas:latest
    livenessProbe:
      httpGet:
        path: /api/v1/health/queue
        port: 3000
      initialDelaySeconds: 30
      periodSeconds: 10
      timeoutSeconds: 5
      failureThreshold: 3
```

---

## Rate Limiting & Quotas

**Metrics Endpoint:**
- No specific rate limit
- Protected by API key (implicit authentication-based rate limiting)
- Recommended scrape interval: 30 seconds minimum

**Health Endpoint:**
- Public endpoint
- Global rate limit: 100 requests/minute (per IP)
- Recommended check interval: 10 seconds minimum

---

## Response Headers

### Metrics Endpoint
```
Content-Type: text/plain; version=0.0.4; charset=utf-8
Cache-Control: no-cache, no-store, must-revalidate
Pragma: no-cache
```

### Health & Metrics JSON Endpoint
```
Content-Type: application/json
Cache-Control: no-cache
```

---

## Error Responses

### 401 Unauthorized (Metrics Endpoint)
```json
{
  "statusCode": 401,
  "message": "Unauthorized",
  "error": "Invalid or missing API key"
}
```

**Causes:**
- Missing `Authorization` header
- Invalid API key format
- API key doesn't match `METRICS_API_KEY` environment variable

**Solution:**
```bash
# Ensure header is present and formatted correctly
curl -H "Authorization: Bearer {METRICS_API_KEY}" \
  http://localhost:3000/api/v1/metrics
```

### 500 Internal Server Error
```json
{
  "statusCode": 500,
  "message": "Internal Server Error",
  "error": "Failed to collect metrics"
}
```

**Common Causes:**
- Redis connection lost
- Queue service unavailable
- Memory pressure causing metric collection failure

**Solution:**
- Check Redis connectivity
- Verify Bull queue is initialized
- Check application logs for details

---

## Metric Definitions

### Counter Metrics

**bull_queue_jobs_processed_total**
- **Type:** Counter (monotonically increasing)
- **Labels:** queue, status (completed|failed)
- **Unit:** Count
- **Description:** Total number of jobs processed
- **Use:** Track job completion rate, failure count over time

**bull_queue_jobs_failed_total**
- **Type:** Counter
- **Labels:** queue, reason
- **Unit:** Count
- **Description:** Total failed jobs by reason
- **Use:** Understand failure patterns

### Gauge Metrics

**bull_queue_jobs_waiting**
- **Type:** Gauge (can increase/decrease)
- **Labels:** queue
- **Unit:** Count
- **Description:** Current jobs waiting in queue
- **Use:** Monitor queue depth, detect backlog

**bull_queue_jobs_active**
- **Type:** Gauge
- **Labels:** queue
- **Unit:** Count
- **Description:** Jobs currently being processed
- **Use:** Monitor concurrency, worker saturation

**bull_queue_jobs_completed**
- **Type:** Gauge
- **Labels:** queue
- **Unit:** Count
- **Description:** Total completed jobs
- **Use:** Track total throughput

**bull_queue_jobs_failed**
- **Type:** Gauge
- **Labels:** queue
- **Unit:** Count
- **Description:** Current failed jobs count
- **Use:** Quick reference of failed job count

**bull_queue_jobs_delayed**
- **Type:** Gauge
- **Labels:** queue
- **Unit:** Count
- **Description:** Jobs scheduled for future execution
- **Use:** Monitor scheduled/retry jobs

### Histogram Metrics

**bull_queue_job_duration_seconds**
- **Type:** Histogram with buckets
- **Labels:** queue
- **Unit:** Seconds
- **Buckets:** [0.1, 0.5, 1, 2, 5, 10, 30, 60]
- **Description:** Job processing time distribution
- **Use:** Performance analysis, SLA tracking, latency percentiles

**bull_queue_job_wait_time_seconds**
- **Type:** Histogram with buckets
- **Labels:** queue
- **Unit:** Seconds
- **Buckets:** [0.1, 0.5, 1, 2, 5, 10, 30, 60]
- **Description:** Time job spent waiting in queue
- **Use:** Queue latency analysis, responsiveness metrics

---

## Query Examples (Prometheus)

### Success Rate (%)
```promql
rate(bull_queue_jobs_processed_total{status="completed"}[5m]) /
(rate(bull_queue_jobs_processed_total[5m])) * 100
```

### Failure Rate (%)
```promql
rate(bull_queue_jobs_failed_total[5m]) /
(rate(bull_queue_jobs_processed_total[5m])) * 100
```

### Current Queue Depth
```promql
bull_queue_jobs_waiting{queue="ai-response"}
```

### P95 Job Duration
```promql
histogram_quantile(0.95,
  rate(bull_queue_job_duration_seconds_bucket[5m]))
```

### Jobs Per Second (Throughput)
```promql
rate(bull_queue_jobs_processed_total{status="completed"}[1m])
```

### Worker Utilization (%)
```promql
(bull_queue_jobs_active / (bull_queue_jobs_active + bull_queue_jobs_waiting)) * 100
```

---

## Troubleshooting

### Metrics endpoint returns 401
**Problem:** API key authentication failing

**Solution:**
1. Verify `METRICS_API_KEY` is set in environment
2. Check header format: `Authorization: Bearer {key}`
3. Ensure no whitespace issues in key

### Metrics show old data
**Problem:** Metrics not updating in real-time

**Solution:**
1. Check collection interval (default 15s)
2. Verify Redis is connected and healthy
3. Check queue is processing jobs

### Missing queue metrics
**Problem:** Queue metrics not appearing in output

**Solution:**
1. Ensure `ai-response` queue exists
2. Check job is being queued (check logs)
3. Verify MetricsService is initialized

### Health endpoint shows unhealthy
**Problem:** False positives in health status

**Solution:**
1. Verify actual queue metrics (check `/api/v1/metrics/json`)
2. Adjust thresholds if business requirements differ
3. Check for stuck jobs blocking processing

---

**API Version:** 1.0.0
**Status:** Stable
**Last Updated:** 2026-05-12
