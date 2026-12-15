import type { Model } from 'mongoose';
import { CounterModel } from './counter.model';
import { SessionModel } from '@/modules/auth/session.model';
import { UserModel } from '@/modules/users/user.model';

/** Every Mongoose model in the app. Used by scripts (index sync) and tests. */
export function allModels(): Model<never>[] {
  return [CounterModel, UserModel, SessionModel] as unknown as Model<never>[];
}
