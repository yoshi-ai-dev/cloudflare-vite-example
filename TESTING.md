# Testing Guide

## Quick Start

1. **Install dependencies**:
   ```bash
   cd yoshi-test
   pnpm install
   ```

2. **Start both workers** (in separate terminals):
   
   Terminal 1 - API Worker:
   ```bash
   pnpm dev:api
   ```
   
   Terminal 2 - Integrations Worker:
   ```bash
   pnpm dev:integrations
   ```

3. **Trigger a test workflow**:
   ```bash
   curl http://localhost:8787/test
   ```

## Expected Behavior

### API Worker (Terminal 1) should show:
```
[API] Triggering workflow: workflow-1736789234567
[API] Successfully queued workflow: workflow-1736789234567
[API] Local dev: triggering workflow via HTTP fallback to http://localhost:8788
[API] Local dev: HTTP trigger result: { success: true, ... }
```

### Integrations Worker (Terminal 2) should show:
```
[Integrations] HTTP trigger received - type: test-workflow, workflowId: workflow-1736789234567
[Integrations] Started workflow instance via HTTP: workflow-1736789234567
[TestWorkflow] Started workflow: workflow-1736789234567
[TestWorkflow] Initiated by: api at 2025-01-13T...
[TestWorkflow] Doing some work for workflow-1736789234567...
[TestWorkflow] Work completed for workflow-1736789234567
[TestWorkflow] Notifying completion to API worker's Durable Object...
[Integrations] Received request to notify DO for workflow: workflow-1736789234567
[TestWorkflow] Notification result: { success: true, message: ... }
[TestWorkflow] Workflow workflow-1736789234567 completed successfully
```

### API Worker should also show (from the workflow callback):
```
[API] Internal: Notifying DO of completion for workflow: workflow-1736789234567
[CompletionDO] Received completion notification for workflow: workflow-1736789234567
[CompletionDO] Stored completion for workflow-1736789234567: { timestamp: ..., status: 'completed' }
[API] DO notification result: { success: true, message: ... }
```

## Check Completion Status

Get a specific workflow's status:
```bash
curl http://localhost:8787/completion/workflow-1736789234567
```

Response:
```json
{
  "completion": {
    "timestamp": "2025-01-13T...",
    "status": "completed"
  }
}
```

List all completions:
```bash
curl http://localhost:8787/completions
```

Response:
```json
{
  "completions": [
    {
      "workflowId": "workflow-1736789234567",
      "timestamp": "2025-01-13T...",
      "status": "completed"
    }
  ]
}
```

## Troubleshooting

### No logs in integrations worker?

**Problem**: When you call `/test`, the API worker says it triggered the workflow but you don't see logs in the integrations worker.

**Solution**: This was the original issue! The problem is that Cloudflare Queues don't work between separate local worker processes. We've added an HTTP fallback:

1. The API worker queues the message (for production compatibility)
2. The API worker **also** calls `http://localhost:8788/trigger-workflow` (local dev fallback)
3. The integrations worker handles the HTTP request and starts the workflow

**Make sure both workers are running!**

### Connection refused error?

If you see `fetch failed` or `ECONNREFUSED` errors, make sure both workers are running on their respective ports:
- API: `http://localhost:8787`
- Integrations: `http://localhost:8788`

### Port already in use?

If you see port conflict errors, check for other processes:
```bash
lsof -i :8787  # Check API port
lsof -i :8788  # Check integrations port
```

Kill any conflicting processes or change the ports in the package.json scripts.

## Architecture Flow

```
1. curl /test
   ↓
2. API Worker
   ├─ Queue message (for production)
   └─ HTTP POST to localhost:8788 (local dev fallback)
   ↓
3. Integrations Worker (/trigger-workflow endpoint)
   └─ Start workflow
   ↓
4. Test Workflow
   ├─ Step 1: Simulate work (sleep 2s)
   └─ Step 2: Notify completion via service binding
   ↓
5. Integrations Worker (/notify-do endpoint)
   └─ Forward to API Service
   ↓
6. API Worker (/internal/notify-completion)
   └─ Call Durable Object
   ↓
7. Completion Durable Object
   └─ Store completion in storage
```

## Why the HTTP Fallback?

From the Cloudflare docs and yoshi codebase pattern:

> When running locally with `vite dev`, Cloudflare Queues don't work between separate worker processes. This is a known limitation of local development.

The solution is to:
1. Keep the queue code (so it works in production)
2. Add HTTP fallback (so it works locally)

This is the same pattern used in the full yoshi application - see `apps/api/src/workflows/create-entity/steps/06-trigger-sync-accounts.ts`.

## Production Deployment

In production (when deployed to Cloudflare):
- The queue will work natively
- The HTTP fallback will still be called, but it's harmless
- You could add an environment check to skip HTTP in production if desired

## Key Files

- **API Worker Entry**: `apps/api/src/index.ts`
  - `/test` route (line ~19-65)
  - `/internal/notify-completion` route (line ~112-145)
  
- **Integrations Worker Entry**: `apps/integrations/src/index.ts`
  - `/trigger-workflow` route (line ~14-48) ← HTTP fallback endpoint
  - `/notify-do` route (line ~54-78)
  - Queue consumer (line ~80-115)
  
- **Workflow**: `apps/integrations/src/workflows/test-workflow.ts`
  - Complete workflow implementation with steps
  
- **Durable Object**: `apps/api/src/durable-objects/completion.ts`
  - Stores workflow completion status

Enjoy exploring the Cloudflare Workers patterns!
