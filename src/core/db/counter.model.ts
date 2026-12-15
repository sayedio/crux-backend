import { model, Schema, type ClientSession } from 'mongoose';

interface CounterDoc {
  _id: string;
  seq: number;
}

const counterSchema = new Schema<CounterDoc>(
  { _id: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } },
  { versionKey: false },
);

export const CounterModel = model<CounterDoc>('Counter', counterSchema);

export type SequenceName = 'doctor' | 'patient';

/**
 * Atomic increment. Intentionally used OUTSIDE transactions: gaps in codes are acceptable and counter
 * contention must not lengthen transactions.
 */
export async function nextSequence(name: SequenceName, session?: ClientSession): Promise<number> {
  const doc = await CounterModel.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', ...(session && { session }) },
  )
    .lean<CounterDoc>()
    .exec();
  return doc.seq;
}

/** `formatCode('DR', 42)` → `DR-000042` */
export const formatCode = (prefix: 'DR' | 'PT', n: number): string =>
  `${prefix}-${String(n).padStart(6, '0')}`;
