import type { TaxonomyType } from '@/shared';

const title = (key: string): string =>
  key
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

const SPECIALIZATIONS: [string, string][] = [
  'cardiology',
  'dermatology',
  'endocrinology',
  'gastroenterology',
  'general-medicine',
  'nephrology',
  'neurology',
  'obstetrics-gynecology',
  'oncology',
  'ophthalmology',
  'orthopedics',
  'pediatrics',
  'psychiatry',
  'pulmonology',
  'radiology',
  'urology',
].map((k) => [k, k === 'obstetrics-gynecology' ? 'Obstetrics & Gynecology' : title(k)]);

const CONDITIONS: [string, string][] = [
  'hypertension',
  'type-2-diabetes',
  'asthma',
  'coronary-artery-disease',
  'chronic-kidney-disease',
  'copd',
  'migraine',
  'depression',
  'anxiety',
  'arthritis',
  'pneumonia',
  'fracture',
  'pregnancy',
  'cancer',
  'thyroid-disorder',
  'gastritis',
  'dermatitis',
  'other',
].map((k) => [k, { 'type-2-diabetes': 'Type 2 Diabetes', copd: 'COPD' }[k] ?? title(k)]);

export const TAXONOMY_SEED: Record<TaxonomyType, [key: string, label: string][]> = {
  SPECIALIZATION: SPECIALIZATIONS,
  CONDITION: CONDITIONS,
};
