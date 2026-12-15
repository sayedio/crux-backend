import { Types, type QueryFilter } from 'mongoose';
import { escapeRegex } from '@/core/db/search';
import { offsetPaginate, type SortSpec } from '@/core/db/pagination';
import type { ListUsersQuery, Role, UserSort, UserStatus } from '@/shared';
import { UserModel, type UserRecord } from './user.model';

const USER_SORT_SPECS: Record<UserSort, SortSpec> = {
  '-createdAt': { createdAt: -1, _id: -1 },
  createdAt: { createdAt: 1, _id: 1 },
  name: { name: 1, _id: 1 },
  '-name': { name: -1, _id: -1 },
};

export interface UserAuthState {
  _id: Types.ObjectId;
  role: Role;
  status: UserStatus;
  tokenVersion: number;
}

export interface NewUser {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  createdBy: Types.ObjectId | null;
}

const oid = (id: string | Types.ObjectId): Types.ObjectId =>
  typeof id === 'string' ? new Types.ObjectId(id) : id;

export const userRepository = {
  findById: (id: string) => UserModel.findById(id).lean<UserRecord>().exec(),

  findByEmail: (email: string) => UserModel.findOne({ email }).lean<UserRecord>().exec(),

  findByEmailWithHash: (email: string) =>
    UserModel.findOne({ email }).select('+passwordHash').lean<UserRecord>().exec(),

  findByIdWithHash: (id: string) => UserModel.findById(id).select('+passwordHash').lean<UserRecord>().exec(),

  findAuthState: (id: string) =>
    UserModel.findById(id).select('role status tokenVersion').lean<UserAuthState>().exec(),

  async list(query: ListUsersQuery) {
    const filter: QueryFilter<UserRecord> = {};
    if (query.q) {
      const rx = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ name: rx }, { email: rx }];
    }
    if (query.role?.length) filter.role = { $in: query.role };
    if (query.status?.length) filter.status = { $in: query.status };
    return offsetPaginate<UserRecord, UserRecord>(UserModel, filter, {
      sort: USER_SORT_SPECS[query.sort],
      page: query.page,
      perPage: query.perPage,
    });
  },

  async create(data: NewUser): Promise<UserRecord> {
    const doc = await UserModel.create(data);
    return doc.toObject() as UserRecord;
  },

  updateById: (id: string | Types.ObjectId, set: Partial<UserRecord>, inc?: { tokenVersion: 1 }) =>
    UserModel.findByIdAndUpdate(id, { $set: set, ...(inc && { $inc: inc }) }, { returnDocument: 'after' })
      .lean<UserRecord>()
      .exec(),

  /** Active super admins, optionally excluding one user (for the "last super admin" guard). */
  countActiveSuperAdmins: (excludeId?: string) =>
    UserModel.countDocuments({
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      ...(excludeId && { _id: { $ne: oid(excludeId) } }),
    }).exec(),

  /** Atomically increments and returns the new failed-login count. */
  async incrementFailedLogins(id: Types.ObjectId): Promise<number> {
    const doc = await UserModel.findByIdAndUpdate(
      id,
      { $inc: { failedLoginCount: 1 } },
      { returnDocument: 'after' },
    )
      .select('failedLoginCount')
      .lean<{ failedLoginCount: number }>()
      .exec();
    return doc?.failedLoginCount ?? 0;
  },

  lockAccount: (id: Types.ObjectId, until: Date) =>
    UserModel.updateOne({ _id: id }, { $set: { lockedUntil: until, failedLoginCount: 0 } }).exec(),

  markLoginSuccess: (id: Types.ObjectId, extra: { passwordHash?: string } = {}) =>
    UserModel.updateOne(
      { _id: id },
      { $set: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), ...extra } },
    ).exec(),

  /** Sets a new password and bumps tokenVersion (invalidates every outstanding access token). */
  setPassword: (id: string | Types.ObjectId, passwordHash: string) =>
    UserModel.findByIdAndUpdate(
      id,
      {
        $set: { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: 'after' },
    )
      .lean<UserRecord>()
      .exec(),

  bumpTokenVersion: (id: string | Types.ObjectId) =>
    UserModel.findByIdAndUpdate(id, { $inc: { tokenVersion: 1 } }, { returnDocument: 'after' })
      .lean<UserRecord>()
      .exec(),

  async findRefs(
    ids: (Types.ObjectId | null | undefined)[],
  ): Promise<Map<string, { id: string; name: string }>> {
    const unique = [...new Set(ids.filter((i): i is Types.ObjectId => Boolean(i)).map(String))];
    if (unique.length === 0) return new Map();
    const users = await UserModel.find({ _id: { $in: unique.map((i) => new Types.ObjectId(i)) } })
      .select('name')
      .lean<{ _id: Types.ObjectId; name: string }[]>()
      .exec();
    return new Map(users.map((u) => [String(u._id), { id: String(u._id), name: u.name }]));
  },
};
