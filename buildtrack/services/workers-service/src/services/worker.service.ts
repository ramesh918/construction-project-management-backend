import { PutItemCommand,QueryCommand } from '@aws-sdk/client-dynamodb';
import { marshall } from '@aws-sdk/util-dynamodb';
import { v4 as uuid } from 'uuid';
import { dynamoClient, dynamoConfig, workerKey } from '../lib/dynamo';
import type { CreateWorkerBody } from '../schemas/worker.schema';
import type { Worker } from '../../../../shared/types';

// Add to the existing import block at the top of the file:
import { GetItemCommand } from '@aws-sdk/client-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';

// Add to the existing import block:
import { UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { AppError } from '../lib/errors';
import type { UpdateWorkerBody } from '../schemas/worker.schema';

export async function createWorker(input: CreateWorkerBody): Promise<Worker> {
  const worker: Worker = {
    id: uuid(),
    ...input,
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  await dynamoClient.send(
    new PutItemCommand({
      TableName: dynamoConfig.tableName(),
      Item: marshall({ ...workerKey(worker.id), ...worker, GSI1PK: 'WORKER', GSI1SK: worker.createdAt }),
    }),
  );

  return worker;
}

export async function listWorkers(isActiveFilter?: boolean): Promise<Worker[]> {
  const result = await dynamoClient.send(
    new QueryCommand({
      TableName: dynamoConfig.tableName(),
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: marshall({ ':pk': 'WORKER' }),
    }),
  );

  const workers = (result.Items ?? []).map(item => unmarshall(item) as Worker);
  if (isActiveFilter === undefined) {
    return workers;
  }
  return workers.filter(w => w.isActive === isActiveFilter);
}

export async function getWorker(id: string): Promise<Worker | null> {
  const result = await dynamoClient.send(
    new GetItemCommand({
      TableName: dynamoConfig.tableName(),
      Key: marshall(workerKey(id)),
    }),
  );

  return result.Item ? (unmarshall(result.Item) as Worker) : null;
}

export async function updateWorker(id: string, input: UpdateWorkerBody): Promise<Worker> {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const setClauses = Object.entries(input).map(([field, value], i) => {
    names[`#f${i}`] = field;
    values[`:v${i}`] = value;
    return `#f${i} = :v${i}`;
  });

  try {
    const result = await dynamoClient.send(
      new UpdateItemCommand({
        TableName: dynamoConfig.tableName(),
        Key: marshall(workerKey(id)),
        UpdateExpression: `SET ${setClauses.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: marshall(values),
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      }),
    );
    return unmarshall(result.Attributes!) as Worker;
  } catch (err: any) {
    if (err.name === 'ConditionalCheckFailedException') {
      throw new AppError(404, 'Worker not found');
    }
    throw err;
  }
}