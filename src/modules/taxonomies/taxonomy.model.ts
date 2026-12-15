import { model, Schema, type Types } from 'mongoose';
import { TAXONOMY_TYPES, type TaxonomyType } from '@/shared';
import { auditFieldsPlugin, type AuditFields } from '@/core/db/plugins/audit-fields.plugin';

export interface TaxonomyRecord extends AuditFields {
  _id: Types.ObjectId;
  type: TaxonomyType;
  key: string;
  label: string;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const taxonomySchema = new Schema<TaxonomyRecord>(
  {
    type: { type: String, enum: TAXONOMY_TYPES, required: true },
    key: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
      match: /^[a-z0-9]+(-[a-z0-9]+)*$/,
    },
    label: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    description: { type: String, default: null, trim: true, maxlength: 300 },
    isActive: { type: Boolean, required: true, default: true },
    sortOrder: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, versionKey: false },
);
taxonomySchema.plugin(auditFieldsPlugin);

taxonomySchema.index({ type: 1, key: 1 }, { name: 'uniq_type_key', unique: true });
taxonomySchema.index({ type: 1, isActive: 1, sortOrder: 1 }, { name: 'type_active_order' });

export const TaxonomyModel = model<TaxonomyRecord>('Taxonomy', taxonomySchema);
