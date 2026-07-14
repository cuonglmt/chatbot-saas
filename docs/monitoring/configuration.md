# Monitoring Configuration Guide

**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Status:** Production Ready

---

## Environment Variables

### Required Settings

#### METRICS_API_KEY
**Type:** String (secret)
**Required:** Yes
**Purpose:** Protects `/api/v1/metrics` endpoint from unauthorized access

**Development:**
```bash
METRICS_API_KEY=dev-key-123
```

**Production:**
```bash
# Generate strong key (32+ characters)
METRICS_API_KEY=$(openssl rand -hex 32)
# or
METRICS_API_KEY=your-generated-secure-key-here
```

**Usage:**
```bash
curl -H "Authorization: Bearer $METRICS_API_KEY" \
  http://localhost:3000/api/v1/metrics
```

---

### Optional: Slack Integration

#### SLACK_WEBHOOK_URL
**Type:** URL
**Required:** No (leave empty to disable Slack alerts)
**Purpose:** Send alerts to Slack channel

**Setup:**
1. Go to Slack workspace settings
2. Create incoming webhook:
   - Apps > Custom Integrations > Incoming Webhooks
   - Create New Webhook
   - Select target channel
   - Copy webhook URL

**Configuration:**
```bash
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXX
```

**Alert Format:**
- Severity color: Red (critical), Orange (warning), Blue (info)
- Includes queue metrics and issues
- Example message on queue failure:
  ```
  🚨 High Failure Rate: ai-response
  Severity: CRITICAL
  Message: Queue ai-response has 2.5% failure rate
  Failed Jobs: 15
  Completed Jobs: 600
  ```

---

### Optional: Email Alerts

**All email variables must be set together to enable email alerts.**

#### SMTP_HOST
**Type:** String
**Purpose:** SMTP server address
**Examples:** `smtp.gmail.com`, `smtp.company.com`

#### SMTP_PORT
**Type:** Number
**Purpose:** SMTP server port
**Common values:** `587` (TLS), `465` (SSL), `25` (unencrypted)

**Configuration:**
```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
```

#### SMTP_USER
**Type:** Email address
**Purpose:** SMTP authentication username

#### SMTP_PASS
**Type:** String (secret)
**Purpose:** SMTP authentication password

**Gmail Setup:**
```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=alerts@gmail.com
# Use App Password if 2FA enabled
SMTP_PASS=your-app-specific-password
```

#### SMTP_FROM (Optional)
**Type:** Email address
**Default:** Uses SMTP_USER if not specified
**Purpose:** Sender email address

#### ALERT_EMAIL_TO
**Type:** Comma-separated emails
**Purpose:** Recipients for alert emails
**Example:**
```bash
ALERT_EMAIL_TO=ops-team@company.com
# Multiple recipients:
ALERT_EMAIL_TO=ops-team@company.com,devops@company.com
```

---

## Environment File Examples

### Development Environment (.env)

```bash
# Application
NODE_ENV=development
PORT=3000

# Monitoring - Metrics Only
METRICS_API_KEY=dev-key-123

# Slack Alerts - Optional
SLACK_WEBHOOK_URL=

# Email Alerts - Optional
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
ALERT_EMAIL_TO=
```

### Staging Environment (.env.staging)

```bash
# Application
NODE_ENV=staging
PORT=3000

# Monitoring - Required
METRICS_API_KEY=$(openssl rand -hex 32)

# Slack Alerts - Recommended
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/staging-webhook

# Email Alerts - Recommended
SMTP_HOST=smtp.company.com
SMTP_PORT=587
SMTP_USER=staging-alerts@company.com
SMTP_PASS=secure-password
ALERT_EMAIL_TO=devops-staging@company.com
```

### Production Environment (.env.production)

