import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import {
  hasAiToolAccess,
  hasFeatureAccess,
  maxPdfBytes,
} from '@brightpath/shared';
import { prisma } from '../lib/prisma.js';
import { routeParam } from '../lib/routeParam.js';
import { requireSignedIn, requireTeacher, type AuthRequest } from '../middleware/auth.js';
import {
  toChapter,
  toDoubt,
  toSubtopic,
  toTextbook,
} from '../lib/teacherSerializers.js';
import activityRoutes from './activity.js';
import mediaRoutes from './media.js';
import teacherToolsRoutes from './teacherTools.js';
import songGeneratorRoutes from './songGenerator.js';
import podcastGeneratorRoutes from './podcastGenerator.js';
import {
  enqueueTextbookVerifyJob,
  invalidateTextbookVerifyJobs,
  isTextbookVerifyJobActive,
} from '../lib/textbookVerify/runVerifyJob.js';
import {
  clearTextbookCurriculum,
  deriveTextbookTitle,
  ensureCompleteChapterOneSubtopics,
  isNcertScienceTextbook,
} from '../services/textbook.js';
import { latestActivitiesBySubtopic } from '../services/gamifiedActivity.js';
import { attachmentsBySubtopic } from '../services/attachMedia.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.resolve(__dirname, '../../uploads/textbooks');
const HARD_MAX_PDF_BYTES = 80 * 1024 * 1024;
const MAX_PDF_ERROR = 'File size exceeds the 80 MB limit. Please select a smaller PDF.';

const router = Router();
router.use(requireSignedIn);
router.use(songGeneratorRoutes);
router.use(podcastGeneratorRoutes);
router.use(teacherToolsRoutes);
router.use(requireTeacher);
router.use(activityRoutes);
router.use(mediaRoutes);

function requireCurriculumStudioPro(req: AuthRequest, res: Response, next: NextFunction) {
  const studio = /^\/(chapters|textbooks|topics|doubts)(\/|$)/.test(req.path);
  if (!studio) {
    next();
    return;
  }
  const allowed = hasAiToolAccess({
    role: req.user?.role,
    email: req.user?.email,
    planType: req.planType,
    subscriptionStatus: req.subscriptionStatus,
    requiredPlan: 'pro',
  });
  if (!allowed) {
    res.status(403).json({ error: 'The Teacher package is required for Curriculum & Textbook Studio.' });
    return;
  }
  next();
}

router.use(requireCurriculumStudioPro);

