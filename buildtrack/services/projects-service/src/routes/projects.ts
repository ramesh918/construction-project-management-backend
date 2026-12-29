import { Hono } from 'hono';
import {
  PutItemCommand,
  QueryCommand,
  UpdateItemCommand,
  TransactWriteItemsCommand,
} from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { v4 as uuid } from 'uuid';
import { dynamoClient, dynamoConfig, projectKey, costSummaryKey } from '../lib/dynamo';
import { computeCostSummary } from '../lib/cost-summary';
import { createProjectSchema, updateProjectSchema } from '../schemas/project.schema';
import { ok, fail,withCors } from '../lib/response';
import { AppError } from '../lib/errors';
import type { Project, ProjectCostSummary, PaginatedResponse } from '../../../../shared/types';

export const projectsRoute: Hono = new Hono();

projectsRoute.post('/', async c => {
  const parsed = createProjectSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid project payload', 400);
  }

  const now = new Date().toISOString();
  const id = uuid();

  const project: Project = {
    id,
    ...parsed.data,
    status: 'Planning',
    documents: [],
    createdAt: now,
    updatedAt: now,
  };

  const costSummary: ProjectCostSummary = {
    projectId: id,
    labourCost: 0,
    materialCost: 0,
    otherCost: 0,
    totalCost: 0,
    budget: project.budget,
    remaining: project.budget,
    isOverBudget: false,
    updatedAt: now,
  };

  await dynamoClient.send(
    new PutItemCommand({
      TableName: dynamoConfig.tableName(),
      Item: marshall({ ...projectKey(id), ...project, GSI1PK: 'PROJECT', GSI1SK: now }),
    }),
  );

  await dynamoClient.send(
    new PutItemCommand({
      TableName: dynamoConfig.tableName(),
      Item: marshall({ ...costSummaryKey(id), ...costSummary }),
    }),
  );

  return ok(c, project, 'Project created', 201);
});

projectsRoute.get('/:id', async c => {
  const id = c.req.param('id');

  const result = await dynamoClient.send(
    new QueryCommand({
      TableName: dynamoConfig.tableName(),
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: marshall({ ':pk': projectKey(id).PK }),
    }),
  );

  const items = result.Items ?? [];
  const profileItem = items.find(item => item.SK?.S === 'PROFILE');
  const costSummaryItem = items.find(item => item.SK?.S === 'COST#SUMMARY');

  if (!profileItem) {
    return fail(c, 'Project not found', 404);
  }

  const project = unmarshall(profileItem) as Project;
  const costSummary = costSummaryItem
    ? computeCostSummary(unmarshall(costSummaryItem) as ProjectCostSummary)
    : undefined;

  return ok(c, { ...project, costSummary });
});

projectsRoute.get('/', async c => {
  const statusFilter = c.req.query('status');
  const limit = Number(c.req.query('limit') ?? 20);
  const cursor = c.req.query('lastEvaluatedKey');
  const exclusiveStartKey = cursor
    ? (JSON.parse(Buffer.from(cursor, 'base64').toString('utf-8')) as Record<string, unknown>)
    : undefined;

  const result = await dynamoClient.send(
   new QueryCommand({
  TableName: dynamoConfig.tableName(),
  IndexName: 'GSI1',
  KeyConditionExpression: 'GSI1PK = :pk',
  FilterExpression: statusFilter ? '#status = :status' : undefined,
  ExpressionAttributeNames: statusFilter ? { '#status': 'status' } : undefined,
  ExpressionAttributeValues: marshall(
    statusFilter ? { ':pk': 'PROJECT', ':status': statusFilter } : { ':pk': 'PROJECT' },
  ),
  Limit: limit,
  ExclusiveStartKey: exclusiveStartKey as never,
  ScanIndexForward: false, // newest first, since GSI1SK = createdAt
})
  );

  const projects = (result.Items ?? []).map(item => unmarshall(item) as Project);
  const lastEvaluatedKey = result.LastEvaluatedKey
    ? Buffer.from(JSON.stringify(result.LastEvaluatedKey)).toString('base64')
    : undefined;

  const body: PaginatedResponse<Project> = {
    success: true,
    data: projects,
    count: projects.length,
    lastEvaluatedKey,
  };
  withCors(c);
  return c.json(body);
});

projectsRoute.patch('/:id', async c => {
  const id = c.req.param('id');
  const parsed = updateProjectSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid update payload', 400);
  }

  const updates = { ...parsed.data, updatedAt: new Date().toISOString() };
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const setClauses = Object.entries(updates).map(([field, value], i) => {
    names[`#f${i}`] = field;
    values[`:v${i}`] = value;
    return `#f${i} = :v${i}`;
  });

  let result;
  try {
    result = await dynamoClient.send(
      new UpdateItemCommand({
        TableName: dynamoConfig.tableName(),
        Key: marshall(projectKey(id)),
        UpdateExpression: `SET ${setClauses.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: marshall(values),
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      }),
    );
  } catch (err: any) {
    if (err.name === 'ConditionalCheckFailedException') {
      throw new AppError(404, 'Project not found');
    }
    throw err;
  }

  if (parsed.data.budget !== undefined) {
    await dynamoClient.send(
      new UpdateItemCommand({
        TableName: dynamoConfig.tableName(),
        Key: marshall(costSummaryKey(id)),
        UpdateExpression: 'SET budget = :budget, updatedAt = :now',
        ExpressionAttributeValues: marshall({
          ':budget': parsed.data.budget,
          ':now': updates.updatedAt,
        }),
        ConditionExpression: 'attribute_exists(PK)',
      }),
    );
  }

  return ok(c, unmarshall(result.Attributes!) as Project, 'Project updated');
});

projectsRoute.delete('/:id', async c => {
  const id = c.req.param('id');

  try {
    await dynamoClient.send(
      new TransactWriteItemsCommand({
        TransactItems: [
          {
            Delete: {
              TableName: dynamoConfig.tableName(),
              Key: marshall(projectKey(id)),
              ConditionExpression: 'attribute_exists(PK)',
            },
          },
          {
            Delete: {
              TableName: dynamoConfig.tableName(),
              Key: marshall(costSummaryKey(id)),
            },
          },
        ],
      }),
    );
  } catch (err: any) {
    if (err.name === 'TransactionCanceledException') {
      throw new AppError(404, 'Project not found');
    }
    throw err;
  }

  return ok(c, null, 'Project deleted');
});
