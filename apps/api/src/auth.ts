import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from './prismaClient.js';

export type AuthTokenPayload = {
  userId: string;
  email: string;
  groups: string[];
};

const JWT_SECRET = process.env.JWT_SECRET || 'changeme';

export function signUserToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '12h' });
}

export async function getUserGroups(userId: string): Promise<string[]> {
  const memberships = await prisma.userGroup.findMany({
    where: { userId },
    include: { group: true },
  });
  return memberships.map((m) => m.group.name);
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const token = authHeader.substring('Bearer '.length);
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthTokenPayload;
    (req as any).user = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

export function requireGroup(groupName: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user as AuthTokenPayload | undefined;
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    const ok = user.groups.includes(groupName) || user.groups.includes('super_admin');
    if (!ok) return res.status(403).json({ error: 'Forbidden' });
    return next();
  };
}

