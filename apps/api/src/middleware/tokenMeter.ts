import { randomUUID } from 'node:crypto';
import type { NextFunction, Response } from 'express';
import { isPlatformOwner } from '@brightpath/shared';
import { verifyToken } from '../lib/jwt.js';
import { prisma } from '../lib/prisma.js';
import { assertCanStartAiJob, settleAiJob } from '../lib/tokenWallet.js';
import { runWithUsageMeter } from '../lib/usageMeter.js';
import type { AuthRequest } from './auth.js';

const SKIP_PATH = /\/(favorite|bookmark|history|classroom|progress|complete|invite|branding|members|roster|feedback)/i;
const AI_PATH =
  /\/(tools\/|songs\/generate-lyrics|songs\/render-audio|sharada|doubt-assistant|generate-activity|tutor\/(respond|greeting|warmup)|curriculum|chapters\/.+\/quiz|podcast)/i;

async function platformUserIdFor(sub: string, platform: boolean, role: string): Promise<string | null> {
  if (platform) return sub;
  if (role === 'teacher') {
    const teacher = await prisma.teacher.findUnique({ where: { id: sub }, select: { platformUsers: { select: { id: true }, take: 1 } } });
    return teacher?.platformUsers[0]?.id ?? null;
  }
  const parentUser = await prisma.platformUser.findFirst({
    where: { parentProfileId: sub },
    select: { id: true },
  });
  return parentUser?.id ?? null;
}

function shouldMeter(req: AuthRequest): boolean {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return false;
  const path = `${req.baseUrl}${req.path}`;
  if (SKIP_PATH.test(path)) return false;
  return AI_PATH.test(path);
}

export async function meterAiTokens(req: AuthRequest, res: Response, next: NextFunction) {
  if (!shouldMeter(req)) {
    next();
    return;
  }

  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next();
    return;
  }

  let payload;
  try {
    payload = verifyToken(header.slice(7));
  } catch {
    next();
    return;
  }

  if (isPlatformOwner(payload.role, payload.email)) {
    next();
    return;
  }

  try {
    const platformUserId = await platformUserIdFor(payload.sub, payload.platform ?? false, payload.role);
    if (!platformUserId) {
      next();
      return;
    }

    const path = `${req.baseUrl}${req.path}`;
    const gate = await assertCanStartAiJob(platformUserId, path, payload.role, payload.email);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.error, code: gate.code });
      return;
    }

    const jobKey = `${platformUserId}:${randomUUID()}`;
    runWithUsageMeter(() => {
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        void settleAiJob(platformUserId, path, jobKey, payload.role, payload.email).catch((err) => {
          console.error('Token settlement failed:', err);
        });
      });
      next();
    });
  } catch (err) {
    console.error('Token meter failed:', err);
    res.status(500).json({ error: 'Could not check your token balance. Please try again.' });
  }
}
