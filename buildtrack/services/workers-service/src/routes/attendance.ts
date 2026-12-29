import { Hono } from 'hono';
import type { AppBindings } from '../lib/lambda-context';
import { markAttendanceSchema } from '../schemas/worker.schema';
import { ok, fail } from '../lib/response';
// import { markAttendance } from '../services/attendance.service';
// Add to the existing import line:
import { markAttendance, getWorkerAttendance, getProjectAttendance } from '../services/attendance.service';

export const attendanceRoute: Hono<AppBindings> = new Hono<AppBindings>();

attendanceRoute.post('/:id/attendance', async c => {
  const parsed = markAttendanceSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid attendance payload', 400);
  }

  const markedBy = c.env?.event?.requestContext?.authorizer?.sub ?? 'unknown';
  const record = await markAttendance(c.req.param('id'), parsed.data, markedBy);

  return ok(c, record, 'Attendance marked', 201);
});

attendanceRoute.get('/:id/attendance', async c => {
  const records = await getWorkerAttendance(c.req.param('id'));
  return ok(c, records);
});

attendanceRoute.get('/attendance/by-project/:projectId', async c => {
  const result = await getProjectAttendance(c.req.param('projectId'));
  return ok(c, result);
});