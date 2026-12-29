/**
 * Delete a specific test PlatformUser (and empty org if they were the only member).
 *
 * Usage:
 *   node apps/api/scripts/deleteTestAccount.mjs --production owner.blank.check@brightpath.ai
 *
 * Loads DATABASE_URL from apps/api/.env.production.local when --production is set,
 * otherwise from repo-root .env. Never prints passwords or connection strings.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const args = process.argv.slice(2);
const useProduction = args.includes('--production');
const email = args.find((a) => !a.startsWith('--'))?.trim().toLowerCase() ?? '';

if (!email || !email.includes('@')) {
  console.error('Usage: node apps/api/scripts/deleteTestAccount.mjs [--production] <email>');
  process.exit(1);
}

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envCandidates = useProduction
  ? [path.join(apiRoot, '.env.production.local'), path.join(apiRoot, '../../.env')]
  : [path.join(apiRoot, '../../.env'), path.join(apiRoot, '.env')];

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  for (const envPath of envCandidates) {
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      if (!line.startsWith('DATABASE_URL=')) continue;
      let value = line.slice('DATABASE_URL='.length).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      return value;
    }
  }
  return null;
}

function withPgCompat(raw) {
  if (/[?&]uselibpqcompat=/.test(raw)) return raw;
  const sslmode = /[?&]sslmode=([^&]+)/.exec(raw)?.[1];
  if (!sslmode || sslmode === 'disable') return raw;
  return `${raw}${raw.includes('?') ? '&' : '?'}uselibpqcompat=true`;
}

const databaseUrl = loadDatabaseUrl();
if (!databaseUrl) {
  console.error('DATABASE_URL not set');
  process.exit(1);
}

{
  const u = new URL(databaseUrl);
  console.log(
    `Target: ${useProduction ? 'PRODUCTION' : 'local'} host=${u.hostname}${u.port ? ':' + u.port : ''} db=${u.pathname}`,
  );
}

const prisma = new PrismaClient({ adapter: new PrismaPg(withPgCompat(databaseUrl)) });

async function main() {
  const user = await prisma.platformUser.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
  });
  if (!user) {
    console.log(`No PlatformUser found for ${email}`);
    return;
  }

  console.log(
    `Found user id=${user.id} role=${user.role} orgId=${user.organizationId ?? 'none'} teacherId=${user.teacherId ?? 'none'}`,
  );

  const orgId = user.organizationId;
  const teacherId = user.teacherId;
  const parentProfileId = user.parentProfileId;

  await prisma.$transaction(async (tx) => {
    await tx.dodoSubscription.deleteMany({
      where: { OR: [{ platformUserId: user.id }, ...(orgId ? [{ organizationId: orgId }] : [])] },
    });

    if (orgId) {
      await tx.organization.updateMany({
        where: { id: orgId, adminUserId: user.id },
        data: { adminUserId: null },
      });
    }

    await tx.platformUser.delete({ where: { id: user.id } });

    if (teacherId) {
      const stillLinked = await tx.platformUser.count({ where: { teacherId } });
      if (stillLinked === 0) {
        await tx.teacher.delete({ where: { id: teacherId } }).catch(() => undefined);
      }
    }

    if (parentProfileId) {
      const stillLinked = await tx.platformUser.count({ where: { parentProfileId } });
      if (stillLinked === 0) {
        await tx.parent.delete({ where: { id: parentProfileId } }).catch(() => undefined);
      }
    }

    if (orgId) {
      const remaining = await tx.platformUser.count({ where: { organizationId: orgId } });
      if (remaining === 0) {
        await tx.organization.delete({ where: { id: orgId } }).catch((err) => {
          console.warn(
            `Org ${orgId} left in place (${err instanceof Error ? err.message : 'delete failed'})`,
          );
        });
        console.log(`Deleted empty organization ${orgId}`);
      } else {
        console.log(`Left organization ${orgId} (${remaining} other members)`);
      }
    }
  });

  const gone = await prisma.platformUser.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
  });
  console.log(gone ? 'ERROR: user still present' : `Deleted ${email}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