function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const textbookUpload = multer({
  storage: multer.diskStorage({
    destination: (_req: Request, _file: Express.Multer.File, cb: (error: Error | null, destination: string) => void) => {
      ensureUploadDir();
      cb(null, UPLOAD_DIR);
    },
    filename: (_req: Request, file: Express.Multer.File, cb: (error: Error | null, filename: string) => void) => {
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}-${safe}`);
    },
  }),
  limits: { fileSize: HARD_MAX_PDF_BYTES },
  fileFilter: (_req: Request, file: Express.Multer.File, cb: { (error: Error): void; (error: null, acceptFile: boolean): void }) => {
    const isPdf =
      file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      cb(new Error('Only PDF textbooks are supported'));
      return;
    }
    cb(null, true);
  },
});

function handleTextbookUpload(req: AuthRequest, res: Response, next: NextFunction) {
  textbookUpload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: MAX_PDF_ERROR });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next();
  });
}

/** GET /teacher/chapters — course structure + textbook */
router.get('/chapters', async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const teacherId = req.teacherId!;
  const latest = await prisma.textbook.findFirst({
    where: { teacherId },
    orderBy: { updatedAt: 'desc' },
    select: { id: true },
  });

  if (!latest) {
    res.json({ textbook: null, chapters: [] });
    return;
  }

  const meta = await prisma.textbook.findUnique({
    where: { id: latest.id },
    select: { title: true, subject: true, fileName: true, status: true },
  });
  if (meta && meta.status !== 'VERIFYING' && isNcertScienceTextbook(meta)) {
    try {
      await ensureCompleteChapterOneSubtopics(latest.id);
    } catch (err) {
      console.error(
        '[teacher] ensureCompleteChapterOneSubtopics failed on GET /chapters:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  const textbook = await prisma.textbook.findFirst({
    where: { id: latest.id },
    include: {
      chapters: {
        orderBy: { sequenceOrder: 'asc' },
        include: { subtopics: { orderBy: { sequenceOrder: 'asc' } } },
      },
    },
  });

  if (!textbook) {
    res.json({ textbook: null, chapters: [] });
    return;
  }

  if (textbook.status === 'VERIFYING' && !isTextbookVerifyJobActive(textbook.id)) {
    enqueueTextbookVerifyJob(textbook.id, teacherId);
  }

  const subtopicIds = textbook.chapters.flatMap((ch) => ch.subtopics.map((s) => s.id));
  const [activityMap, attachmentMap] = await Promise.all([
    latestActivitiesBySubtopic(subtopicIds),
    attachmentsBySubtopic(subtopicIds),
  ]);

  res.json({
    textbook: toTextbook(textbook),
    chapters: textbook.chapters.map((ch) => toChapter(ch, activityMap, attachmentMap)),
  });
});

/** GET /teacher/textbooks/current — latest textbook metadata (no stale cache). */
router.get('/textbooks/current', async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const teacherId = req.teacherId!;
  const textbook = await prisma.textbook.findFirst({
    where: { teacherId },
    orderBy: { updatedAt: 'desc' },
  });
  res.json({ textbook: textbook ? toTextbook(textbook) : null });
});

/** POST /teacher/textbooks/upload — multipart PDF (field: file) for RAG pipeline */
router.post('/textbooks/upload', handleTextbookUpload, async (req: AuthRequest, res: Response) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'PDF file is required (multipart field name: file)' });
    return;
  }

  const planType = req.planType ?? 'teacher_free';
  const planMaxBytes = maxPdfBytes(planType, req.subscriptionStatus);

  if (file.size > planMaxBytes) {
    fs.unlink(file.path, () => undefined);
    res.status(413).json({
      error: `File size exceeds the ${Math.round(planMaxBytes / (1024 * 1024))} MB limit for your plan.`,
      planType,
    });
    return;
  }

  const schema = z.object({
    title: z.string().min(1).optional(),
    subject: z.string().optional(),
    gradeLabel: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    fs.unlink(file.path, () => undefined);
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const fileName = file.originalname;
  const title = deriveTextbookTitle({
    fileName,
    storagePath: file.path,
  });
  const subject = parsed.data.subject?.trim() || 'General';
  const gradeLabel = parsed.data.gradeLabel?.trim() || 'All grades';

  const teacherRow = await prisma.teacher.findUnique({ where: { id: req.teacherId! } });
  const organizationId = req.organizationId ?? teacherRow?.organizationId ?? null;
  const teacherId = req.teacherId!;

  const existingLatest = await prisma.textbook.findFirst({
    where: { teacherId },
    orderBy: { updatedAt: 'desc' },
  });

  // Always replace the latest textbook so the dashboard cannot keep a stale book.
  if (existingLatest) {
    const oldPath = existingLatest.storagePath;
    invalidateTextbookVerifyJobs(existingLatest.id);
    await clearTextbookCurriculum(existingLatest.id, teacherId);

    const replaced = await prisma.textbook.update({
      where: { id: existingLatest.id },
      data: {
        title,
        fileName,
        fileSizeBytes: file.size,
        subject,
        gradeLabel,
        status: 'UPLOADED',
        pageCount: null,
        indexedChunkCount: 0,
        storagePath: file.path,
        organizationId,
      },
    });

    if (oldPath && oldPath !== file.path) {
      fs.unlink(oldPath, () => undefined);
    }

    res.status(201).json({
      textbook: toTextbook(replaced),
      message:
        'Textbook replaced. Previous chapters, videos, and activities were cleared. Click Verify Document to extract the new curriculum.',
      planType,
      replaced: true,
      ragIndexing: hasFeatureAccess(planType, 'rag_indexing', req.subscriptionStatus),
      organizationId,
    });
    return;
  }

  const textbook = await prisma.textbook.create({
    data: {
      teacherId,
      organizationId,
      isGlobal: false,
      title,
      fileName,
      fileSizeBytes: file.size,
      subject,
      gradeLabel,
      status: 'UPLOADED',
      pageCount: null,
      indexedChunkCount: 0,
      storagePath: file.path,
    },
  });

  res.status(201).json({
    textbook: toTextbook(textbook),
    message: 'Textbook uploaded. Click Verify Document to parse chapters and build the RAG index.',
    planType,
    replaced: false,
    ragIndexing: hasFeatureAccess(planType, 'rag_indexing', req.subscriptionStatus),
    organizationId,
  });
});

/** POST /teacher/textbooks/:id/verify — enqueue parse + RAG index; return immediately. */
router.post('/textbooks/:id/verify', async (req: AuthRequest, res: Response) => {
  const teacherId = req.teacherId!;
  if (!hasFeatureAccess(req.planType ?? 'teacher_free', 'rag_indexing', req.subscriptionStatus)) {
    res.status(402).json({
      error: 'RAG indexing requires the Teacher package or an organization plan. Subscribe to verify documents.',
      planType: req.planType,
    });
    return;
  }
  const textbook = await prisma.textbook.findFirst({
    where: { id: routeParam(req.params.id), teacherId },
  });
  if (!textbook) {
    res.status(404).json({ error: 'Textbook not found' });
    return;
  }

  if (textbook.status === 'VERIFYING' && isTextbookVerifyJobActive(textbook.id)) {
    res.status(200).json({
      textbook: toTextbook(textbook),
      chaptersCreated: 0,
      chapters: [],
      status: 'PROCESSING',
      message: 'Indexing is already running in the background.',
    });
    return;
  }

  const queued = await prisma.textbook.update({
    where: { id: textbook.id },
    data: { status: 'VERIFYING' },
  });

  enqueueTextbookVerifyJob(textbook.id, teacherId);

  res.status(200).json({
    textbook: toTextbook(queued),
    chaptersCreated: 0,
    chapters: [],
    status: 'PROCESSING',
    message: 'Indexing started in the background. Curriculum will appear when status is INDEXED.',
  });
});

/** GET /teacher/chapters/:id — single chapter with subtopics */
router.get('/chapters/:id', async (req: AuthRequest, res: Response) => {
  const existing = await prisma.teacherChapter.findFirst({
    where: { id: routeParam(req.params.id), textbook: { teacherId: req.teacherId! } },
    select: { textbookId: true },
  });
  if (!existing) {
    res.status(404).json({ error: 'Chapter not found' });
    return;
  }

  const tbMeta = await prisma.textbook.findUnique({
    where: { id: existing.textbookId },
    select: { title: true, subject: true, fileName: true },
  });
  if (tbMeta && isNcertScienceTextbook(tbMeta)) {
    try {
      await ensureCompleteChapterOneSubtopics(existing.textbookId);
    } catch (err) {
      console.error(
        '[teacher] ensureCompleteChapterOneSubtopics failed on GET /chapters/:id:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  const chapter = await prisma.teacherChapter.findFirst({
    where: { id: routeParam(req.params.id), textbook: { teacherId: req.teacherId! } },
    include: { subtopics: { orderBy: { sequenceOrder: 'asc' } } },
  });
  if (!chapter) {
    res.status(404).json({ error: 'Chapter not found' });
    return;
  }
  const activityMap = await latestActivitiesBySubtopic(chapter.subtopics.map((s) => s.id));
  const attachmentMap = await attachmentsBySubtopic(chapter.subtopics.map((s) => s.id));
  res.json({ chapter: toChapter(chapter, activityMap, attachmentMap) });
});

/** PATCH /teacher/subtopics/:id — attach video / activity */
router.patch('/subtopics/:id', async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    videoTitle: z.string().optional(),
    videoUrl: z.string().url().optional().nullable(),
    activityTitle: z.string().optional().nullable(),
    hasVideoExplainer: z.boolean().optional(),
    hasGamifiedActivity: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const existing = await prisma.teacherSubtopic.findFirst({
    where: {
      id: routeParam(req.params.id),
      chapter: { textbook: { teacherId: req.teacherId! } },
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Subtopic not found' });
    return;
  }

  const updated = await prisma.teacherSubtopic.update({
    where: { id: existing.id },
    data: {
      ...parsed.data,
      hasVideoExplainer:
        parsed.data.hasVideoExplainer ??
        Boolean(parsed.data.videoUrl ?? parsed.data.videoTitle ?? existing.hasVideoExplainer),
      hasGamifiedActivity:
        parsed.data.hasGamifiedActivity ??
        Boolean(parsed.data.activityTitle ?? existing.hasGamifiedActivity),
    },
  });

  res.json({ subtopic: toSubtopic(updated) });
});

/** POST /teacher/topics/:topicId/generate-video — start hybrid Remotion pipeline */
router.post('/topics/:topicId/generate-video', async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    prompt: z.string().max(800).optional(),
    length: z.enum(['30', '45', '60', 'short', 'standard', 'long']).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const existing = await prisma.teacherSubtopic.findFirst({
    where: {
      id: routeParam(req.params.topicId),
      chapter: { textbook: { teacherId: req.teacherId! } },
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Topic not found' });
    return;
  }

  const { enqueueHybridVideoJob } = await import('../lib/videoPipeline/runPipeline.js');
  const { topicAudioPath, topicVideoPath } = await import('../lib/videoPipeline/mediaPaths.js');

  const cacheReset = {
    videoStatus: 'generating' as const,
    videoProgress: 2,
    videoJobStage: 'queued',
    videoJobStartedAt: new Date(),
    generatedVideoUrl: null,
    videoAudioUrl: null,
    videoError: null,
    videoManifestJson: Prisma.JsonNull,
    videoScript: null,
    videoTitle: null,
    animationCuesJson: Prisma.JsonNull,
    hasVideoExplainer: false,
  };

  await Promise.all([
    fs.promises.unlink(topicVideoPath(existing.id)).catch(() => undefined),
    fs.promises.unlink(topicAudioPath(existing.id)).catch(() => undefined),
  ]);

  let updated;
  try {
    updated = await prisma.teacherSubtopic.update({
      where: { id: existing.id },
      data: cacheReset,
    });
  } catch {
    updated = await prisma.teacherSubtopic.update({
      where: { id: existing.id },
      data: cacheReset,
    });
  }

  console.log(
    `[teacher/generate-video] Cleared cached script for ${existing.id}; video overview from textbook subtopic`,
  );

  const focus = [parsed.data.length ? `length: ${parsed.data.length}` : '', parsed.data.prompt ?? '']
    .filter(Boolean)
    .join('\n');
  enqueueHybridVideoJob(existing.id, focus || undefined);

  res.status(202).json({
    subtopic: toSubtopic(updated),
    message: 'Hybrid video pipeline queued — cached script cleared; regenerating from latest PDF embeddings',
  });
});

/** GET /teacher/topics/:topicId/video-status — poll generation progress */
router.get('/topics/:topicId/video-status', async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.teacherSubtopic.findFirst({
      where: {
        id: routeParam(req.params.topicId),
        chapter: { textbook: { teacherId: req.teacherId! } },
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Topic not found' });
      return;
    }

    const { reconcileVideoJobStatus } = await import('../lib/videoPipeline/runPipeline.js');
    const { toAbsolutePublicMediaUrl, publicVideoUrl } = await import(
      '../lib/videoPipeline/mediaPaths.js'
    );
    const row = (await reconcileVideoJobStatus(existing.id)) ?? existing;
    const subtopic = toSubtopic(row);

    let status: 'generating' | 'pending_review' | 'failed' = 'generating';
    if (subtopic.videoStatus === 'pending_review' || subtopic.videoStatus === 'published') {
      status = 'pending_review';
    } else if (subtopic.videoStatus === 'failed' || subtopic.videoStatus === 'rejected') {
      status = 'failed';
    } else if (subtopic.videoStatus === 'generating') {
      status = 'generating';
    } else if (subtopic.videoError) {
      status = 'failed';
    }

    const absoluteVideoUrl =
      toAbsolutePublicMediaUrl(subtopic.generatedVideoUrl || subtopic.videoUrl, subtopic.id) ||
      (subtopic.videoStatus === 'pending_review' || subtopic.videoStatus === 'published'
        ? publicVideoUrl(subtopic.id)
        : null);

    // Ensure nested subtopic also carries absolute URL for the review modal
    if (absoluteVideoUrl) {
      subtopic.generatedVideoUrl = absoluteVideoUrl;
    }

    res.json({
      topicId: subtopic.id,
      status,
      progress: Math.max(0, Math.min(100, subtopic.videoProgress ?? 0)),
      error: subtopic.videoError,
      videoUrl: absoluteVideoUrl,
      stage: subtopic.videoJobStage,
      subtopic,
    });
  } catch (err) {
    console.error('[video-status]', err);
    res.status(500).json({
      topicId: routeParam(req.params.topicId),
      status: 'failed',
      progress: 0,
      error: err instanceof Error ? err.message : 'Status check failed',
      videoUrl: null,
    });
  }
});

/** PATCH /teacher/topics/:topicId/video-script — edit script before re-render / approve */
router.patch('/topics/:topicId/video-script', async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    videoScript: z.string().min(1).max(20_000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const existing = await prisma.teacherSubtopic.findFirst({
    where: {
      id: routeParam(req.params.topicId),
      chapter: { textbook: { teacherId: req.teacherId! } },
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Topic not found' });
    return;
  }

  const updated = await prisma.teacherSubtopic.update({
    where: { id: existing.id },
    data: { videoScript: parsed.data.videoScript },
  });
  res.json({ subtopic: toSubtopic(updated) });
});

/** POST /teacher/topics/:topicId/reject-video — clear generated draft */
router.post('/topics/:topicId/reject-video', async (req: AuthRequest, res: Response) => {
  const existing = await prisma.teacherSubtopic.findFirst({
    where: {
      id: routeParam(req.params.topicId),
      chapter: { textbook: { teacherId: req.teacherId! } },
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Topic not found' });
    return;
  }

  const updated = await prisma.teacherSubtopic.update({
    where: { id: existing.id },
    data: {
      videoStatus: 'none',
      videoProgress: 0,
      generatedVideoUrl: null,
      videoAudioUrl: null,
      videoScript: null,
      animationCuesJson: Prisma.JsonNull,
      videoManifestJson: Prisma.JsonNull,
      videoJobStartedAt: null,
      videoJobStage: null,
      videoError: null,
      hasVideoExplainer: false,
      videoUrl: null,
    },
  });
  res.json({ subtopic: toSubtopic(updated) });
});

/** GET /teacher/doubts — student doubts + AI drafts */
router.get('/doubts', async (req: AuthRequest, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const doubts = await prisma.studentDoubt.findMany({
    where: {
      teacherId: req.teacherId!,
      ...(status ? { status: status as 'PENDING' | 'AI_DRAFT' | 'APPROVED' | 'OVERRIDDEN' | 'REJECTED' } : {}),
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ doubts: doubts.map(toDoubt) });
});

/** POST /teacher/doubts/:id/review — approve / override / reject AI answer */
router.post('/doubts/:id/review', async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    action: z.enum(['approve', 'override', 'reject']),
    teacherOverrideText: z.string().optional(),
    pointsAwarded: z.number().int().min(0).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const doubt = await prisma.studentDoubt.findFirst({
    where: { id: routeParam(req.params.id), teacherId: req.teacherId! },
  });
  if (!doubt) {
    res.status(404).json({ error: 'Doubt not found' });
    return;
  }

  const { action, teacherOverrideText, pointsAwarded } = parsed.data;
  const updated = await prisma.studentDoubt.update({
    where: { id: doubt.id },
    data: {
      status:
        action === 'approve' ? 'APPROVED' : action === 'override' ? 'OVERRIDDEN' : 'REJECTED',
      teacherOverrideText:
        action === 'override' ? teacherOverrideText ?? doubt.teacherOverrideText : doubt.teacherOverrideText,
      pointsAwarded: pointsAwarded ?? (action === 'reject' ? 0 : doubt.pointsAwarded || 10),
    },
  });

  res.json({ doubt: toDoubt(updated) });
});

export default router;
