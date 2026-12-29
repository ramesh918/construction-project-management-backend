import { z } from 'zod';

const workerRole = z.enum([
  'Mason',
  'Carpenter',
  'Plumber',
  'Electrician',
  'Labourer',
  'Supervisor',
  'Other',
]);

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date format YYYY-MM-DD');

export const createWorkerSchema = z.object({
  name: z.string().min(1),
  role: workerRole,
  phone: z.string().min(1),
  dailyWage: z.number().positive(),
});
export type CreateWorkerBody = z.infer<typeof createWorkerSchema>;

export const updateWorkerSchema = z
  .object({
    name: z.string().min(1).optional(),
    role: workerRole.optional(),
    phone: z.string().min(1).optional(),
    dailyWage: z.number().positive().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(body => Object.keys(body).length > 0, { message: 'At least one field is required' });
export type UpdateWorkerBody = z.infer<typeof updateWorkerSchema>;

export const markAttendanceSchema = z.object({
  projectId: z.string().min(1),
  date: isoDate,
  present: z.boolean(),
});
export type MarkAttendanceBody = z.infer<typeof markAttendanceSchema>;