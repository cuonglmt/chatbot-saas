# Monitoring System Setup Checklist

**Date:** 2026-05-12
**Version:** 1.0.0
**Status:** Ready for Implementation

---

## Pre-Deployment Checklist

### Development Environment
- [ ] Copy `.env.example` to `.env`
- [ ] Set `METRICS_API_KEY=dev-key-123`
- [ ] Leave `SLACK_WEBHOOK_URL` empty (optional)
- [ ] Leave `SMTP_*` variables empty (optional)
- [ ] Run `npm install` to install dependencies
- [ ] Start API: `npm run start:dev`
- [ ] Verify health endpoint: `curl http://localhost:3000/api/v1/health/queue`

### Production Environment
- [ ] Generate strong `METRICS_API_KEY`: `openssl rand -hex 32`
- [ ] Configure `SLACK_WEBHOOK_URL` (mandatory)
- [ ] Configure SMTP variables (mandatory)
- [ ] Set `ALERT_EMAIL_TO` to on-call team email
- [ ] Document all secrets in secure location
- [ ] Test all configurations in staging first

---

## Configuration Verification

### API Key Security
- [ ] METRICS_API_KEY is 32+ characters
- [ ] Key is stored securely (not in version control)
- [ ] Key rotation plan documented
- [ ] Prometheus bearer token matches METRICS_API_KEY

### Slack Integration
- [ ] SLACK_WEBHOOK_URL is valid
- [ ] Webhook points to correct Slack channel
- [ ] Test webhook manually:
  ```bash
  curl -X POST -H 'Content-type: application/json' \
    --data '{"text":"Test alert"}' \
    $SLACK_WEBHOOK_URL
  ```
- [ ] Alert format verified (colors, emoji, fields)

### Email Alerts
- [ ] SMTP credentials are correct
- [ ] SMTP_PORT matches service (587 for TLS, 465 for SSL)
- [ ] Test SMTP connection:
  ```bash
  telnet $SMTP_HOST $SMTP_PORT
  ```
- [ ] Email recipients verified
- [ ] Test email delivery with manual alert

---

## Metrics Collection

### Endpoint Verification
- [ ] Health endpoint accessible: `GET /api/v1/health/queue`
- [ ] Metrics endpoint responds with 200: `curl -H "Authorization: Bearer $KEY" http://localhost:3000/api/v1/metrics`
- [ ] JSON metrics endpoint: `curl -H "Authorization: Bearer $KEY" http://localhost:3000/api/v1/metrics/json`
- [ ] Prometheus format is valid (use `promtool check metrics` if available)

### Queue Metrics
- [ ] At least one job processed to generate metrics
- [ ] Queue depth metric visible: `bull_queue_jobs_waiting`
- [ ] Job processing counter visible: `bull_queue_jobs_processed_total`
- [ ] Metrics update every 15 seconds

---

## Prometheus Integration

### Scrape Configuration
- [ ] Prometheus `prometheus.yml` updated with bearer token
- [ ] Scrape target points to correct API endpoint
- [ ] Scrape interval set to 30 seconds or higher
- [ ] Test target status in Prometheus UI (should be "UP")

### Metrics in Prometheus
- [ ] Wait 2-3 scrape cycles (60-90 seconds)
- [ ] Metrics appear in Prometheus UI
- [ ] Query `bull_queue_jobs_waiting` returns data
- [ ] Metrics history shows data over time

### Alert Rules
- [ ] Alert rules configured in `alerts.yml`
- [ ] Prometheus loaded rules successfully
- [ ] Test alerts trigger correctly:
  - [ ] High failure rate alert
  - [ ] High queue depth alert
  - [ ] No job processing alert

---

## Health Monitoring

### Queue Health Checks
- [ ] Health service initialized on startup
- [ ] Health checks run every 60 seconds
- [ ] Health status endpoint returns valid JSON
- [ ] Status field shows: healthy, degraded, or unhealthy
- [ ] Issues array populated when problems detected

