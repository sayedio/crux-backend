import type { Role } from '../enums';

export const PERMISSIONS = {
  DOCTOR_READ: 'doctor:read',
  DOCTOR_CREATE: 'doctor:create',
  DOCTOR_UPDATE: 'doctor:update',
  DOCTOR_DELETE: 'doctor:delete',
  PATIENT_READ: 'patient:read',
  PATIENT_CREATE: 'patient:create',
  PATIENT_UPDATE: 'patient:update',
  PATIENT_DELETE: 'patient:delete',
  ASSIGNMENT_MANAGE: 'assignment:manage',
  ANALYTICS_READ: 'analytics:read',
  TAXONOMY_READ: 'taxonomy:read',
  TAXONOMY_MANAGE: 'taxonomy:manage',
  AUDIT_READ: 'audit:read',
  USER_READ: 'user:read',
  USER_MANAGE: 'user:manage',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ALL: readonly Permission[] = Object.values(PERMISSIONS);
const READ_ONLY: readonly Permission[] = ['doctor:read', 'patient:read', 'analytics:read', 'taxonomy:read'];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  SUPER_ADMIN: ALL,
  ADMIN: ALL.filter((p) => !p.startsWith('user:')),
  VIEWER: READ_ONLY,
};

export const hasPermission = (role: Role, permission: Permission): boolean =>
  ROLE_PERMISSIONS[role].includes(permission);
