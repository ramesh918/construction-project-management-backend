// Add to the existing import block:
import { GetItemCommand, QueryCommand, TransactWriteItemsCommand,  } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { dynamoClient, dynamoConfig, workerKey, attendanceKey, costSummaryKey } from '../lib/dynamo';
import { AppError } from '../lib/errors';
import type { MarkAttendanceBody } from '../schemas/worker.schema';
import type { AttendanceRecord, Worker } from '../../../../shared/types';
// Add to the existing import line:


export async function markAttendance(
  workerId: string,
  input: MarkAttendanceBody,
  markedBy: string,
): Promise<AttendanceRecord> {
  const { projectId, date, present } = input;

  const workerResult = await dynamoClient.send(
    new GetItemCommand({ TableName: dynamoConfig.tableName(), Key: marshall(workerKey(workerId)) }),
  );
  if (!workerResult.Item) {
    throw new AppError(404, 'Worker not found');
  }
  const worker = unmarshall(workerResult.Item) as Worker;

  const cost = present ? worker.dailyWage : 0;
  const markedAt = new Date().toISOString();
  const record: AttendanceRecord = {
    workerId,
    workerName: worker.name,
    projectId,
    date,
    present,
    cost,
    markedBy,
    markedAt,
  };

  try {
    await dynamoClient.send(
      new TransactWriteItemsCommand({
        TransactItems: [
          {
            Put: {
              TableName: dynamoConfig.tableName(),
              Item: marshall({ ...attendanceKey(workerId, date, projectId), ...record }),
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          {
            Update: {
              TableName: dynamoConfig.tableName(),
              Key: marshall(costSummaryKey(projectId)),
              UpdateExpression: 'ADD labourCost :cost SET updatedAt = :now',
              ExpressionAttributeValues: marshall({ ':cost': cost, ':now': markedAt }),
              ConditionExpression: 'attribute_exists(PK)',
            },
          },
        ],
      }),
    );
  } catch (err: any) {
    if (err.name === 'TransactionCanceledException') {
      const reasons: Array<{ Code?: string }> = err.CancellationReasons ?? [];
      if (reasons[0]?.Code === 'ConditionalCheckFailed') {
        throw new AppError(409, 'Attendance already marked for this worker on this project/date');
      }
      throw new AppError(404, 'Project not found');
    }
    throw err;
  }

  return record;
}

export async function getWorkerAttendance(workerId: string): Promise<AttendanceRecord[]> {
  const result = await dynamoClient.send(
    new QueryCommand({
      TableName: dynamoConfig.tableName(),
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: marshall({
        ':pk': `WORKER#${workerId}`,
        ':skPrefix': 'ATTENDANCE#',
      }),
    }),
  );

  return (result.Items ?? []).map(item => unmarshall(item) as AttendanceRecord);
}

export interface ProjectAttendance {
  records: AttendanceRecord[];
  totalLabourCost: number;
}

export async function getProjectAttendance(projectId: string): Promise<ProjectAttendance> {
  const result = await dynamoClient.send(
    new QueryCommand({
      TableName: dynamoConfig.tableName(),
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
      ExpressionAttributeValues: marshall({
        ':pk': `PROJECT#${projectId}`,
        ':skPrefix': 'ATTENDANCE#',
      }),
    }),
  );

  const records = (result.Items ?? []).map(item => unmarshall(item) as AttendanceRecord);
  const totalLabourCost = records.reduce((sum, r) => sum + r.cost, 0);

  return { records, totalLabourCost };
}