```bash
# Application
NODE_ENV=production
PORT=3000

# Monitoring - REQUIRED
METRICS_API_KEY=$(openssl rand -hex 32)

# Slack Alerts - REQUIRED
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/prod-webhook

# Email Alerts - REQUIRED
SMTP_HOST=smtp.company.com
SMTP_PORT=587
SMTP_USER=prod-alerts@company.com
SMTP_PASS=secure-password
ALERT_EMAIL_TO=oncall@company.com,ops-team@company.com
```

---

## Configuration by Deployment Type

### Docker Compose (Local Development)

**docker-compose.yml:**
```yaml
version: '3.8'
services:
  api:
    build: .
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: development
      METRICS_API_KEY: dev-key-123
      SLACK_WEBHOOK_URL: ''  # Optional
```

**Launch:**
```bash
docker-compose up
```

### Docker (Production)

**Dockerfile:**
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY . .
RUN npm install --production

EXPOSE 3000
CMD ["npm", "start"]
```

**Run with secrets:**
```bash
docker run \
  -e NODE_ENV=production \
  -e METRICS_API_KEY=$(openssl rand -hex 32) \
  -e SLACK_WEBHOOK_URL=$SLACK_WEBHOOK_URL \
  -e SMTP_HOST=$SMTP_HOST \
  -e SMTP_PORT=587 \
  -e SMTP_USER=$SMTP_USER \
  -e SMTP_PASS=$SMTP_PASS \
  -e ALERT_EMAIL_TO=$ALERT_EMAIL_TO \
  -p 3000:3000 \
  chatbot-saas:latest
```

### Kubernetes (Production)

**Secrets:**
```bash
kubectl create secret generic monitoring-secrets \
  --from-literal=metrics-api-key=$(openssl rand -hex 32) \
  --from-literal=slack-webhook-url=$SLACK_WEBHOOK_URL \
  --from-literal=smtp-pass=$SMTP_PASS
```

**Deployment (deployment.yaml):**
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: chatbot-api
spec:
  replicas: 3
  template:
    spec:
      containers:
      - name: api
        image: chatbot-saas:latest
        ports:
        - containerPort: 3000
        env:
        - name: NODE_ENV
          value: "production"
        - name: METRICS_API_KEY
          valueFrom:
            secretKeyRef:
              name: monitoring-secrets
              key: metrics-api-key
        - name: SLACK_WEBHOOK_URL
          valueFrom:
            secretKeyRef:
              name: monitoring-secrets
              key: slack-webhook-url
        - name: SMTP_HOST
          value: "smtp.company.com"
        - name: SMTP_PORT
          value: "587"
        - name: SMTP_USER
          value: "alerts@company.com"
        - name: SMTP_PASS
          valueFrom:
            secretKeyRef:
              name: monitoring-secrets
              key: smtp-pass
        - name: ALERT_EMAIL_TO
          value: "oncall@company.com"
        livenessProbe:
          httpGet:
            path: /api/v1/health/queue
            port: 3000
          initialDelaySeconds: 30
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /api/v1/health/queue
            port: 3000
          initialDelaySeconds: 10
          periodSeconds: 5
```

---

## Prometheus Scrape Configuration

### Basic Setup

**prometheus.yml:**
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

### With HTTPS

```yaml
scrape_configs:
  - job_name: 'chatbot-saas'
    scheme: https
    bearer_token: 'YOUR_METRICS_API_KEY'
    static_configs:
      - targets: ['api.example.com:3000']
    metrics_path: '/api/v1/metrics'
    tls_config:
      insecure_skip_verify: false
```

### With Service Discovery (Kubernetes)

```yaml
scrape_configs:
  - job_name: 'chatbot-saas'
    bearer_token: 'YOUR_METRICS_API_KEY'
    kubernetes_sd_configs:
      - role: pod
        namespaces:
          names:
          - production
    relabel_configs:
      - source_labels: [__meta_kubernetes_pod_label_app]
        action: keep
        regex: chatbot-api
      - source_labels: [__meta_kubernetes_pod_ip]
        action: replace
        target_label: __address__
        regex: ([^:]+)(?::\d+)?
        replacement: ${1}:3000
```

