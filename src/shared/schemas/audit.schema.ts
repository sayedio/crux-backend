import { z } from 'zod';
import { objectId } from './common.schema';

export const listAuditLogsQuerySchema = z.object({
  entityType: z.enum(['USER', 'DOCTOR', 'PATIENT', 'ASSIGNMENT', 'TAXONOMY', 'SESSION']).optional(),
  entityId: objectId.optional(),
  actorId: objectId.optional(),
  cursor: objectId.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ListAuditLogsQuery = z.output<typeof listAuditLogsQuerySchema>;
