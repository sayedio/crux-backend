import { logger } from '../logger';
import type { DomainEventName, DomainEvents } from './domain-events';

type Listener<K extends DomainEventName> = (payload: DomainEvents[K]) => void | Promise<void>;

/**
 * Typed in-process domain event bus.
 *
 * `emit` is called AFTER the database write/transaction commits (never inside a transaction callback).
 * Listener failures are caught and logged; they can never fail the request. `emit` resolves once all
 * listeners settled, so callers `await` it: on serverless hosts (Vercel) the instance may freeze right
 * after the response is sent, which would otherwise drop fire-and-forget audit writes.
 *
 * Upgrade path: swap this class for a transactional outbox + queue; emitters stay unchanged.
 */
export class EventBus {
  private readonly listeners = new Map<DomainEventName, Listener<DomainEventName>[]>();

  on<K extends DomainEventName>(name: K, listener: Listener<K>): void {
    const list = this.listeners.get(name) ?? [];
    list.push(listener as Listener<DomainEventName>);
    this.listeners.set(name, list);
  }

  async emit<K extends DomainEventName>(name: K, payload: DomainEvents[K]): Promise<void> {
    const list = this.listeners.get(name);
    if (!list?.length) return;
    const results = await Promise.allSettled(
      list.map(async (listener) => {
        await (listener as Listener<K>)(payload);
      }),
    );
    for (const r of results) {
      if (r.status === 'rejected') logger.error({ err: r.reason, event: name }, 'event listener failed');
    }
  }

  /** Test helper. */
  clear(): void {
    this.listeners.clear();
  }
}

export const eventBus = new EventBus();
