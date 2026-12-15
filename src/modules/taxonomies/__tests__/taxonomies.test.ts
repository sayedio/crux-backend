import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearDatabase, loginAs, startTestApp, stopTestApp, type Client } from '../../../../test/helpers';
import { doctorPayload, seedTaxonomies } from '../../../../test/factories';

let app: Express;
let admin: Client;
let viewer: Client;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(stopTestApp);
beforeEach(async () => {
  await clearDatabase();
  await seedTaxonomies();
  admin = (await loginAs(app, 'ADMIN')).client;
  viewer = (await loginAs(app, 'VIEWER')).client;
});

const url = (p = '') => `/api/v1/taxonomies${p}`;

describe('taxonomies', () => {
  it('lists by type, sorted by sortOrder; unfiltered returns both types; not paginated', async () => {
    const specs = await viewer.get(url('?type=SPECIALIZATION'));
    expect(specs.status).toBe(200);
    expect(specs.body.data).toHaveLength(16);
    expect(specs.body.data[0]).toMatchObject({
      type: 'SPECIALIZATION',
      key: 'cardiology',
      label: 'Cardiology',
      isActive: true,
    });
    expect(specs.body.meta).toBeUndefined();
    expect((await viewer.get(url())).body.data).toHaveLength(34);
    expect((await viewer.get(url('?type=BOGUS'))).status).toBe(422);
  });

  it('create: 201, key unique per type (409), key format validated (422); VIEWER forbidden', async () => {
    const body = { type: 'SPECIALIZATION', key: 'sports-medicine', label: 'Sports Medicine' };
    const created = await admin.post(url(), body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ key: 'sports-medicine', isActive: true, sortOrder: 0 });
    expect((await admin.post(url(), body)).body.error.code).toBe('TAXONOMY_KEY_TAKEN');
    // same key under another type is allowed
    expect((await admin.post(url(), { ...body, type: 'CONDITION' })).status).toBe(201);
    expect((await admin.post(url(), { ...body, key: 'Bad Key!' })).status).toBe(422);
    expect((await viewer.post(url(), { ...body, key: 'other-key' })).status).toBe(403);
  });

  it('new entries are visible immediately (cache invalidated) and usable by doctors', async () => {
    await viewer.get(url('?type=SPECIALIZATION')); // warm the cache
    await admin.post(url(), { type: 'SPECIALIZATION', key: 'sports-medicine', label: 'Sports Medicine' });
    const list = await viewer.get(url('?type=SPECIALIZATION'));
    expect(list.body.data.map((t: { key: string }) => t.key)).toContain('sports-medicine');
    const doc = await admin.post('/api/v1/doctors', doctorPayload({ specialization: 'sports-medicine' }));
    expect(doc.status).toBe(201);
    expect(doc.body.data.specialization.label).toBe('Sports Medicine');
  });

  it('update: label/description/isActive/sortOrder; key and type are immutable; inactive hidden by default', async () => {
    const list = (await admin.get(url('?type=CONDITION'))).body.data;
    const asthma = list.find((t: { key: string }) => t.key === 'asthma');
    const res = await admin.patch(url(`/${asthma.id}`), {
      label: 'Bronchial Asthma',
      isActive: false,
      sortOrder: 99,
      description: 'Chronic',
    });
    expect(res.body.data).toMatchObject({
      key: 'asthma',
      label: 'Bronchial Asthma',
      isActive: false,
      sortOrder: 99,
      description: 'Chronic',
    });
    expect((await admin.patch(url(`/${asthma.id}`), { key: 'new-key' })).status).toBe(422);
    expect((await admin.patch(url(`/${asthma.id}`), { type: 'SPECIALIZATION' })).status).toBe(422);
    expect((await admin.patch(url(`/${asthma.id}`), {})).status).toBe(422);
    const visible = (await admin.get(url('?type=CONDITION'))).body.data.map((t: { key: string }) => t.key);
    expect(visible).not.toContain('asthma');
    const all = (await admin.get(url('?type=CONDITION&includeInactive=true'))).body.data.map(
      (t: { key: string }) => t.key,
    );
    expect(all).toContain('asthma');
    expect(
      (await admin.patch(url('/aaaaaaaaaaaaaaaaaaaaaaaa'), { label: 'Nothing Here' })).body.error.code,
    ).toBe('TAXONOMY_NOT_FOUND');
  });

  it('renaming a label updates doctor responses without touching doctors', async () => {
    const doc = (await admin.post('/api/v1/doctors', doctorPayload())).body.data;
    const card = (await admin.get(url('?type=SPECIALIZATION'))).body.data.find(
      (t: { key: string }) => t.key === 'cardiology',
    );
    await admin.patch(url(`/${card.id}`), { label: 'Heart Care' });
    expect((await admin.get(`/api/v1/doctors/${doc.id}`)).body.data.specialization).toEqual({
      key: 'cardiology',
      label: 'Heart Care',
    });
  });

  it('delete: blocked while in use (409 TAXONOMY_IN_USE), allowed when unused', async () => {
    await admin.post('/api/v1/doctors', doctorPayload());
    const specs = (await admin.get(url('?type=SPECIALIZATION'))).body.data;
    const used = specs.find((t: { key: string }) => t.key === 'cardiology');
    const unused = specs.find((t: { key: string }) => t.key === 'urology');
    const blocked = await admin.delete(url(`/${used.id}`));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('TAXONOMY_IN_USE');
    const ok = await admin.delete(url(`/${unused.id}`));
    expect(ok.status).toBe(200);
    expect(ok.body.data).toBeUndefined();
    expect((await admin.delete(url(`/${unused.id}`))).status).toBe(404);
    expect((await viewer.delete(url(`/${used.id}`))).status).toBe(403);
  });
});
