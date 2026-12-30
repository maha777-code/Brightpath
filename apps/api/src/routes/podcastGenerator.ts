import { Router, type Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { PODCAST_VOICES, type TeacherPodcast } from '@brightpath/shared';
import { prisma } from '../lib/prisma.js';
import type { AuthRequest } from '../middleware/auth.js';
import { generatePodcastScript } from '../services/llm.js';
import { sendAiError } from '../lib/llm/errors.js';
import { podcastVoiceLabel, renderPodcastAudio } from '../lib/podcastAudio.js';

function signedInId(req: AuthRequest): string | null {
  return req.teacherId ?? req.platformUserId ?? req.parentId ?? null;
}

const scriptBody = z.object({
  topic: z.string().min(1).max(400),
  gradeLevel: z.string().min(1).max(40),
  podcastStyle: z.string().min(1).max(80),
  format: z.string().min(1).max(40),
  duration: z.string().min(1).max(40),
  customInstructions: z.string().max(2000).optional(),
  standards: z.string().max(2000).optional(),
});

const renderBody = scriptBody.extend({
  title: z.string().min(1).max(160),
  script: z.string().min(20).max(20000),
  hostVoiceId: z.string().min(1).max(40),
  guestVoiceId: z.string().min(1).max(40).optional(),
});

const router = Router();
let podcastsTableReady = false;

async function ensurePodcastsTable(): Promise<void> {
  if (podcastsTableReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "TeacherPodcast" (
      "id" TEXT NOT NULL,
      "ownerId" TEXT NOT NULL,
      "title" TEXT NOT NULL,
      "topic" TEXT NOT NULL,
      "script" TEXT NOT NULL,
      "gradeLevel" TEXT NOT NULL,
      "podcastStyle" TEXT NOT NULL,
      "format" TEXT NOT NULL,
      "duration" TEXT NOT NULL,
      "hostVoiceId" TEXT NOT NULL,
      "hostVoiceLabel" TEXT NOT NULL,
      "guestVoiceId" TEXT,
      "guestVoiceLabel" TEXT,
      "audioUrl" TEXT,
      "audioPath" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "TeacherPodcast_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "TeacherPodcast_ownerId_createdAt_idx"
    ON "TeacherPodcast"("ownerId", "createdAt")
  `);
  podcastsTableReady = true;
}

/** POST /teacher/podcasts/generate-script */
router.post('/podcasts/generate-script', async (req: AuthRequest, res: Response) => {
  const ownerId = signedInId(req);
  if (!ownerId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = scriptBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Topic, grade level, style, format, and duration are required' });
    return;
  }

  try {
    const draft = await generatePodcastScript(parsed.data);
    res.json(draft);
  } catch (err) {
    console.error('[teacher/podcasts/generate-script] failed', err);
    sendAiError(res, err, 'Something went wrong while writing the podcast script. Please try again.');
  }
});

/** POST /teacher/podcasts/render-audio */
router.post('/podcasts/render-audio', async (req: AuthRequest, res: Response) => {
  const ownerId = signedInId(req);
  if (!ownerId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = renderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Podcast title, script, and host voice are required' });
    return;
  }

  try {
    await ensurePodcastsTable();
    req.setTimeout(240_000);
    res.setTimeout(240_000);

    const id = randomUUID();
    const hostVoice = PODCAST_VOICES.find((voice) => voice.id === parsed.data.hostVoiceId) ?? PODCAST_VOICES[0];
    const needsGuest = !/^single host$/i.test(parsed.data.format);
    const guestVoice = needsGuest
      ? (PODCAST_VOICES.find((voice) => voice.id === parsed.data.guestVoiceId) ?? PODCAST_VOICES[1] ?? PODCAST_VOICES[0])
      : null;
    const audio = await renderPodcastAudio(id, {
      script: parsed.data.script,
      hostVoiceId: hostVoice.id,
      guestVoiceId: guestVoice?.id,
    });

    await prisma.$executeRawUnsafe(
      `INSERT INTO "TeacherPodcast"
        ("id", "ownerId", "title", "topic", "script", "gradeLevel", "podcastStyle", "format", "duration",
         "hostVoiceId", "hostVoiceLabel", "guestVoiceId", "guestVoiceLabel", "audioUrl", "audioPath")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      id,
      ownerId,
      parsed.data.title,
      parsed.data.topic,
      parsed.data.script,
      parsed.data.gradeLevel,
      parsed.data.podcastStyle,
      parsed.data.format,
      parsed.data.duration,
      hostVoice.id,
      hostVoice.label,
      guestVoice?.id ?? null,
      guestVoice?.label ?? null,
      audio.audioUrl,
      audio.audioPath,
    );

    const podcast: TeacherPodcast = {
      id,
      title: parsed.data.title,
      topic: parsed.data.topic,
      script: parsed.data.script,
      gradeLevel: parsed.data.gradeLevel,
      podcastStyle: parsed.data.podcastStyle,
      format: parsed.data.format,
      duration: parsed.data.duration,
      hostVoiceId: hostVoice.id,
      hostVoiceLabel: podcastVoiceLabel(hostVoice.id),
      guestVoiceId: guestVoice?.id,
      guestVoiceLabel: guestVoice?.label,
      audioUrl: audio.audioUrl,
      createdAt: new Date().toISOString(),
    };
    res.json(podcast);
  } catch (err) {
    console.error('[teacher/podcasts/render-audio] failed', err);
    res.status(500).json({ error: 'Failed to render podcast audio' });
  }
});

export default router;
