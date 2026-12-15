import type { AuditLogDto, ListAuditLogsQuery } from '@/shared';
import { userRepository } from '../users/user.repository';
import type { AuditLogRecord } from './audit.model';
import { auditRepository } from './audit.repository';

export const auditService = {
  async list(query: ListAuditLogsQuery) {
    const { items, cursor } = await auditRepository.list(query);
    const actors = await userRepository.findRefs(items.map((i) => i.actorId));
    const dtos: AuditLogDto[] = items.map((r: AuditLogRecord) => ({
      id: String(r._id),
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId ? String(r.entityId) : null,
      entityCode: r.entityCode,
      summary: r.summary,
      actor: r.actorId ? (actors.get(String(r.actorId)) ?? null) : null,
      createdAt: r.createdAt.toISOString(),
    }));
    return { items: dtos, cursor };
  },
};
