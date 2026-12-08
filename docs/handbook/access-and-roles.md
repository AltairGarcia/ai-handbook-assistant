# Access and roles

## Groups per workspace
Each workspace has its own groups named exp-name-role, for example contributors and readers. Access is always given through the groups, never to individual accounts, so onboarding and removal are one change.

## Service-scoped roles
Roles are scoped to the service you requested. Examples: Cognitive Services OpenAI User for the model endpoint, Search Index Data Reader for the search index, Storage Blob Data Contributor for storage. There is no standing Owner or Contributor at resource group or subscription scope.

## Asking for more access
Elevation is a separate request with its own approval. A request that asks for owner or admin rights is rejected by the guardrails, and the requester must send a new request that explains the need.

## Joiners and leavers
The business owner asks the platform team to add or remove members. Members who have not logged in for more than 30 days are proposed for access removal, and a platform approver decides.
