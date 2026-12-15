import type { Model, ProjectionType, QueryFilter } from 'mongoose';
import type { CursorMeta, PaginationMeta } from '@/shared';

export type SortSpec = Record<string, 1 | -1>;

export interface OffsetPage<TItem> {
  items: TItem[];
  pagination: PaginationMeta;
}

export async function offsetPaginate<TDoc, TItem>(
  model: Model<TDoc>,
  filter: QueryFilter<TDoc>,
  options: { sort: SortSpec; page: number; perPage: number; projection?: ProjectionType<TDoc> },
): Promise<OffsetPage<TItem>> {
  const { sort, page, perPage, projection } = options;
  const [items, total] = await Promise.all([
    model
      .find(filter, projection)
      .sort(sort)
      .skip((page - 1) * perPage)
      .limit(perPage)
      .lean<TItem[]>()
      .exec(),
    model.countDocuments(filter).exec(),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  return {
    items,
    pagination: {
      page,
      perPage,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
}

export interface CursorPage<TItem> {
  items: TItem[];
  cursor: CursorMeta;
}

/** `_id`-descending cursor pagination (ObjectIds are time-ordered). Fetches limit+1 to detect a next page. */
export async function cursorPaginate<TDoc, TItem extends { _id: unknown }>(
  model: Model<TDoc>,
  filter: QueryFilter<TDoc>,
  options: { limit: number; cursor?: string | undefined },
): Promise<CursorPage<TItem>> {
  const { limit, cursor } = options;
  const finalFilter = (cursor ? { $and: [filter, { _id: { $lt: cursor } }] } : filter) as QueryFilter<TDoc>;
  const rows = await model
    .find(finalFilter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean<TItem[]>()
    .exec();
  const hasNextPage = rows.length > limit;
  const items = hasNextPage ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return {
    items,
    cursor: { limit, hasNextPage, nextCursor: hasNextPage && last ? String(last._id) : null },
  };
}