---

## Alert Configuration

### Prometheus Alert Rules

**alerts.yml:**
```yaml
groups:
  - name: queue_alerts
    interval: 30s
    rules:
      # High failure rate alert
      - alert: QueueHighFailureRate
        expr: |
          (
            rate(bull_queue_jobs_failed_total[5m]) /
            rate(bull_queue_jobs_processed_total[5m])
          ) > 0.01
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "High queue failure rate"
          description: "{{ $value | humanizePercentage }} of jobs are failing"

      # High queue depth alert
      - alert: QueueHighDepth
        expr: bull_queue_jobs_waiting > 1000
        for: 10m
        labels:
          severity: warning
        annotations:
          summary: "Queue backlog detected"
          description: "{{ $value }} jobs waiting in queue"

      # No job processing
      - alert: QueueNotProcessing
        expr: rate(bull_queue_jobs_processed_total[5m]) == 0
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "Queue is not processing jobs"
          description: "No jobs have been processed in the last 5 minutes"
```

### Alertmanager Configuration

**alertmanager.yml:**
```yaml
global:
  slack_api_url: 'https://hooks.slack.com/services/YOUR/SLACK/WEBHOOK'

route:
  receiver: default
  group_by: [alertname]
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h

receivers:
  - name: default
    slack_configs:
      - channel: '#alerts'
        title: '{{ .GroupLabels.alertname }}'
        text: '{{ range .Alerts }}{{ .Annotations.description }}{{ end }}'
        send_resolved: true
```

---

## Verification Checklist

### Before Deploying

- [ ] METRICS_API_KEY is set and secure
- [ ] Prometheus scrape config references correct API key
- [ ] SLACK_WEBHOOK_URL is valid (if using Slack)
- [ ] SMTP credentials verified (if using email)
- [ ] Alert thresholds reviewed
- [ ] Oncall team configured for alerts

### After Deploying

- [ ] Health endpoint accessible: `GET /api/v1/health/queue`
- [ ] Metrics endpoint responds to requests
- [ ] Test API key authentication: `curl -H "Authorization: Bearer $KEY" http://localhost:3000/api/v1/metrics`
- [ ] Prometheus scrape job is healthy
- [ ] Test Slack webhook with manual message
- [ ] Test email alerts with queue threshold override

### Ongoing Operations

- [ ] Monitor alert rates for false positives
- [ ] Review alert thresholds weekly
- [ ] Rotate METRICS_API_KEY monthly
- [ ] Update SMTP credentials when passwords change
- [ ] Archive alert events for compliance

---

## Troubleshooting

### Metrics Endpoint Returning 401

**Problem:** `Authorization header invalid`

**Solution:**
1. Verify METRICS_API_KEY environment variable:
   ```bash
   echo $METRICS_API_KEY
   ```
2. Check header format in scrape config:
   ```yaml
   bearer_token: 'your-actual-key-here'
   ```
3. Ensure no extra whitespace in token

### Slack Alerts Not Sending

**Problem:** Webhooks failing silently

**Solution:**
1. Test webhook manually:
   ```bash
   curl -X POST -H 'Content-type: application/json' \
     --data '{"text":"Test alert"}' \
     $SLACK_WEBHOOK_URL
   ```
2. Check webhook URL is valid
3. Verify webhook is not deleted in Slack workspace
4. Review application logs for error messages

### Email Alerts Not Sending

**Problem:** SMTP connection failures

**Solution:**
1. Test SMTP connection:
   ```bash
   telnet $SMTP_HOST $SMTP_PORT
   ```
2. Verify credentials with manual test:
   ```bash
   npm install nodemailer
   # Create test script
   ```
3. Check firewall allows outbound SMTP
4. Verify email address is not on blocklist

---

**Related Documentation:**
- [API Reference](./api-reference.md) - Endpoints and responses
- [Architecture](./architecture.md) - System design
- [Observability](./observability.md) - Prometheus and Grafana setup
