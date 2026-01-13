# yoshi-test

A simplified example monorepo demonstrating Cloudflare Workers patterns using:
- **Workflows** - Long-running, durable execution
- **Queues** - Async message passing between workers
- **Durable Objects** - Stateful coordination and storage
- **Service Bindings** - Inter-worker communication
- **Vite Plugin** - Modern development experience

This is a broken-down example of patterns used in the larger yoshi application.

## Architecture

```
┌─────────────────┐
│   API Worker    │
│   (Port 8787)   │
└────────┬────────┘
         │
         │ 1. Queue message
         ▼
┌─────────────────────┐
│ Integrations Queue  │
└────────┬────────────┘
         │
         │ 2. Trigger
         ▼
┌──────────────────────┐
│ Integrations Worker  │
│   (Port 8788)        │
│                      │
│ ┌──────────────────┐ │
│ │  Test Workflow   │ │
│ └──────────────────┘ │
└──────────┬───────────┘
           │
           │ 3. Service Binding
           ▼
┌─────────────────────┐
│    API Worker       │
│                     │
│ ┌─────────────────┐ │
│ │ Completion DO   │ │
│ └─────────────────┘ │
└─────────────────────┘
```

## Project Structure

```
yoshi-test/
├── apps/
│   ├── api/                    # API Worker
│   │   ├── src/
│   │   │   ├── index.ts        # Hono app with /test route
│   │   │   └── durable-objects/
│   │   │       └── completion.ts   # Completion tracking DO
│   │   ├── vite.config.ts      # Vite + Cloudflare plugin
│   │   └── wrangler.jsonc      # Worker config with DO & queue producer
│   └── integrations/           # Integrations Worker
│       ├── src/
│       │   ├── index.ts        # Queue consumer & service binding handler
│       │   └── workflows/
│       │       └── test-workflow.ts  # Workflow implementation
│       ├── vite.config.ts      # Vite + Cloudflare plugin
│       └── wrangler.jsonc      # Worker config with workflow & queue consumer
└── packages/
    └── utils/                  # Shared types
        └── src/
            └── index.ts        # IntegrationsQueueMessage type
```

## Setup

1. Install dependencies:
```bash
cd yoshi-test
pnpm install
```

2. Start both workers in separate terminals:

Terminal 1 - API Worker:
```bash
pnpm dev:api
```

Terminal 2 - Integrations Worker:
```bash
pnpm dev:integrations
```

## Usage

### Trigger a workflow

Call the test endpoint to queue a workflow:
```bash
curl http://localhost:8787/test
```

