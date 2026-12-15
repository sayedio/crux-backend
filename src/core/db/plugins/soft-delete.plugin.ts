import { Schema, type Aggregate, type Query, type Types } from 'mongoose';

export interface SoftDeleteFields {
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
}

/**
 * Adds `isDeleted`, `deletedAt`, `deletedBy` and makes every read/update/aggregate skip deleted rows,
 * unless the caller passes `{ withDeleted: true }` as a query option. All partial indexes rely on the
 * injected `isDeleted:false` predicate.
 */
export function softDeletePlugin(schema: Schema): void {
  schema.add({
    isDeleted: { type: Boolean, default: false, required: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  });

  async function excludeDeleted(this: Query<unknown, unknown>): Promise<void> {
    if (this.getOptions()['withDeleted'] === true) return;
    if (this.getFilter()['isDeleted'] !== undefined) return;
    this.where({ isDeleted: false });
  }

  schema.pre(
    ['find', 'findOne', 'findOneAndUpdate', 'countDocuments', 'updateOne', 'updateMany'],
    excludeDeleted,
  );

  schema.pre('aggregate', async function (this: Aggregate<unknown>): Promise<void> {
    if (this.options['withDeleted'] === true) return;
    this.pipeline().unshift({ $match: { isDeleted: false } });
  });
}