### Health Thresholds
- [ ] Default thresholds reviewed
- [ ] Thresholds match business requirements
- [ ] Custom thresholds documented if modified
- [ ] Alert triggers verified for each threshold

---

## Alert System

### Slack Alerts
- [ ] Alert received in Slack channel on queue issues
- [ ] Alert format includes all required fields
- [ ] Severity colors correct (red=critical, orange=warning)
- [ ] Alert cooldowns preventing spam (5min critical, 30min warning)
- [ ] Alert includes queue metrics in message

### Email Alerts
- [ ] Alert email received for queue issues
- [ ] Email includes all required information
- [ ] Subject line clearly identifies alert type
- [ ] HTML formatting displays correctly
- [ ] Alert delivered to all recipients in ALERT_EMAIL_TO

### Alert Testing
- [ ] Test critical alert (failure rate >1%)
- [ ] Test warning alert (queue depth >1000)
- [ ] Test delay alert (wait time >10s)
- [ ] Verify alert cooldown prevents duplicate alerts

---

## Documentation

### Documentation Links
- [ ] README.md updated with monitoring references
- [ ] Monitoring docs accessible from main README
- [ ] Architecture docs reference monitoring
- [ ] API reference available for developers
- [ ] Troubleshooting guide accessible

### Environment Variable Docs
- [ ] `.env.example` has monitoring section
- [ ] All variables documented with examples
- [ ] Required vs optional variables clear
- [ ] Production examples provided

### Deployment Docs
- [ ] Docker Compose example working
- [ ] Kubernetes YAML example provided
- [ ] Secrets management documented
- [ ] Health probe configuration included

---

## Testing & Validation

### Manual Testing
- [ ] Trigger queue job manually
- [ ] Verify job appears in metrics
- [ ] Check health endpoint reports job processing
- [ ] Confirm metrics update in Prometheus

### Alert Testing
- [ ] Manually trigger unhealthy status
- [ ] Verify alert sent to Slack
- [ ] Verify alert sent via email
- [ ] Check alert cooldown working

### Endpoint Testing
- [ ] `GET /api/v1/metrics` returns Prometheus format
- [ ] `GET /api/v1/metrics/json` returns valid JSON
- [ ] `GET /api/v1/health/queue` returns health status
- [ ] All endpoints respond within <100ms

---

## Operations Runbooks

### On-Call Procedures
- [ ] Alert escalation procedures documented
- [ ] Who to contact for each alert severity
- [ ] Response time SLAs defined
- [ ] Incident response procedures

### Troubleshooting
- [ ] Common issues documented
- [ ] Solutions provided for each issue
- [ ] Debug commands available
- [ ] Log analysis procedures defined

### Metrics Interpretation
- [ ] Team trained on metric meanings
- [ ] Alert thresholds understood
- [ ] Health status levels documented
- [ ] Action items for each status defined

---

## Production Readiness

### Security Checklist
- [ ] METRICS_API_KEY secured and not in version control
- [ ] SMTP passwords stored securely
- [ ] Slack webhook URL secured
- [ ] API key rotation schedule defined
- [ ] Access control verified

### Performance Checklist
- [ ] Metrics collection <1% CPU impact confirmed
- [ ] Health checks <0.5% CPU impact confirmed
- [ ] Alert processing has minimal latency
- [ ] Memory usage stable over 24 hours

### Disaster Recovery
- [ ] Backup of configuration files
- [ ] Recovery procedures documented
- [ ] Alert history archived
- [ ] Rollback plan if monitoring fails

---

## Sign-Off

| Role | Name | Date | Status |
|------|------|------|--------|
| Developer | | | |
| DevOps Engineer | | | |
| Monitoring Engineer | | | |
| Team Lead | | | |

---

## Notes

Add any additional notes or observations from the setup process:

```
[Notes go here]
```

---

**Document Status:** Ready for Implementation
**Last Updated:** 2026-05-12
**Version:** 1.0.0
