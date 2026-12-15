import { describe, expect, it } from 'vitest';
import {
  createDoctorSchema,
  createPatientSchema,
  csv,
  csvKeys,
  listDoctorsQuerySchema,
  listPatientsQuerySchema,
  loginSchema,
  passwordSchema,
  phone,
  updateDoctorSchema,
  updatePatientSchema,
} from '../index';

const GENDERS = ['MALE', 'FEMALE'] as const;

describe('csv()', () => {
  it('splits, trims and dedupes', () => {
    expect(csv(GENDERS).parse('MALE, FEMALE,MALE')).toEqual(['MALE', 'FEMALE']);
  });
  it('rejects unknown values', () => {
    expect(csv(GENDERS).safeParse('MALE,NOPE').success).toBe(false);
  });
  it('treats empty string as empty list', () => {
    expect(csv(GENDERS).parse('')).toEqual([]);
  });
  it('csvKeys validates kebab keys', () => {
    expect(csvKeys().parse('cardiology,type-2-diabetes')).toEqual(['cardiology', 'type-2-diabetes']);
    expect(csvKeys().safeParse('Bad Key').success).toBe(false);
  });
});

describe('phone', () => {
  it('normalizes formatting to E.164', () => {
    expect(phone.parse('+880 (171) 234-5678')).toBe('+8801712345678');
  });
  it('rejects local format', () => {
    expect(phone.safeParse('01712345678').success).toBe(false);
  });
});

describe('passwordSchema', () => {
  it('needs 12+ chars, a letter and a digit', () => {
    expect(passwordSchema.safeParse('short1').success).toBe(false);
    expect(passwordSchema.safeParse('onlyletterslongenough').success).toBe(false);
    expect(passwordSchema.safeParse('123456789012345').success).toBe(false);
    expect(passwordSchema.safeParse('a-good-password-1').success).toBe(true);
  });
});

describe('loginSchema', () => {
  it('lowercases and trims email, defaults rememberMe', () => {
    const r = loginSchema.parse({ email: '  Admin@Example.COM ', password: 'x' });
    expect(r.email).toBe('admin@example.com');
    expect(r.rememberMe).toBe(false);
  });
  it('rejects unknown keys (mass assignment)', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x', role: 'ADMIN' }).success).toBe(false);
  });
});

const doctor = {
  name: 'Arif Rahman',
  specialization: 'cardiology',
  hospital: 'City Hospital',
  phone: '+8801712345678',
  email: 'ARIF@example.com',
};

describe('doctor schemas', () => {
  it('create defaults status to ACTIVE and lowercases email', () => {
    const r = createDoctorSchema.parse(doctor);
    expect(r.status).toBe('ACTIVE');
    expect(r.email).toBe('arif@example.com');
  });
  it('create rejects unknown keys such as activePatientCount', () => {
    expect(createDoctorSchema.safeParse({ ...doctor, activePatientCount: 99 }).success).toBe(false);
  });
  it('update does NOT reset omitted fields with defaults', () => {
    const r = updateDoctorSchema.parse({ hospital: 'New Hospital', version: 0 });
    expect(r).toEqual({ hospital: 'New Hospital', version: 0 });
    expect('status' in r).toBe(false);
  });
  it('update requires version and at least one change', () => {
    expect(updateDoctorSchema.safeParse({ version: 0 }).success).toBe(false);
    expect(updateDoctorSchema.safeParse({ name: 'Someone' }).success).toBe(false);
  });
  it('list query coerces paging and enforces perPage cap', () => {
    const r = listDoctorsQuerySchema.parse({ page: '2', perPage: '50', status: 'ACTIVE,ON_LEAVE' });
    expect(r).toMatchObject({ page: 2, perPage: 50, status: ['ACTIVE', 'ON_LEAVE'], sort: '-createdAt' });
    expect(listDoctorsQuerySchema.safeParse({ perPage: '500' }).success).toBe(false);
  });
  it('list query rejects reversed date range and min > max', () => {
    expect(
      listDoctorsQuerySchema.safeParse({ createdFrom: '2026-02-01', createdTo: '2026-01-01' }).success,
    ).toBe(false);
    expect(listDoctorsQuerySchema.safeParse({ minPatients: '5', maxPatients: '2' }).success).toBe(false);
  });
});

const patient = {
  name: 'Jane Doe',
  dateOfBirth: '1990-05-01',
  gender: 'FEMALE',
  phone: '+8801812345678',
  condition: 'asthma',
};

describe('patient schemas', () => {
  it('create applies defaults', () => {
    const r = createPatientSchema.parse(patient);
    expect(r.severity).toBe('LOW');
    expect(r.careStatus).toBe('OUTPATIENT');
    expect(r.doctorIds).toEqual([]);
  });
  it('rejects future date of birth and age over 130', () => {
    expect(createPatientSchema.safeParse({ ...patient, dateOfBirth: '2999-01-01' }).success).toBe(false);
    expect(createPatientSchema.safeParse({ ...patient, dateOfBirth: '1800-01-01' }).success).toBe(false);
  });
  it('discharge rules: DISCHARGED requires dischargedAt; others forbid it', () => {
    expect(createPatientSchema.safeParse({ ...patient, careStatus: 'DISCHARGED' }).success).toBe(false);
    expect(
      createPatientSchema.safeParse({ ...patient, careStatus: 'DISCHARGED', dischargedAt: '2026-01-02' })
        .success,
    ).toBe(true);
    expect(createPatientSchema.safeParse({ ...patient, dischargedAt: '2026-01-02' }).success).toBe(false);
  });
  it('dischargedAt cannot precede intakeDate', () => {
    expect(
      createPatientSchema.safeParse({
        ...patient,
        careStatus: 'DISCHARGED',
        intakeDate: '2026-03-01',
        dischargedAt: '2026-02-01',
      }).success,
    ).toBe(false);
  });
  it('more than 10 doctors is rejected', () => {
    const ids = Array.from({ length: 11 }, () => 'a'.repeat(24));
    expect(createPatientSchema.safeParse({ ...patient, doctorIds: ids }).success).toBe(false);
  });
  it('update keeps omitted fields omitted and allows null to clear', () => {
    const r = updatePatientSchema.parse({ email: null, version: 3 });
    expect(r).toEqual({ email: null, version: 3 });
  });
  it('list query: doctorId and unassigned are mutually exclusive', () => {
    expect(listPatientsQuerySchema.safeParse({ doctorId: 'a'.repeat(24), unassigned: 'true' }).success).toBe(
      false,
    );
    expect(listPatientsQuerySchema.parse({ unassigned: 'true' }).unassigned).toBe(true);
    expect(listPatientsQuerySchema.safeParse({ ageMin: '40', ageMax: '30' }).success).toBe(false);
  });
});
