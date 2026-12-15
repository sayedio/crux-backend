import { z } from 'zod';
import { DOCTOR_SORTS, DOCTOR_STATUSES } from '../enums';
import {
  csv,
  csvKeys,
  dateOrder,
  email,
  filterDate,
  minMax,
  objectId,
  page,
  perPage,
  personName,
  phone,
  searchQ,
  versionField,
} from './common.schema';

/** Taxonomy key reference (kebab-case). */
export const taxonomyKeyRef = z.string().regex(/^[a-z0-9-]{2,60}$/, { error: 'Invalid key' });

// NOTE: no `.default()` in this field map: PATCH schemas derive from it, and Zod 4 defaults would
// silently reset omitted fields. Defaults are added only in create schemas.
const doctorFields = {
  name: personName,
  specialization: taxonomyKeyRef,
  hospital: z.string().trim().min(2, { error: 'Enter at least 2 characters' }).max(120),
  phone,
  email,
  status: z.enum(DOCTOR_STATUSES),
};

export const createDoctorSchema = z.strictObject({
  ...doctorFields,
  status: doctorFields.status.default('ACTIVE'),
});
export type CreateDoctorInput = z.output<typeof createDoctorSchema>;

export const updateDoctorSchema = z
  .strictObject(doctorFields)
  .partial()
  .extend({ version: versionField })
  .refine((v) => Object.keys(v).length > 1, { error: 'Change at least one field' });
export type UpdateDoctorInput = z.output<typeof updateDoctorSchema>;

export const doctorIdParams = z.object({ doctorId: objectId });
export const doctorPatientParams = z.object({ doctorId: objectId, patientId: objectId });

const hospitalKeys = z
  .string()
  .transform((s) => [
    ...new Set(
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ])
  .pipe(z.array(z.string().regex(/^[a-z0-9-]{1,120}$/)).max(20))
  .optional();

export const listDoctorsQueryShape = z.object({
  q: searchQ,
  specialization: csvKeys(),
  hospital: hospitalKeys,
  status: csv(DOCTOR_STATUSES),
  createdFrom: filterDate.optional(),
  createdTo: filterDate.optional(),
  minPatients: z.coerce.number().int().min(0).optional(),
  maxPatients: z.coerce.number().int().min(0).optional(),
  sort: z.enum(DOCTOR_SORTS).default('-createdAt'),
  page,
  perPage,
});
export const listDoctorsQuerySchema = listDoctorsQueryShape
  .refine(dateOrder('createdFrom', 'createdTo'), {
    error: '"Created to" must not be before "Created from"',
    path: ['createdTo'],
  })
  .refine(minMax('minPatients', 'maxPatients'), {
    error: 'Maximum must not be less than minimum',
    path: ['maxPatients'],
  });
export type ListDoctorsQuery = z.output<typeof listDoctorsQuerySchema>;

export const doctorOptionsQuerySchema = z.object({
  q: searchQ,
  limit: z.coerce.number().int().min(1).max(20).default(10),
  excludePatientId: objectId.optional(),
});
export type DoctorOptionsQuery = z.output<typeof doctorOptionsQuerySchema>;
