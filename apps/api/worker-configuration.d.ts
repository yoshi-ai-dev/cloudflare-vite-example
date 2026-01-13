interface CloudflareBindings {
  INTEGRATIONS_QUEUE: Queue<import('@yoshi-test/utils').IntegrationsQueueMessage>;
  COMPLETION_DO: DurableObjectNamespace<import('./src/durable-objects/completion').CompletionDurableObject>;
}