This will:
1. Create a message in the integrations queue
2. **Local dev only**: Also triggers via HTTP fallback (since queues don't work between local workers)
3. The integrations worker receives the trigger and starts the workflow
4. The workflow does some work (sleeps for 2 seconds)
5. The workflow uses service binding to notify the API worker's Durable Object
6. The Durable Object records the completion

**Note**: In local development, you'll see the workflow triggered via HTTP at `http://localhost:8788/trigger-workflow`. In production, the queue would work natively.

### Check workflow completion

Get a specific workflow's completion status:
```bash
curl http://localhost:8787/completion/workflow-1234567890
```

List all completions:
```bash
curl http://localhost:8787/completions
```

## Local Development Notes

**Important**: When running locally with `vite dev`, Cloudflare Queues don't work between separate worker processes. This is a known limitation of local development.

**Solution**: The code includes an HTTP fallback for local development:
- API worker queues the message (for production compatibility)
- API worker also calls `http://localhost:8788/trigger-workflow` (local fallback)
- Integrations worker handles both queue messages (production) and HTTP requests (local dev)

In production (deployed to Cloudflare), only the queue mechanism is used.

## Key Patterns Demonstrated

### 1. Queue-based Workflow Triggering (with local dev HTTP fallback)
**File:** `apps/api/src/index.ts` (line 19-58)

The `/test` endpoint sends a message to the integrations queue:
```typescript
const queueMessage: IntegrationsQueueMessage = {
  workflowId,
  type: 'test-workflow',
  payload: { /* ... */ },
};
await c.env.INTEGRATIONS_QUEUE.send(queueMessage);
```

### 2. Workflow Definition
**File:** `apps/integrations/src/workflows/test-workflow.ts`

Workflows use steps for durability and automatic retries:
```typescript
export class TestWorkflow {
  async run(event: WorkflowEvent<TestWorkflowPayload>, step: WorkflowStep, env: Cloudflare.Env) {
    await step.do('simulate-work', async () => {
      // Work that survives restarts
    });
    
    await step.do('notify-completion', async () => {
      // Service binding call to API worker
    });
  }
}
```

### 3. Queue Consumer
**File:** `apps/integrations/src/index.ts` (line 52-81)

The integrations worker consumes queue messages:
```typescript
async queue(batch: MessageBatch<IntegrationsQueueMessage>, env: Cloudflare.Env) {
  for (const message of batch.messages) {
    const instance = await env.TEST_WORKFLOW.create({
      id: workflowId,
      params: workflowPayload,
    });
    message.ack();
  }
}
```

### 4. Service Bindings
**File:** `apps/integrations/wrangler.jsonc` (line 22-26)

Service bindings allow direct worker-to-worker communication:
```jsonc
"services": [
  {
    "binding": "API_SERVICE",
    "service": "api"
  }
]
```

Usage in workflow:
```typescript
const response = await env.API_SERVICE.fetch(
  new Request('https://api.internal/notify-do', { /* ... */ })
);
```

### 5. Durable Object
**File:** `apps/api/src/durable-objects/completion.ts`

Durable Objects provide stateful, strongly consistent storage:
```typescript
export class CompletionDurableObject extends DurableObject {
  async notifyCompletion(workflowId: string) {
    await this.ctx.storage.put(`completion:${workflowId}`, completion);
    return { success: true };
  }
}
```

### 6. Vite Plugin Configuration
**File:** `apps/api/vite.config.ts`

Using the official Cloudflare Vite plugin:
```typescript
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [
    cloudflare({
      persistState: true,
      viteEnvironment: { name: 'ssr' },
    }),
  ],
});
```

## Wrangler Configuration Highlights

### API Worker (`apps/api/wrangler.jsonc`)
```jsonc
{
  "queues": {
    "producers": [{
      "queue": "integrations-queue-development",
      "binding": "INTEGRATIONS_QUEUE"
    }]
  },
  "durable_objects": {
    "bindings": [{
      "name": "COMPLETION_DO",
      "class_name": "CompletionDurableObject"
    }]
  }
}
```

### Integrations Worker (`apps/integrations/wrangler.jsonc`)
```jsonc
{
  "queues": {
    "consumers": [{
      "queue": "integrations-queue-development"
    }]
  },
  "workflows": [{
    "name": "test-workflow-development",
    "binding": "TEST_WORKFLOW",
    "class_name": "TestWorkflow"
  }],
  "services": [{
    "binding": "API_SERVICE",
    "service": "api"
  }]
}
```

## How It Works

1. **Request arrives** at `GET /test` in the API worker
2. **Queue message** is sent to `integrations-queue-development`
3. **Queue consumer** in integrations worker receives the message
4. **Workflow starts** via `env.TEST_WORKFLOW.create()`
5. **Workflow executes** steps:
   - Simulates work with a 2-second sleep
   - Calls API worker via service binding
6. **Service binding** forwards request to API worker's internal endpoint
7. **API worker** routes to Durable Object
8. **Durable Object** stores completion status
9. **Query endpoints** allow checking completion status

## Differences from Full Yoshi App

This simplified example removes:
- Database (Hyperdrive, Drizzle ORM)
- Authentication (Better Auth)
- External APIs (Plaid, Method, Spade)
- Complex workflow orchestration
- Observability (Sentry, OpenTelemetry)
- Multiple environments (staging, production)
- R2 storage
- Cron triggers

It focuses purely on the worker communication patterns:
- Workflows
- Queues
- Durable Objects
- Service Bindings

## Related Documentation

- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Cloudflare Workflows](https://developers.cloudflare.com/workflows/)
- [Cloudflare Queues](https://developers.cloudflare.com/queues/)
- [Durable Objects](https://developers.cloudflare.com/durable-objects/)
- [Cloudflare Vite Plugin](https://developers.cloudflare.com/workers/vite-plugin/)
- [Service Bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)
