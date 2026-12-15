import { Types, type QueryFilter } from 'mongoose';
import { cursorPaginate } from '@/core/db/pagination';
import type { ListAuditLogsQuery } from '@/shared';
import { AuditLogModel, type AuditLogRecord } from './audit.model';

export type NewAuditLog = Omit<AuditLogRecord, '_id' | 'createdAt'>;

export const auditRepository = {
  async insert(entry: NewAuditLog): Promise<void> {
    await AuditLogModel.create(entry);
  },

  list(q: ListAuditLogsQuery) {
    const filter: QueryFilter<AuditLogRecord> = {
      ...(q.entityType && { entityType: q.entityType }),
      ...(q.entityId && { entityId: new Types.ObjectId(q.entityId) }),
      ...(q.actorId && { actorId: new Types.ObjectId(q.actorId) }),
    };
    return cursorPaginate<AuditLogRecord, AuditLogRecord>(AuditLogModel, filter, {
      limit: q.limit,
      cursor: q.cursor,
    });
  },
};
