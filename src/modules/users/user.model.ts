import { model, Schema, type Types } from 'mongoose';
import { ROLES, USER_STATUSES, type Role, type UserStatus } from '@/shared';

export interface UserRecord {
  _id: Types.ObjectId;
  name: string;
  email: string;
  /** Only present when explicitly selected (`+passwordHash`). */
  passwordHash?: string;
  role: Role;
  status: UserStatus;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  passwordChangedAt: Date;
  tokenVersion: number;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserRecord>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: USER_STATUSES, required: true, default: 'ACTIVE' },
    failedLoginCount: { type: Number, required: true, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, required: true, default: () => new Date() },
    tokenVersion: { type: Number, required: true, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);

userSchema.index({ email: 1 }, { name: 'uniq_email', unique: true });
userSchema.index({ role: 1, status: 1 }, { name: 'role_status' });
userSchema.index({ createdAt: -1 }, { name: 'created_desc' });

export const UserModel = model<UserRecord>('User', userSchema);
