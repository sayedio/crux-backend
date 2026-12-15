import { z } from 'zod';
import { BLOOD_GROUPS, CARE_STATUSES, GENDERS, PATIENT_SORTS, SEVERITIES } from '../enums';
import {
  csv,
  csvKeys,
  dateOrder,
  email,
  filterDate,
  isNotFuture,
  isPastAndAgeOk,
  minMax,
  objectId,
  page,
  perPage,
  personName,
  phone,
  searchQ,
  versionField,
} from './common.schema';
import { taxonomyKeyRef } from './doctor.schema';

const addressField = z.string().trim().max(120);

const patientFields = {
  name: personName,
  dateOfBirth: z.iso.date().refine(isPastAndAgeOk, { error: 'Enter a past date (age 0 to 130)' }),
  gender: z.enum(GENDERS),
  phone,
  email: email.nullable(),
  bloodGroup: z.enum(BLOOD_GROUPS).nullable(),
  address: z
    .strictObject({
      line1: addressField,
      city: addressField,
      state: addressField,
      postalCode: addressField,
      country: addressField,
    })
    .partial()
    .nullable(),
  condition: taxonomyKeyRef,
  severity: z.enum(SEVERITIES),
  careStatus: z.enum(CARE_STATUSES),
  intakeDate: z.iso.date().refine(isNotFuture, { error: 'Intake date cannot be in the future' }),
  dischargedAt: z.iso.date().nullable(),
  notes: z.string().trim().max(2000).nullable(),
};

interface DischargeShape {
  careStatus?: (typeof CARE_STATUSES)[number] | undefined;
  dischargedAt?: string | null | undefined;
  intakeDate?: string | undefined;
}

/** DISCHARGED ⇔ dischargedAt, and dischargedAt ≥ intakeDate. Used for create (full document). */
const dischargeRules = (v: DischargeShape, ctx: z.RefinementCtx): void => {
  const isDischarged = v.careStatus === 'DISCHARGED';
  if (isDischarged && !v.dischargedAt) {
    ctx.addIssue({
      code: 'custom',
      path: ['dischargedAt'],
      message: 'Discharge date is required when the patient is discharged',
    });
  }
  if (!isDischarged && v.dischargedAt) {
    ctx.addIssue({
      code: 'custom',
      path: ['dischargedAt'],
      message: 'Discharge date is only allowed when the patient is discharged',
    });
  }
  if (v.dischargedAt && v.intakeDate && v.dischargedAt < v.intakeDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['dischargedAt'],
      message: 'Discharge date cannot be before the intake date',
    });
  }
};

/** Partial documents: only check what is present (the service re-checks the merged document). */
const dischargeRulesPartial = (v: DischargeShape, ctx: z.RefinementCtx): void => {
  if (v.dischargedAt && v.careStatus && v.careStatus !== 'DISCHARGED') {
    ctx.addIssue({
      code: 'custom',
      path: ['dischargedAt'],
      message: 'Discharge date is only allowed when the patient is discharged',
    });
  }
  if (v.dischargedAt && v.intakeDate && v.dischargedAt < v.intakeDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['dischargedAt'],
      message: 'Discharge date cannot be before the intake date',
    });
  }
};

const patientCreateShape = {
  ...patientFields,
  email: patientFields.email.optional(),
  bloodGroup: patientFields.bloodGroup.optional(),
  address: patientFields.address.optional(),
  notes: patientFields.notes.optional(),
  dischargedAt: patientFields.dischargedAt.optional(),
  severity: patientFields.severity.default('LOW'),
  careStatus: patientFields.careStatus.default('OUTPATIENT'),
  intakeDate: patientFields.intakeDate.optional(), // server defaults to today
};

export const createPatientUnderDoctorSchema = z.strictObject(patientCreateShape).superRefine(dischargeRules);
export type CreatePatientUnderDoctorInput = z.output<typeof createPatientUnderDoctorSchema>;

export const createPatientSchema = z
  .strictObject({ ...patientCreateShape, doctorIds: z.array(objectId).max(10).default([]) })
  .superRefine(dischargeRules);
export type CreatePatientInput = z.output<typeof createPatientSchema>;

export const updatePatientSchema = z
  .strictObject(patientFields)
  .partial()
  .extend({ version: versionField })
  .refine((v) => Object.keys(v).length > 1, { error: 'Change at least one field' })
  .superRefine(dischargeRulesPartial);
export type UpdatePatientInput = z.output<typeof updatePatientSchema>;

export const patientIdParams = z.object({ patientId: objectId });

export const listPatientsQueryShape = z.object({
  q: searchQ,
  condition: csvKeys(),
  severity: csv(SEVERITIES),
  careStatus: csv(CARE_STATUSES),
  gender: csv(GENDERS),
  doctorId: objectId.optional(),
  unassigned: z.stringbool().optional(),
  intakeFrom: filterDate.optional(),
  intakeTo: filterDate.optional(),
  ageMin: z.coerce.number().int().min(0).max(130).optional(),
  ageMax: z.coerce.number().int().min(0).max(130).optional(),
  sort: z.enum(PATIENT_SORTS).default('-intakeDate'),
  page,
  perPage,
});

export const listPatientsQuerySchema = listPatientsQueryShape
  .refine((v) => !(v.doctorId && v.unassigned), {
    error: 'Choose either a doctor or "Unassigned", not both',
    path: ['unassigned'],
  })
  .refine(dateOrder('intakeFrom', 'intakeTo'), {
    error: '"Intake to" must not be before "Intake from"',
    path: ['intakeTo'],
  })
  .refine(minMax('ageMin', 'ageMax'), {
    error: 'Maximum age must not be less than minimum',
    path: ['ageMax'],
  });
export type ListPatientsQuery = z.output<typeof listPatientsQuerySchema>;

export const listDoctorPatientsQuerySchema = listPatientsQueryShape
  .omit({ doctorId: true, unassigned: true })
  .refine(dateOrder('intakeFrom', 'intakeTo'), {
    error: '"Intake to" must not be before "Intake from"',
    path: ['intakeTo'],
  })
  .refine(minMax('ageMin', 'ageMax'), {
    error: 'Maximum age must not be less than minimum',
    path: ['ageMax'],
  });
export type ListDoctorPatientsQuery = z.output<typeof listDoctorPatientsQuerySchema>;

export const patientOptionsQuerySchema = z.object({
  q: searchQ,
  limit: z.coerce.number().int().min(1).max(20).default(10),
  excludeDoctorId: objectId.optional(),
});
export type PatientOptionsQuery = z.output<typeof patientOptionsQuerySchema>;
