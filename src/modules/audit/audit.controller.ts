import type { Request, Response } from 'express';
import { sendCursor } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import { listAuditLogsQuerySchema } from '@/shared';
import { auditService } from './audit.service';

export const auditController = {
  async list(req: Request, res: Response) {
    const query = getValidated(req, 'query', listAuditLogsQuerySchema);
    const { items, cursor } = await auditService.list(query);
    sendCursor(res, { message: 'Audit logs retrieved', items, cursor });
  },
};
