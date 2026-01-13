import { Hono } from 'hono';
import type { IntegrationsQueueMessage } from '@yoshi-test/utils';

export { CompletionDurableObject } from './durable-objects/completion';

const app = new Hono<{ Bindings: Cloudflare.Env }>();

app.get('/', (c) => {
  return c.json({ message: 'API Worker - yoshi-test' });
});

/**
 * Test endpoint that triggers a workflow in the integrations worker
 * 
 * This demonstrates:
 * 1. Queuing a message to trigger a workflow in another worker
 * 2. The workflow will then use service bindings to notify the Durable Object
 */
app.get('/test', async (c) => {
  const workflowId = `workflow-${Date.now()}`;
  
  console.log(`[API] Triggering workflow: ${workflowId}`);
  
  // Queue message to integrations worker to start the workflow
  const queueMessage: IntegrationsQueueMessage = {
    workflowId,
    type: 'test-workflow',
    payload: {
      initiatedBy: 'api',
      timestamp: new Date().toISOString(),
    },
  };
  
  try {
    await c.env.INTEGRATIONS_QUEUE.send(queueMessage);
    
    console.log(`[API] Successfully queued workflow: ${workflowId}`);
    
    // In local development, also trigger via HTTP since queues don't work between local workers
    let httpTriggerSuccess = false;
    try {
      console.log('[API] Local dev: triggering workflow via HTTP fallback to http://localhost:8788');
      const httpResponse = await fetch('http://localhost:8788/trigger-workflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(queueMessage),
      });
      const httpResult = await httpResponse.json();
      console.log('[API] Local dev: HTTP trigger result:', httpResult);
      httpTriggerSuccess = true;
    } catch (httpError) {
      console.warn('[API] Local dev: HTTP trigger failed (integrations worker may not be running):', httpError);
    }
    
    return c.json({
      success: true,
      message: 'Workflow queued successfully',
      workflowId,
      details: {
        queuedAt: new Date().toISOString(),
        queueMessage,
        httpTriggerSuccess,
      },
    });
  } catch (error) {
    console.error('[API] Error queuing workflow:', error);
    return c.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
});

/**
 * Get completion status for a workflow
 */
app.get('/completion/:workflowId', async (c) => {
  const workflowId = c.req.param('workflowId');
  
  try {
    // Get the Durable Object instance for a fixed ID
    const id = c.env.COMPLETION_DO.idFromName('global');
    const stub = c.env.COMPLETION_DO.get(id);
    
    // Call the getCompletion method
    const response = await stub.fetch(
      new Request(`https://do.internal/getCompletion?workflowId=${workflowId}`)
    );
    
    const result = await response.json();
    return c.json(result);
  } catch (error) {
    console.error('[API] Error getting completion:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
});

/**
 * List all workflow completions
 */
app.get('/completions', async (c) => {
  try {
    const id = c.env.COMPLETION_DO.idFromName('global');
    const stub = c.env.COMPLETION_DO.get(id);
    
    const response = await stub.fetch(new Request('https://do.internal/listCompletions'));
    
    const result = await response.json();
    return c.json(result);
  } catch (error) {
    console.error('[API] Error listing completions:', error);
    return c.json(
      {
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
});

/**
 * Internal endpoint called by integrations worker to notify the Durable Object
 * This demonstrates service binding communication pattern
 */
app.post('/internal/notify-completion', async (c) => {
  const { workflowId } = await c.req.json<{ workflowId: string }>();
  
  console.log(`[API] Internal: Notifying DO of completion for workflow: ${workflowId}`);
  
  try {
    // Get the Durable Object instance
    const id = c.env.COMPLETION_DO.idFromName('global');
    const stub = c.env.COMPLETION_DO.get(id);
    
    // Call the notifyCompletion method
    const response = await stub.fetch(
      new Request('https://do.internal/notifyCompletion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId }),
      })
    );
    
    const result = await response.json();
    console.log(`[API] DO notification result:`, result);
    return c.json(result);
  } catch (error) {
    console.error('[API] Error notifying DO:', error);
    return c.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
});

export default app;
