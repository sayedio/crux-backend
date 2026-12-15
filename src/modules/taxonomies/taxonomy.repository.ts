import { Types, type QueryFilter } from 'mongoose';
import type { TaxonomyType } from '@/shared';
import { TaxonomyModel, type TaxonomyRecord } from './taxonomy.model';

export interface NewTaxonomy {
  type: TaxonomyType;
  key: string;
  label: string;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
  createdBy: Types.ObjectId | null;
}

export const taxonomyRepository = {
  list(filter: { type?: TaxonomyType | undefined; includeInactive: boolean }) {
    const q: QueryFilter<TaxonomyRecord> = {
      ...(filter.type && { type: filter.type }),
      ...(!filter.includeInactive && { isActive: true }),
    };
    return TaxonomyModel.find(q).sort({ type: 1, sortOrder: 1, label: 1 }).lean<TaxonomyRecord[]>().exec();
  },

  findById: (id: string) => TaxonomyModel.findById(id).lean<TaxonomyRecord>().exec(),

  findByTypeKey: (type: TaxonomyType, key: string) =>
    TaxonomyModel.findOne({ type, key }).lean<TaxonomyRecord>().exec(),

  async create(data: NewTaxonomy): Promise<TaxonomyRecord> {
    const doc = await TaxonomyModel.create({ ...data, updatedBy: data.createdBy });
    return doc.toObject() as TaxonomyRecord;
  },

  update: (id: string, set: Partial<TaxonomyRecord>) =>
    TaxonomyModel.findByIdAndUpdate(id, { $set: set }, { returnDocument: 'after' })
      .lean<TaxonomyRecord>()
      .exec(),

  delete: (id: string) => TaxonomyModel.deleteOne({ _id: id }).exec(),

  /** Idempotent upsert used by the seed script. */
  upsertSeed: (type: TaxonomyType, key: string, label: string, sortOrder: number) =>
    TaxonomyModel.updateOne(
      { type, key },
      { $setOnInsert: { type, key, label, sortOrder, isActive: true, description: null } },
      { upsert: true },
    ).exec(),
};
