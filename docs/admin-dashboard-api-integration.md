# Admin Dashboard API Integration Guide

**Version:** 1.0.0
**Last Updated:** 2026-05-12
**Base URL:** `http://localhost:3000/api/v1/admin/dashboard`

---

## Table of Contents

1. [Authentication](#authentication)
2. [API Endpoints](#api-endpoints)
3. [Request/Response Examples](#requestresponse-examples)
4. [Error Handling](#error-handling)
5. [Integration Examples](#integration-examples)
6. [Best Practices](#best-practices)

---

## Authentication

All admin dashboard APIs are protected by API key authentication.

### Headers

```http
X-Admin-API-Key: your-admin-api-key-here
```

### Environment Variables

Add to your `.env`:

```bash
ADMIN_API_KEY=your-secure-random-key-here
```

**Generate secure key:**
```bash
openssl rand -hex 32
```

### Development Mode

In development (`NODE_ENV=development`), API key is optional if not configured.

---

## API Endpoints

### 1. Get Dashboard Metrics

Comprehensive metrics including conversations, messages, sync stats, queue health, and inbox breakdown.

**Endpoint:** `GET /api/v1/admin/dashboard/metrics`

**Response:**
```typescript
{
  conversations: {
    total: number;
    open: number;
    resolved: number;
    today: number;
    resolvedRate: string; // e.g., "85.5%"
  };
  messages: {
    total: number;
    incoming: number;
    outgoing: number;
    today: number;
    aiGenerated: number;
    aiRate: string; // e.g., "45.2%"
  };
  sync: {
    total: number;
    completed: number;
    failed: number;
    running: number;
    successRate: string; // e.g., "98.5%"
    avgDurationMs: number;
  };
  queue: {
    status: 'healthy' | 'degraded' | 'unhealthy';
    metrics: {
      waiting: number;
      active: number;
      completed: number;
      failed: number;
      delayed: number;
    };
  };
  inboxes: Array<{
    inboxId: string;
    conversationCount: number;
    messageCount: number;
  }>;
  timestamp: string; // ISO 8601
}
```

---

### 2. Get Sync Status

Real-time synchronization status and statistics.

**Endpoint:** `GET /api/v1/admin/dashboard/sync/status`

**Response:**
```typescript
{
  isRunning: boolean;
  currentJobId: string | null;
  lastSuccessfulSync: {
    id: string;
    startedAt: string;
    completedAt: string;
    conversationsSync: number;
    messagesSync: number;
    durationMs: number;
  } | null;
  nextScheduledSync: string; // ISO 8601
  statistics: {
    total: number;
    completed: number;
    failed: number;
    running: number;
    successRate: string;
    avgDurationMs: number;
  };
  status: 'running' | 'idle' | 'never_run';
}
```

---

### 3. Get Sync History

Historical sync executions with pagination.

**Endpoint:** `GET /api/v1/admin/dashboard/sync/history?limit=50`

**Query Parameters:**
- `limit` (optional): Number of records to return (default: 50)

**Response:**
```typescript
{
  history: Array<{
    id: string;
    organizationId: string;
    status: 'running' | 'completed' | 'failed';
    startedAt: string;
    completedAt: string | null;
    conversationsSync: number;
    messagesSync: number;
    durationMs: number | null;
    errors: string[];
  }>;
  statistics: {
    total: number;
    completed: number;
    failed: number;
    running: number;
    successRate: string;
    avgDurationMs: number;
  };
  totalRecords: number;
}
```

---

### 4. Trigger Manual Sync

Start a synchronization job manually.

**Endpoint:** `POST /api/v1/admin/dashboard/sync/trigger`

**Response (202 Accepted):**
```typescript
{
  success: boolean;
  message: string;
  jobId: string;
  executionId: string;
  status: 'accepted' | 'rejected';
}
```

**Rejection Response:**
```typescript
{
  success: false;
  message: 'Sync job already running';
  status: 'rejected';
}
```

---

### 5. Force Unlock Sync

Release sync lock in case of stuck job (admin only).

**Endpoint:** `POST /api/v1/admin/dashboard/sync/unlock`

**Response:**
```typescript
{
  success: boolean;
  message: string;
}
```

---

### 6. Get System Health

Overall system health including queue and database status.

**Endpoint:** `GET /api/v1/admin/dashboard/health`

**Response:**
```typescript
{
  queue: {
    status: 'healthy' | 'degraded' | 'unhealthy';
    metrics: {
      waiting: number;
      active: number;
      completed: number;
      failed: number;
      delayed: number;
    };
  };
  database: {
    healthy: boolean;
    responseTime: number;
    status: 'fast' | 'normal' | 'slow' | 'error';
    error?: string;
  };
  timestamp: string;
  overallStatus: 'healthy' | 'degraded' | 'unhealthy';
}
```

---

### 7. Get Chart Data

Historical trend data for visualizations.

**Endpoint:** `GET /api/v1/admin/dashboard/charts?days=7`

**Query Parameters:**
- `days` (optional): Number of days to include (default: 7)

**Response:**
```typescript
{
  syncDuration: Array<{
    timestamp: string;
    duration: number; // seconds
  }>;
  successFailure: {
    completed: number;
    failed: number;
    running: number;
  };
  messageSync: Array<{
    timestamp: string;
    messages: number;
    conversations: number;
  }>;
}
```

---

## Request/Response Examples

### Example 1: Get Dashboard Metrics

**cURL:**
```bash
curl -X GET 'http://localhost:3000/api/v1/admin/dashboard/metrics' \
  -H 'X-Admin-API-Key: your-api-key'
```

**JavaScript (Fetch API):**
```javascript
const response = await fetch('http://localhost:3000/api/v1/admin/dashboard/metrics', {
  headers: {
    'X-Admin-API-Key': 'your-api-key'
  }
});

const data = await response.json();
console.log('Dashboard metrics:', data);
```

**React Hook:**
```typescript
import { useState, useEffect } from 'react';

function useDashboardMetrics() {
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetch('/api/v1/admin/dashboard/metrics', {
      headers: { 'X-Admin-API-Key': process.env.REACT_APP_ADMIN_API_KEY }
    })
      .then(res => res.json())
      .then(data => {
        setMetrics(data);
        setLoading(false);
      })
      .catch(err => {
        setError(err);
        setLoading(false);
      });
  }, []);

  return { metrics, loading, error };
}
```

---

### Example 2: Trigger Manual Sync

**cURL:**
```bash
curl -X POST 'http://localhost:3000/api/v1/admin/dashboard/sync/trigger' \
  -H 'X-Admin-API-Key: your-api-key'
```

**JavaScript:**
```javascript
async function triggerSync() {
  const response = await fetch('/api/v1/admin/dashboard/sync/trigger', {
    method: 'POST',
    headers: {
      'X-Admin-API-Key': 'your-api-key'
    }
  });

  const result = await response.json();

  if (result.success) {
    console.log('Sync triggered:', result.jobId);
    // Poll status endpoint to check progress
    pollSyncStatus(result.jobId);
  } else {
    console.log('Sync rejected:', result.message);
  }
}

async function pollSyncStatus(jobId) {
  const interval = setInterval(async () => {
    const response = await fetch('/api/v1/admin/dashboard/sync/status', {
      headers: { 'X-Admin-API-Key': 'your-api-key' }
    });

    const status = await response.json();

    if (!status.isRunning) {
      clearInterval(interval);
      console.log('Sync completed');
      // Refresh metrics
      refreshDashboard();
    }
  }, 5000); // Poll every 5 seconds
}
```

---

### Example 3: Real-time Status Updates

**React Component with Auto-refresh:**
```typescript
import React, { useState, useEffect } from 'react';

function SyncStatusCard() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    // Initial fetch
    fetchStatus();

    // Refresh every 10 seconds
    const interval = setInterval(fetchStatus, 10000);

    return () => clearInterval(interval);
  }, []);

  async function fetchStatus() {
    const response = await fetch('/api/v1/admin/dashboard/sync/status', {
      headers: { 'X-Admin-API-Key': process.env.REACT_APP_ADMIN_API_KEY }
    });
    const data = await response.json();
    setStatus(data);
  }

  if (!status) return <div>Loading...</div>;

  return (
    <div className="sync-status-card">
      <h3>Sync Status</h3>
      <p>Status: {status.status}</p>
      {status.isRunning && <p>Job ID: {status.currentJobId}</p>}
      {status.lastSuccessfulSync && (
        <div>
          <p>Last sync: {new Date(status.lastSuccessfulSync.completedAt).toLocaleString()}</p>
          <p>Conversations: {status.lastSuccessfulSync.conversationsSync}</p>
          <p>Messages: {status.lastSuccessfulSync.messagesSync}</p>
        </div>
      )}
    </div>
  );
}
```

---

## Error Handling

### Standard Error Response

```typescript
{
  statusCode: number;
  message: string;
  error: string;
}
```

### Common Error Codes

| Status Code | Error | Description |
|-------------|-------|-------------|
| 401 | Unauthorized | Missing or invalid API key |
| 403 | Forbidden | Insufficient permissions |
| 404 | Not Found | Endpoint or resource not found |
| 409 | Conflict | Operation conflicts with current state (e.g., sync already running) |
| 500 | Internal Server Error | Unexpected server error |

### Error Handling Example

```typescript
async function fetchWithErrorHandling(url: string) {
  try {
    const response = await fetch(url, {
      headers: { 'X-Admin-API-Key': apiKey }
    });

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error('Authentication failed. Check API key.');
      } else if (response.status === 409) {
        const error = await response.json();
        throw new Error(error.message);
      } else {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    }

    return await response.json();
  } catch (error) {
    console.error('API Error:', error);
    throw error;
  }
}
```

---

## Integration Examples

### Vue.js Dashboard

```vue
<template>
  <div class="admin-dashboard">
    <h1>Admin Dashboard</h1>

    <!-- Metrics Cards -->
    <div class="metrics-grid">
      <div class="card">
        <h3>Conversations</h3>
        <p class="big-number">{{ metrics?.conversations.total || 0 }}</p>
        <p>{{ metrics?.conversations.open || 0 }} open</p>
      </div>

      <div class="card">
        <h3>Messages</h3>
        <p class="big-number">{{ metrics?.messages.total || 0 }}</p>
        <p>AI: {{ metrics?.messages.aiRate || '0%' }}</p>
      </div>

      <div class="card">
        <h3>Sync Success Rate</h3>
        <p class="big-number">{{ metrics?.sync.successRate || '0%' }}</p>
        <button @click="triggerSync" :disabled="syncing">
          {{ syncing ? 'Syncing...' : 'Sync Now' }}
        </button>
      </div>
    </div>

    <!-- Charts -->
    <div class="charts">
      <canvas ref="syncChart"></canvas>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { Chart } from 'chart.js';

const metrics = ref(null);
const syncing = ref(false);
const apiKey = import.meta.env.VITE_ADMIN_API_KEY;

onMounted(() => {
  fetchMetrics();
  setInterval(fetchMetrics, 30000); // Refresh every 30s
});

async function fetchMetrics() {
  const response = await fetch('/api/v1/admin/dashboard/metrics', {
    headers: { 'X-Admin-API-Key': apiKey }
  });
  metrics.value = await response.json();
}

async function triggerSync() {
  syncing.value = true;
  const response = await fetch('/api/v1/admin/dashboard/sync/trigger', {
    method: 'POST',
    headers: { 'X-Admin-API-Key': apiKey }
  });
  const result = await response.json();

  if (result.success) {
    // Poll until complete
    const interval = setInterval(async () => {
      const status = await fetch('/api/v1/admin/dashboard/sync/status', {
        headers: { 'X-Admin-API-Key': apiKey }
      }).then(r => r.json());

      if (!status.isRunning) {
        clearInterval(interval);
        syncing.value = false;
        fetchMetrics();
      }
    }, 5000);
  } else {
    syncing.value = false;
    alert(result.message);
  }
}
</script>
```

---

### Next.js API Route Proxy

```typescript
// pages/api/admin/[...path].ts
import type { NextApiRequest, NextApiResponse } from 'next';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const { path } = req.query;
  const apiPath = Array.isArray(path) ? path.join('/') : path;

  const response = await fetch(`http://localhost:3000/api/v1/admin/dashboard/${apiPath}`, {
    method: req.method,
    headers: {
      'X-Admin-API-Key': process.env.ADMIN_API_KEY!,
      'Content-Type': 'application/json',
    },
    body: req.method !== 'GET' ? JSON.stringify(req.body) : undefined,
  });

  const data = await response.json();
  res.status(response.status).json(data);
}
```

---

## Best Practices

### 1. API Key Security

✅ **DO:**
- Store API keys in environment variables
- Use different keys for dev/staging/production
- Rotate keys regularly
- Never commit keys to git

❌ **DON'T:**
- Hardcode keys in frontend code
- Share keys via insecure channels
- Use same key across environments

### 2. Polling vs WebSockets

**For real-time updates:**
- Sync status: Poll every 5-10 seconds during active sync
- Metrics: Poll every 30-60 seconds
- Charts: Refresh on user request or every 5 minutes

**Future enhancement:** WebSocket for real-time push updates

### 3. Error Handling

- Always handle 401 errors (re-authenticate)
- Implement exponential backoff for retries
- Show user-friendly error messages
- Log errors to monitoring service

### 4. Performance

- Cache metric responses client-side (30s-60s)
- Use pagination for history endpoint
- Lazy load chart data
- Implement request cancellation

### 5. User Experience

- Show loading states
- Disable buttons during operations
- Provide visual feedback for sync progress
- Display timestamps in user timezone

---

## API Client Library (Optional)

```typescript
// admin-api-client.ts
class AdminDashboardClient {
  constructor(private baseUrl: string, private apiKey: string) {}

  private async request(endpoint: string, options: RequestInit = {}) {
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      headers: {
        'X-Admin-API-Key': this.apiKey,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`API Error: ${response.status} ${response.statusText}`);
    }

    return response.json();
  }

  async getMetrics() {
    return this.request('/metrics');
  }

  async getSyncStatus() {
    return this.request('/sync/status');
  }

  async getSyncHistory(limit = 50) {
    return this.request(`/sync/history?limit=${limit}`);
  }

  async triggerSync() {
    return this.request('/sync/trigger', { method: 'POST' });
  }

  async forceUnlock() {
    return this.request('/sync/unlock', { method: 'POST' });
  }

  async getHealth() {
    return this.request('/health');
  }

  async getCharts(days = 7) {
    return this.request(`/charts?days=${days}`);
  }
}

// Usage
const client = new AdminDashboardClient(
  'http://localhost:3000/api/v1/admin/dashboard',
  process.env.ADMIN_API_KEY
);

const metrics = await client.getMetrics();
```

---

## Support

**Documentation:**
- Backend Implementation: `/plans/260512-2007-production-hardening-automation/phase-05-admin-dashboard.md`
- System Architecture: `/docs/system-architecture.md`

**Testing:**
- Use Postman/Insomnia for API testing
- Sample Postman collection available in `/docs/postman/`

**Troubleshooting:**
1. Verify API key is set correctly
2. Check network requests in browser DevTools
3. Review backend logs for errors
4. Test with cURL first

---

**Version History:**
- v1.0.0 (2026-05-12): Initial API documentation
  - 7 endpoints documented
  - Request/response examples
  - Integration examples for React, Vue, Next.js
  - Best practices guide

---

**Status:** Production Ready ✅
**Tested:** Backend APIs implemented ✅
**Frontend:** Requires implementation by frontend team
