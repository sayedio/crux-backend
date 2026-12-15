import type { AuthContext } from '@/modules/auth/auth.types';

declare global {
  namespace Express {
    interface Request {
      id: string;
      auth?: AuthContext;
      validated: { params?: unknown; query?: unknown; body?: unknown };
    }
  }
}

export {};
