import type { Response, NextFunction, Request } from 'express';
import {
  hasFeatureAccess,
  type AppRole,
  type FeatureName,
  type PlanType,
} from '@brightpath/shared';
import { verifyToken, type JwtPayload } from '../lib/jwt.js';
import { prisma } from '../lib/prisma.js';

export interface AuthRequest extends Request {
  parentId?: string;
  teacherId?: string;
  platformUserId?: string;
  organizationId?: string | null;
  planType?: PlanType;
  subscriptionStatus?: string | null;
  accountLocked?: boolean;
  auth?: JwtPayload;
  user?: {
    id: string;
    email: string;
    role: string;
  };
  file?: Express.Multer.File;
}

async function attachAuth(req: AuthRequest, payload: JwtPayload): Promise<boolean> {
  req.auth = payload;
  req.user = {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
  };
  req.planType = payload.planType;
  req.organizationId = payload.organizationId ?? null;

  if (payload.platform) {
    const user = await prisma.platformUser.findUnique({ where: { id: payload.sub } });
    if (!user) return false;
    req.platformUserId = user.id;
    req.planType = user.planType;
    req.organizationId = user.organizationId;
    req.subscriptionStatus = user.subscriptionStatus;
    req.accountLocked = user.accountLocked;
    if (user.organizationId) {
      const org = await prisma.organization.findUnique({
        where: { id: user.organizationId },
        select: { subscriptionStatus: true },
      });
      if (org) req.subscriptionStatus = org.subscriptionStatus;
    }
    if (user.teacherId) req.teacherId = user.teacherId;
    if (user.parentProfileId) req.parentId = user.parentProfileId;
    return true;
  }

  if (payload.role === 'teacher') {
    const teacher = await prisma.teacher.findUnique({ where: { id: payload.sub } });
    if (!teacher) return false;
    req.teacherId = teacher.id;
    req.planType = teacher.planType;
    req.organizationId = teacher.organizationId;
    const platform = await prisma.platformUser.findFirst({
      where: { teacherId: teacher.id },
      select: { id: true, subscriptionStatus: true, accountLocked: true },
    });
    if (platform) {
      req.platformUserId = platform.id;
      req.subscriptionStatus = platform.subscriptionStatus;
      req.accountLocked = platform.accountLocked;
    }
    return true;
  }

  const parent = await prisma.parent.findUnique({ where: { id: payload.sub } });
  if (!parent) return false;
  req.parentId = parent.id;
  const platform = await prisma.platformUser.findFirst({
    where: { parentProfileId: parent.id },
    select: { id: true, subscriptionStatus: true, accountLocked: true },
  });
  if (platform) {
    req.platformUserId = platform.id;
    req.subscriptionStatus = platform.subscriptionStatus;
    req.accountLocked = platform.accountLocked;
  }
  return true;
}

function rejectLockedAccount(req: AuthRequest, res: Response): boolean {
  if (!req.accountLocked) return false;
  res.status(403).json({ error: 'This account is locked.' });
  return true;
}

function readBearer(req: AuthRequest): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7);
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const payload = verifyToken(token);
    const ok = await attachAuth(req, payload);
    if (!ok) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (rejectLockedAccount(req, res)) return;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

/** School and tutor-centre admins run Curriculum Studio on their own teacher workspace. */
const STUDIO_ADMIN_ROLES = new Set<string>(['org_admin', 'center_admin']);

async function ensureAdminTeacherWorkspace(platformUserId: string): Promise<string | null> {
  const user = await prisma.platformUser.findUnique({ where: { id: platformUserId } });
  if (!user) return null;
  if (user.teacherId) return user.teacherId;

  let teacher = await prisma.teacher.findUnique({ where: { email: user.email } });
  if (!teacher) {
    try {
      teacher = await prisma.teacher.create({
        data: {
          email: user.email,
          passwordHash: user.passwordHash,
          name: user.name,
          organizationId: user.organizationId,
          planType: user.planType,
        },
      });
    } catch (err) {
      // Studio pages fire parallel requests; a concurrent request may have created it first.
      teacher = await prisma.teacher.findUnique({ where: { email: user.email } });
      if (!teacher) throw err;
    }
  }
  await prisma.platformUser.update({ where: { id: user.id }, data: { teacherId: teacher.id } });
  return teacher.id;
}

export async function requireTeacher(req: AuthRequest, res: Response, next: NextFunction) {
  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  let payload: JwtPayload;
  try {
    payload = verifyToken(token);
  } catch {
    res.status(401).json({ error: 'Invalid token' });
    return;
  }

  try {
    const ok = await attachAuth(req, payload);
    if (!ok) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (rejectLockedAccount(req, res)) return;

    let teacherId = req.teacherId ?? null;
    if (!teacherId && payload.role === 'teacher' && !payload.platform) {
      teacherId = payload.sub;
    }
    if (!teacherId && req.platformUserId && STUDIO_ADMIN_ROLES.has(payload.role)) {
      teacherId = await ensureAdminTeacherWorkspace(req.platformUserId);
    }
    if (!teacherId || !(payload.role === 'teacher' || STUDIO_ADMIN_ROLES.has(payload.role))) {
      res.status(403).json({ error: 'Teacher access required' });
      return;
    }

    const teacher = await prisma.teacher.findUnique({ where: { id: teacherId } });
    if (!teacher) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    req.teacherId = teacher.id;
    if (!STUDIO_ADMIN_ROLES.has(payload.role)) req.planType = teacher.planType ?? req.planType;
    next();
  } catch (err) {
    console.error('requireTeacher: could not resolve teacher workspace', err);
    res.status(500).json({ error: 'Could not open your teacher workspace. Please try again.' });
  }
}

/** Lets any signed-in role use the shared AI tools. Curriculum Studio still uses requireTeacher. */
export async function requireSignedIn(req: AuthRequest, res: Response, next: NextFunction) {
  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  try {
    const payload = verifyToken(token);
    const ok = await attachAuth(req, payload);
    if (!ok) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (rejectLockedAccount(req, res)) return;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

export function requireRoles(...roles: AppRole[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const token = readBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    try {
      const payload = verifyToken(token);
      const ok = await attachAuth(req, payload);
      if (!ok) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      if (rejectLockedAccount(req, res)) return;
      const role = payload.role as AppRole;
      if (!roles.includes(role)) {
        res.status(403).json({ error: `Requires one of: ${roles.join(', ')}` });
        return;
      }
      next();
    } catch {
      res.status(401).json({ error: 'Invalid token' });
    }
  };
}

export function requireFeature(feature: FeatureName) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const token = readBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    try {
      const payload = verifyToken(token);
      const ok = await attachAuth(req, payload);
      if (!ok) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      if (rejectLockedAccount(req, res)) return;
      if (!hasFeatureAccess(req.planType, feature, req.subscriptionStatus)) {
        res.status(402).json({
          error: `Upgrade required for feature: ${feature}`,
          feature,
          planType: req.planType ?? 'free',
        });
        return;
      }
      next();
    } catch {
      res.status(401).json({ error: 'Invalid token' });
    }
  };
}
