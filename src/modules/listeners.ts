import { bumpNamespace, CACHE_NS } from '@/core/cache';
import { eventBus } from '@/core/events/event-bus';
import { registerAuditListeners, resetAuditListenersForTests } from './audit/audit.listener';

let registered = false;

/** Subscribes all event listeners once per process (safe to call from every createApp()). */
export function registerEventListeners(): void {
  if (registered) return;
  registered = true;
  registerAuditListeners();

  // ---- cache invalidation: bump namespace versions (O(1), works for any key under the namespace) ----
  eventBus.on('taxonomy.changed', async () => {
    await bumpNamespace(CACHE_NS.taxonomies);
  });
  for (const name of ['doctor.created', 'doctor.updated', 'doctor.deleted'] as const) {
    eventBus.on(name, async () => {
      await Promise.all([bumpNamespace(CACHE_NS.doctorFacets), bumpNamespace(CACHE_NS.analytics)]);
    });
  }
  for (const name of [
    'patient.created',
    'patient.updated',
    'patient.deleted',
    'assignment.created',
    'assignment.ended',
  ] as const) {
    eventBus.on(name, async () => {
      await bumpNamespace(CACHE_NS.analytics);
    });
  }
}

/** Test helper: lets a fresh module graph re-register. */
export function resetListenersForTests(): void {
  registered = false;
  resetAuditListenersForTests();
  eventBus.clear();
}
