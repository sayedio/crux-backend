import type { Response } from 'express';
import type { ApiSuccessResponse, CursorMeta, PaginationMeta } from '@/shared';

interface SendOptions<TData, TMeta> {
  message: string;
  data?: TData;
  meta?: TMeta;
  statusCode?: number;
}

export function sendSuccess<TData = undefined, TMeta = undefined>(
  res: Response,
  { message, data, meta, statusCode = 200 }: SendOptions<TData, TMeta>,
): void {
  const body: ApiSuccessResponse<TData, TMeta> = {
    success: true,
    statusCode,
    message,
    ...(data !== undefined && { data }),
    ...(meta !== undefined && { meta }),
  };
  res.status(statusCode).json(body);
}

export function sendCreated<TData>(
  res: Response,
  { message, data, location }: { message: string; data: TData; location?: string },
): void {
  if (location) res.location(location);
  sendSuccess(res, { message, data, statusCode: 201 });
}

export function sendPaginated<TItem>(
  res: Response,
  { message, items, pagination }: { message: string; items: TItem[]; pagination: PaginationMeta },
): void {
  sendSuccess(res, { message, data: items, meta: { pagination } });
}

export function sendCursor<TItem>(
  res: Response,
  { message, items, cursor }: { message: string; items: TItem[]; cursor: CursorMeta },
): void {
  sendSuccess(res, { message, data: items, meta: { cursor } });
}
