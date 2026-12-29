import { DynamoDBClient } from '@aws-sdk/client-dynamodb';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const dynamoConfig = {
  tableName: () => requireEnv('TABLE_NAME'),
};

// Region is inferred automatically from the Lambda execution environment (AWS_REGION)
export const dynamoClient = new DynamoDBClient({});

export const workerKey = (id: string) => ({ PK: `WORKER#${id}`, SK: 'PROFILE' });

export const attendanceKey = (workerId: string, date: string, projectId: string) => ({
  PK: `WORKER#${workerId}`,
  SK: `ATTENDANCE#${date}#${projectId}`,
  GSI1PK: `PROJECT#${projectId}`,
  GSI1SK: `ATTENDANCE#${date}#${workerId}`,
  GSI2PK: `DATE#${date}`,
  GSI2SK: `ATTENDANCE#${projectId}#${workerId}`,
});

// This service doesn't own the cost-summary item (projects-service does, per
// its own lib/dynamo.ts) — but promts/tableDetails.md §3.2 explicitly calls for
// workers-service to ADD labourCost onto it on every attendance mark (Step 10).
// Each service keeps its own copy of whichever key builders it needs to touch,
// same as everything else in lib/ — there's no shared module.
export const costSummaryKey = (projectId: string) => ({ PK: `PROJECT#${projectId}`, SK: 'COST#SUMMARY' });