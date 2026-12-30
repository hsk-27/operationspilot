import type { Role } from '../generated/prisma/client.js';

export interface AuthUser {
  id: string;
  sessionId: string;
  email: string;
  name: string;
  role: Role;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      user?: AuthUser;
      validatedBody?: unknown;
      validatedQuery?: unknown;
      validatedParams?: unknown;
    }
  }
}

export {};
