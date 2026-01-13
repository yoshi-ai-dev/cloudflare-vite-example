import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';

export type TestWorkflowPayload = {
  workflowId: string;
  initiatedBy: string;
  timestamp: string;
};

/**
 * TestWorkflow demonstrates a simple workflow that:
 * 1. Receives a message from the queue
 * 2. Does some work (simulated with a sleep)
 * 3. Uses service binding to notify the API worker's Durable Object
 */
export class TestWorkflow {
  async run(event: WorkflowEvent<TestWorkflowPayload>, step: WorkflowStep, env: Cloudflare.Env) {
    const { workflowId, initiatedBy, timestamp } = event.payload;

    console.log(`[TestWorkflow] Started workflow: ${workflowId}`);
    console.log(`[TestWorkflow] Initiated by: ${initiatedBy} at ${timestamp}`);

    // Step 1: Simulate some work
    await step.do('simulate-work', async () => {
      console.log(`[TestWorkflow] Doing some work for ${workflowId}...`);
      // In a real workflow, you might fetch data, process it, etc.
      await step.sleep('wait-2-seconds', '2 seconds');
      console.log(`[TestWorkflow] Work completed for ${workflowId}`);
      return { status: 'work-completed' };
    });

    // Step 2: Notify the API worker's Durable Object via service binding
    const notificationResult = await step.do('notify-completion', async () => {
      console.log(`[TestWorkflow] Notifying completion to API worker's Durable Object...`);

      try {
        // Use service binding to call the API worker
        // The API worker will route this to the Durable Object
        const response = await env.API_SERVICE.fetch(
          new Request('https://api.internal/notify-do', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workflowId }),
          })
        );

        const result = await response.json();
        console.log(`[TestWorkflow] Notification result:`, result);
        return result;
      } catch (error) {
        console.error('[TestWorkflow] Error notifying completion:', error);
        throw error;
      }
    });

    console.log(`[TestWorkflow] Workflow ${workflowId} completed successfully`);

    return {
      workflowId,
      status: 'completed',
      completedAt: new Date().toISOString(),
      notificationResult,
    };
  }
}
