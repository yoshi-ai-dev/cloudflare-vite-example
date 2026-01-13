import { Hono } from 'hono';
import type { IntegrationsQueueMessage } from '@yoshi-test/utils';
import type { TestWorkflowPayload } from './workflows/test-workflow';

export { TestWorkflow } from './workflows/test-workflow';

const app = new Hono<{ Bindings: Cloudflare.Env }>();

app.get('/', (c) => {
  return c.json({ message: 'Integrations Worker - yoshi-test' });
});

/**
 * HTTP endpoint for local development workflow triggering
 * Since queues don't work between local workers, we use HTTP as a fallback
 */
app.post('/trigger-workflow', async (c) => {
  const queueMessage = await c.req.json<IntegrationsQueueMessage>();
  const { workflowId, type, payload } = queueMessage;
  
  console.log(`[Integrations] HTTP trigger received - type: ${type}, workflowId: ${workflowId}`);
  
  try {
    if (type === 'test-workflow') {
      const workflowPayload: TestWorkflowPayload = {
        workflowId,
        initiatedBy: payload.initiatedBy,
        timestamp: payload.timestamp,
      };
      
      const instance = await c.env.TEST_WORKFLOW.create({
        id: workflowId,
        params: workflowPayload,
      });
      
      console.log(`[Integrations] Started workflow instance via HTTP: ${instance.id}`);
      
      return c.json({
        success: true,
        workflowId: instance.id,
        message: 'Workflow started successfully',
      });
    } else {
      console.warn(`[Integrations] Unknown message type: ${type}`);
      return c.json({ success: false, error: 'Unknown workflow type' }, { status: 400 });
    }
  } catch (error) {
    console.error('[Integrations] Error starting workflow via HTTP:', error);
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
 * Special endpoint to handle notifications to the Durable Object in the API worker
 * This is called by the workflow via service binding
 */
app.post('/notify-do', async (c) => {
  const { workflowId } = await c.req.json<{ workflowId: string }>();
  
  console.log(`[Integrations] Received request to notify DO for workflow: ${workflowId}`);
  
  try {
    // Forward the request to the API worker's Durable Object endpoint
    // In a real app, you might get the DO directly if you have a binding
    // But here we're demonstrating service-to-service communication
    const response = await c.env.API_SERVICE.fetch(
      new Request('https://api.internal/internal/notify-completion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId }),
      })
    );
    
    const result = await response.json();
    return c.json(result);
  } catch (error) {
    console.error('[Integrations] Error forwarding to DO:', error);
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
 * Queue consumer handler
 * Receives messages from the integrations queue and triggers workflows
 */
export default {
  ...app,
  
  async queue(batch: MessageBatch<IntegrationsQueueMessage>, env: Cloudflare.Env): Promise<void> {
    console.log(`[Integrations] Processing queue batch with ${batch.messages.length} messages`);
    
    for (const message of batch.messages) {
      try {
        const { workflowId, type, payload } = message.body;
        
        console.log(`[Integrations] Processing message - type: ${type}, workflowId: ${workflowId}`);
        
        if (type === 'test-workflow') {
          // Trigger the test workflow
          const workflowPayload: TestWorkflowPayload = {
            workflowId,
            initiatedBy: payload.initiatedBy,
            timestamp: payload.timestamp,
          };
          
          const instance = await env.TEST_WORKFLOW.create({
            id: workflowId,
            params: workflowPayload,
          });
          
          console.log(`[Integrations] Started workflow instance: ${instance.id}`);
        } else {
          console.warn(`[Integrations] Unknown message type: ${type}`);
        }
        
        message.ack();
      } catch (error) {
        console.error('[Integrations] Error processing message:', error);
        message.retry();
      }
    }
  },
};
