import { DurableObject } from 'cloudflare:workers';

/**
 * CompletionDurableObject tracks workflow completion status
 * and can be called by the integrations worker via service binding
 */
export class CompletionDurableObject extends DurableObject {
  private completions: Map<string, { timestamp: string; status: string }>;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.completions = new Map();
  }

  /**
   * Called by the integrations worker workflow to notify completion
   */
  async notifyCompletion(workflowId: string): Promise<{ success: boolean; message: string }> {
    console.log(`[CompletionDO] Received completion notification for workflow: ${workflowId}`);
    
    const completion = {
      timestamp: new Date().toISOString(),
      status: 'completed',
    };
    
    this.completions.set(workflowId, completion);
    
    // Persist to storage
    await this.ctx.storage.put(`completion:${workflowId}`, completion);
    
    console.log(`[CompletionDO] Stored completion for ${workflowId}:`, completion);
    
    return {
      success: true,
      message: `Workflow ${workflowId} completion recorded`,
    };
  }

  /**
   * Get completion status for a workflow
   */
  async getCompletion(workflowId: string): Promise<{ timestamp: string; status: string } | null> {
    // Check memory first
    const memCompletion = this.completions.get(workflowId);
    if (memCompletion) {
      return memCompletion;
    }
    
    // Check storage
    const storedCompletion = await this.ctx.storage.get<{ timestamp: string; status: string }>(
      `completion:${workflowId}`
    );
    
    if (storedCompletion) {
      this.completions.set(workflowId, storedCompletion);
      return storedCompletion;
    }
    
    return null;
  }

  /**
   * List all completions
   */
  async listCompletions(): Promise<Array<{ workflowId: string; timestamp: string; status: string }>> {
    const entries = await this.ctx.storage.list({ prefix: 'completion:' });
    const results: Array<{ workflowId: string; timestamp: string; status: string }> = [];
    
    for (const [key, value] of entries) {
      const workflowId = key.replace('completion:', '');
      results.push({
        workflowId,
        ...(value as { timestamp: string; status: string }),
      });
    }
    
    return results;
  }

  /**
   * Fetch handler to handle HTTP requests to the Durable Object
   */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    
    try {
      if (url.pathname === '/notifyCompletion' && request.method === 'POST') {
        const body = await request.json<{ workflowId: string }>();
        const result = await this.notifyCompletion(body.workflowId);
        return Response.json(result);
      }
      
      if (url.pathname === '/getCompletion' && request.method === 'GET') {
        const workflowId = url.searchParams.get('workflowId');
        if (!workflowId) {
          return Response.json({ error: 'workflowId required' }, { status: 400 });
        }
        const result = await this.getCompletion(workflowId);
        return Response.json({ completion: result });
      }
      
      if (url.pathname === '/listCompletions' && request.method === 'GET') {
        const result = await this.listCompletions();
        return Response.json({ completions: result });
      }
      
      return Response.json({ error: 'Not found' }, { status: 404 });
    } catch (error) {
      console.error('[CompletionDO] Error handling request:', error);
      return Response.json(
        { error: error instanceof Error ? error.message : 'Unknown error' },
        { status: 500 }
      );
    }
  }
}
