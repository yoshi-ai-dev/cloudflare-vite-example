/**
 * Shared types for the yoshi-test monorepo
 */

/**
 * Message structure for the integrations queue
 */
export type IntegrationsQueueMessage = {
  workflowId: string;
  type: 'test-workflow';
  payload: {
    initiatedBy: string;
    timestamp: string;
  };
};
