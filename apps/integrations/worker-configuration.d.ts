interface CloudflareBindings {
  TEST_WORKFLOW: Workflow<import('./src/workflows/test-workflow').TestWorkflow>;
  API_SERVICE: Fetcher;
}
