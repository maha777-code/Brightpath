import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  TEACHER_TOOL_FOCUS_LABELS,
  TEACHER_TOOLS_CATALOG,
  GAMIFIED_ACTIVITY_KINDS,
  getTeacherToolById,
  isPlatformOwner,
  type ClassroomAction,
  type TeacherToolsCatalogResponse,
  type ToggleTeacherToolFavoriteResponse,
  type WorksheetGeneratorResponse,
  type WorksheetHistoryItem,
  type WorksheetHistoryResponse,
  type TeacherToolFeedbackResponse,
  type SharadaChatResponse,
  type EmailResponderResponse,
  type TextRewriterResponse,
} from '@brightpath/shared';
import { prisma } from '../lib/prisma.js';
import { AiGenerationError, sendAiError } from '../lib/llm/errors.js';
import type { AuthRequest } from '../middleware/auth.js';
import { generateMultipleChoiceQuiz, generateWorksheet, refineWorksheet, translateWorksheet, generateLessonPlan, translateLessonPlan, generatePresentation, generateSharadaChat, generateEmailResponse, generateTextRewrite } from '../services/llm.js';
import { attachPresentationImages } from '../lib/presentationImages.js';
import { generateGamifiedActivityTool } from '../services/gamifiedActivityTool.js';
import { generateGamifiedVideo } from '../services/gamifiedVideo.js';
import { applyClassroomAction, canAccessClassroom, classroomOwnerKey, getClassroomState } from '../services/classroom.js';
import { randomUUID } from 'node:crypto';

const favoriteBody = z.object({
  toolId: z.string().min(1).max(80),
});

const FOCUS_AREAS: TeacherToolsCatalogResponse['focusAreas'] = [
  { id: 'all', label: 'Discover tools by focus area' },
  { id: 'curriculum', label: TEACHER_TOOL_FOCUS_LABELS.curriculum },
  { id: 'content', label: TEACHER_TOOL_FOCUS_LABELS.content },
  { id: 'assessment', label: TEACHER_TOOL_FOCUS_LABELS.assessment },
  { id: 'communication', label: TEACHER_TOOL_FOCUS_LABELS.communication },
];

let favoritesTableReady = false;

async function ensureFavoritesTable(): Promise<void> {
  if (favoritesTableReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "TeacherToolFavorite" (
      "id" TEXT NOT NULL,
      "teacherId" TEXT NOT NULL,
      "toolId" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "TeacherToolFavorite_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "TeacherToolFavorite_teacherId_fkey"
        FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "TeacherToolFavorite_teacherId_toolId_key"
    ON "TeacherToolFavorite"("teacherId", "toolId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "TeacherToolFavorite_teacherId_idx"
    ON "TeacherToolFavorite"("teacherId")
  `);
  favoritesTableReady = true;
}

async function favoriteIdsForTeacher(teacherId: string): Promise<string[]> {
  await ensureFavoritesTable();
  const rows = await prisma.teacherToolFavorite.findMany({
    where: { teacherId },
    select: { toolId: true },
    orderBy: { createdAt: 'asc' },
  });
  const known = new Set(TEACHER_TOOLS_CATALOG.map((t) => t.id));
  return rows.map((r) => r.toolId).filter((id) => known.has(id));
}

let userFavoritesTableReady = false;

/** Students, parents and platform users have no Teacher row, so their pins live here. */
async function ensureUserFavoritesTable(): Promise<void> {
  if (userFavoritesTableReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "UserToolFavorite" (
      "id" TEXT NOT NULL,
      "ownerId" TEXT NOT NULL,
      "toolId" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UserToolFavorite_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "UserToolFavorite_ownerId_toolId_key"
    ON "UserToolFavorite"("ownerId", "toolId")
  `);
  userFavoritesTableReady = true;
}

async function favoriteIdsForUser(ownerId: string): Promise<string[]> {
  await ensureUserFavoritesTable();
  const rows = await prisma.$queryRawUnsafe<Array<{ toolId: string }>>(
    `SELECT "toolId" FROM "UserToolFavorite" WHERE "ownerId" = $1 ORDER BY "createdAt" ASC`,
    ownerId,
  );
  const known = new Set(TEACHER_TOOLS_CATALOG.map((t) => t.id));
  return rows.map((r) => r.toolId).filter((id) => known.has(id));
}

async function toggleUserFavorite(ownerId: string, toolId: string): Promise<void> {
  await ensureUserFavoritesTable();
  const removed = await prisma.$executeRawUnsafe(
    `DELETE FROM "UserToolFavorite" WHERE "ownerId" = $1 AND "toolId" = $2`,
    ownerId,
    toolId,
  );
  if (removed === 0) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "UserToolFavorite" ("id", "ownerId", "toolId") VALUES ($1, $2, $3)
       ON CONFLICT ("ownerId", "toolId") DO NOTHING`,
      randomUUID(),
      ownerId,
      toolId,
    );
  }
}

function favoriteOwnerId(req: AuthRequest): string | null {
  return req.teacherId ?? req.platformUserId ?? req.parentId ?? null;
}

const router = Router();

/** GET /teacher/tools — catalog + this teacher's favorite IDs */
router.get('/tools', async (req: AuthRequest, res: Response) => {
  const ownerId = favoriteOwnerId(req);
  if (!ownerId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const favoriteIds = req.teacherId
      ? await favoriteIdsForTeacher(req.teacherId)
      : await favoriteIdsForUser(ownerId);
    const payload: TeacherToolsCatalogResponse = {
      tools: TEACHER_TOOLS_CATALOG,
      focusAreas: FOCUS_AREAS,
      favoriteIds,
    };
    res.json(payload);
  } catch (err) {
    console.error('[teacher/tools] catalog failed', err);
    res.status(500).json({ error: 'Failed to load teacher tools' });
  }
});

/** POST /teacher/tools/favorite — toggle pin for this teacher */
router.post('/tools/favorite', async (req: AuthRequest, res: Response) => {
  const teacherId = req.teacherId;
  const ownerId = favoriteOwnerId(req);
  if (!ownerId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = favoriteBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'toolId is required' });
    return;
  }

  const { toolId } = parsed.data;
  if (!getTeacherToolById(toolId)) {
    res.status(400).json({ error: 'Unknown teacher tool' });
    return;
  }

  try {
    if (!teacherId) {
      await toggleUserFavorite(ownerId, toolId);
      const favoriteIds = await favoriteIdsForUser(ownerId);
      const payload: ToggleTeacherToolFavoriteResponse = {
        toolId,
        favorited: favoriteIds.includes(toolId),
        favoriteIds,
      };
      res.json(payload);
      return;
    }

    await ensureFavoritesTable();
    const existing = await prisma.teacherToolFavorite.findUnique({
      where: { teacherId_toolId: { teacherId, toolId } },
    });

    if (existing) {
      await prisma.teacherToolFavorite.delete({ where: { id: existing.id } });
    } else {
      await prisma.teacherToolFavorite.create({
        data: { teacherId, toolId },
      });
    }

    const favoriteIds = await favoriteIdsForTeacher(teacherId);
    const payload: ToggleTeacherToolFavoriteResponse = {
      toolId,
      favorited: favoriteIds.includes(toolId),
      favoriteIds,
    };
    res.json(payload);
  } catch (err) {
    console.error('[teacher/tools/favorite] toggle failed', err);
    res.status(500).json({ error: 'Failed to update favorite' });
  }
});

const quizBody = z
  .object({
    gradeLevel: z.string().min(1).max(80),
    numberOfQuestions: z.coerce.number().int().min(1).max(40),
    optionsPerQuestion: z.coerce.number().int().min(3).max(7),
    topicDescription: z.string().max(400_000).optional(),
    assessmentDescription: z.string().max(400_000).optional(),
    standardsAlignment: z.string().max(400_000).optional(),
    attachments: z.array(z.string().max(240)).max(20).optional(),
    attachedDocumentContext: z.string().max(400_000).optional(),
    imageFiles: z.array(z.string().max(8_000_000)).max(4).optional(),
  })
  .refine(
    (d) =>
      Boolean((d.topicDescription ?? d.assessmentDescription ?? '').trim()) ||
      Boolean(d.attachedDocumentContext?.trim()) ||
      Boolean(d.imageFiles?.length),
    { message: 'Enter a topic or upload a file.' },
  );

/** POST /teacher/tools/quiz-generator */
router.post('/tools/quiz-generator', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = quizBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quiz generator payload' });
    return;
  }

  const input = parsed.data;
  const topicDescription = (input.topicDescription ?? input.assessmentDescription ?? '').trim();

  try {
    const quiz = await generateMultipleChoiceQuiz({
      gradeLevel: input.gradeLevel,
      numberOfQuestions: input.numberOfQuestions,
      optionsPerQuestion: input.optionsPerQuestion,
      topicDescription,
      standardsAlignment: input.standardsAlignment,
      attachments: input.attachments,
      attachedDocumentContext: input.attachedDocumentContext,
      imageFiles: input.imageFiles,
    });
    res.json(quiz);
  } catch (err) {
    console.error('[teacher/tools/quiz-generator] failed', err);
    sendAiError(res, err, 'Something went wrong while generating the quiz. Please try again.');
  }
});

const gamifiedActivityBody = z
  .object({
    kind: z.enum(GAMIFIED_ACTIVITY_KINDS),
    topic: z.string().max(400_000),
    gradeLevel: z.string().min(1).max(80),
    subject: z.string().max(120).optional(),
    duration: z.string().max(80).optional(),
    attachments: z.array(z.string().max(240)).max(20).optional(),
    attachedDocumentContext: z.string().max(400_000).optional(),
    imageFiles: z.array(z.string().max(8_000_000)).max(4).optional(),
  })
  .refine(
    (value) =>
      value.topic.trim().length > 0 ||
      Boolean(value.attachedDocumentContext?.trim()) ||
      Boolean(value.imageFiles?.length),
    { message: 'Enter a topic or upload a file.' },
  );

/** POST /teacher/tools/gamified-activity — escape room, quest, or skill tree */
router.post('/tools/gamified-activity', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = gamifiedActivityBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a topic or upload a unit file.' });
    return;
  }

  try {
    const activity = await generateGamifiedActivityTool(parsed.data);
    res.json(activity);
  } catch (err) {
    console.error('[teacher/tools/gamified-activity] failed', err);
    sendAiError(res, err, 'Something went wrong while generating the activity. Please try again.');
  }
});

const gamifiedVideoBody = z
  .object({
    chapterId: z.string().min(1).max(80).optional(),
    subtopicId: z.string().min(1).max(80).optional(),
  })
  .refine((value) => Boolean(value.chapterId || value.subtopicId), {
    message: 'Select a chapter or subtopic.',
  });

/** POST /teacher/tools/gamified-video — textbook-grounded interactive video spec */
router.post('/tools/gamified-video', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = gamifiedVideoBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a chapter or subtopic from the textbook.' });
    return;
  }

  try {
    const result = await generateGamifiedVideo(parsed.data);
    res.json(result);
  } catch (err) {
    console.error('[teacher/tools/gamified-video] failed', err);
    if (err instanceof AiGenerationError) {
      sendAiError(res, err, '');
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate gamified video from the textbook',
    });
  }
});

function classroomActor(req: AuthRequest) {
  const id = favoriteOwnerId(req);
  if (!id) return null;
  const name =
    (req.user?.email ? req.user.email.split('@')[0] : '') ||
    'School admin';
  return {
    id,
    name: name.replace(/[._]/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
    email: req.user?.email || `${id}@school.local`,
  };
}

function classroomAllowed(req: AuthRequest) {
  return isPlatformOwner(req.auth?.role, req.user?.email) || canAccessClassroom(req.auth?.role);
}

/** GET /teacher/tools/classroom */
router.get('/tools/classroom', async (req: AuthRequest, res: Response) => {
  const actor = classroomActor(req);
  if (!actor) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (!classroomAllowed(req)) {
    res.status(403).json({ error: 'Classroom is available for school and tutor-center admins.' });
    return;
  }
  try {
    const result = await getClassroomState(classroomOwnerKey({ organizationId: req.organizationId, actorId: actor.id }), actor);
    res.json(result);
  } catch (err) {
    console.error('[teacher/tools/classroom] load failed', err);
    res.status(500).json({ error: 'Could not load Classroom.' });
  }
});

const classroomActionBody = z.object({
  type: z.string().min(1).max(40),
}).passthrough();

/** POST /teacher/tools/classroom */
router.post('/tools/classroom', async (req: AuthRequest, res: Response) => {
  const actor = classroomActor(req);
  if (!actor) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (!classroomAllowed(req)) {
    res.status(403).json({ error: 'Classroom is available for school and tutor-center admins.' });
    return;
  }
  const parsed = classroomActionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid classroom action.' });
    return;
  }
  try {
    const result = await applyClassroomAction(
      classroomOwnerKey({ organizationId: req.organizationId, actorId: actor.id }),
      actor,
      parsed.data as ClassroomAction,
    );
    res.json(result);
  } catch (err) {
    console.error('[teacher/tools/classroom] action failed', err);
    if (err instanceof AiGenerationError) {
      sendAiError(res, err, '');
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Classroom action failed.' });
  }
});

const worksheetBody = z
  .object({
    gradeLevel: z.string().min(1).max(80),
    topicOrText: z.string().max(400_000),
    attachments: z.array(z.string().max(240)).max(20).optional(),
    attachedDocumentContext: z.string().max(400_000).optional(),
    imageFiles: z.array(z.string().max(8_000_000)).max(4).optional(),
  })
  .refine(
    (value) =>
      value.topicOrText.trim().length > 0 ||
      Boolean(value.attachedDocumentContext?.trim()) ||
      Boolean(value.imageFiles?.length),
    { message: 'Enter a topic or upload a document.' },
  );

const lessonPlanBody = z.object({
  gradeLevel: z.string().min(1).max(80),
  topic: z.string().min(1).max(400_000),
  additionalCriteria: z.string().max(400_000).optional(),
  standards: z.string().max(400_000).optional(),
  attachments: z.array(z.string().max(240)).max(20).optional(),
  attachedDocumentContext: z.string().max(400_000).optional(),
  imageFiles: z.array(z.string().max(8_000_000)).max(4).optional(),
  khdaAlign: z.boolean().optional(),
});

const refineBody = z.object({
  worksheetId: z.string().max(80).optional(),
  gradeLevel: z.string().min(1).max(80),
  topicOrText: z.string().min(1).max(400_000),
  instruction: z.string().min(1).max(400_000),
  attachments: z.array(z.string().max(240)).max(20).optional(),
  attachedDocumentContext: z.string().max(400_000).optional(),
  imageFiles: z.array(z.string().max(8_000_000)).max(4).optional(),
  currentWorksheet: z
    .object({
      id: z.string().optional(),
      title: z.string(),
      gradeLevel: z.string(),
      instructions: z.string().optional(),
      passage: z.string().optional(),
      sections: z.array(
        z.object({
          heading: z.string(),
          items: z.array(z.object({ id: z.number(), prompt: z.string() })),
        }),
      ),
    })
    .optional(),
});

const feedbackBody = z.object({
  worksheetId: z.string().min(1).max(80),
  rating: z.enum(['positive', 'negative']),
});

const translateBody = z.object({
  worksheetId: z.string().max(80).optional(),
  targetLanguage: z.string().min(1).max(80),
  currentWorksheet: refineBody.shape.currentWorksheet,
});

let worksheetTablesReady = false;

async function ensureWorksheetTables(): Promise<void> {
  if (worksheetTablesReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "TeacherWorksheetHistory" (
      "id" TEXT NOT NULL,
      "teacherId" TEXT NOT NULL,
      "title" TEXT NOT NULL,
      "gradeLevel" TEXT NOT NULL,
      "topicOrText" TEXT NOT NULL,
      "payloadJson" JSONB NOT NULL,
      "worksheetJson" JSONB NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "TeacherWorksheetHistory_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "TeacherWorksheetHistory_teacherId_fkey"
        FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "TeacherWorksheetHistory_teacherId_createdAt_idx"
    ON "TeacherWorksheetHistory"("teacherId", "createdAt")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "TeacherToolFeedback" (
      "id" TEXT NOT NULL,
      "teacherId" TEXT NOT NULL,
      "worksheetId" TEXT NOT NULL,
      "rating" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "TeacherToolFeedback_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "TeacherToolFeedback_teacherId_fkey"
        FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "TeacherToolFeedback_teacherId_idx"
    ON "TeacherToolFeedback"("teacherId")
  `);
  worksheetTablesReady = true;
}

function worksheetPayloadForHistory(payload: {
  gradeLevel: string;
  topicOrText: string;
  attachments?: string[];
  attachedDocumentContext?: string;
  imageFiles?: string[];
}) {
  return {
    gradeLevel: payload.gradeLevel,
    topicOrText: payload.topicOrText,
    attachments: payload.attachments,
    attachedDocumentContext: payload.attachedDocumentContext,
  };
}

async function saveWorksheetHistory(
  teacherId: string | null,
  payload: {
    gradeLevel: string;
    topicOrText: string;
    attachments?: string[];
    attachedDocumentContext?: string;
  },
  worksheet: WorksheetGeneratorResponse,
): Promise<string> {
  const id = worksheet.id || randomUUID();
  if (!teacherId) return id;
  await ensureWorksheetTables();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "TeacherWorksheetHistory"
      ("id", "teacherId", "title", "gradeLevel", "topicOrText", "payloadJson", "worksheetJson")
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
    id,
    teacherId,
    worksheet.title,
    worksheet.gradeLevel,
    payload.topicOrText,
    JSON.stringify(payload),
    JSON.stringify({ ...worksheet, id }),
  );
  return id;
}

/** POST /teacher/tools/worksheet-generator */
router.post('/tools/worksheet-generator', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = worksheetBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid worksheet generator payload' });
    return;
  }

  try {
    const worksheet = await generateWorksheet(parsed.data);
    const id = await saveWorksheetHistory(req.teacherId ?? null, worksheetPayloadForHistory(parsed.data), worksheet).catch((err) => {
      console.error('[teacher/tools/worksheet-generator] history save failed', err);
      return randomUUID();
    });
    res.json({ ...worksheet, id });
  } catch (err) {
    console.error('[teacher/tools/worksheet-generator] failed', err);
    sendAiError(res, err, 'Something went wrong while generating the worksheet. Please try again.');
  }
});

const lessonTranslateBody = z.object({
  targetLanguage: z.string().min(1).max(40),
  plan: z.object({
    title: z.string().min(1).max(400),
    gradeLevel: z.string().min(1).max(80),
    objective: z.string().max(8_000),
    standards: z.array(z.string().max(500)).max(20),
    durationMinutes: z.number().min(1).max(300),
    materials: z.array(z.string().max(500)).max(30),
    sections: z.array(z.object({
      heading: z.string().max(200),
      minutes: z.number().optional(),
      activities: z.array(z.string().max(2_000)).max(20),
    })).max(12),
    assessment: z.string().max(4_000),
    differentiation: z.string().max(4_000),
  }),
});

/** POST /teacher/tools/lesson-plan-generator/translate */
router.post('/tools/lesson-plan-generator/translate', async (req: AuthRequest, res: Response) => {
  if (!favoriteOwnerId(req)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const parsed = lessonTranslateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A lesson plan and target language are required' });
    return;
  }
  try {
    const plan = await translateLessonPlan(parsed.data);
    res.json(plan);
  } catch (err) {
    console.error('[teacher/tools/lesson-plan-generator/translate] failed', err);
    sendAiError(res, err, 'Something went wrong while translating the lesson plan. Please try again.');
  }
});

/** POST /teacher/tools/lesson-plan-generator */
router.post('/tools/lesson-plan-generator', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = lessonPlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Grade level and topic, standard, or objective are required' });
    return;
  }

  try {
    const plan = await generateLessonPlan(parsed.data);
    res.json(plan);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate lesson plan';
    console.error('[teacher/tools/lesson-plan-generator] failed', err);
    if (/readable chapter content|could not read the attached file/i.test(message)) {
      res.status(422).json({ error: message });
      return;
    }
    sendAiError(res, err, 'Something went wrong while generating the lesson plan. Please try again.');
  }
});

const lessonBookmarkBody = z.object({
  id: z.string().min(1).max(80),
  bookmarked: z.boolean(),
  title: z.string().max(200).optional(),
});

const presentationBody = z.object({
  gradeLevel: z.string().trim().min(1).max(80),
  slideCount: z.enum(['short', 'standard', 'long']),
  topic: z.string().trim().min(3).max(20_000),
  additionalCriteria: z.string().trim().max(20_000).optional(),
  attachments: z.array(z.string().max(300)).max(12).optional(),
  attachedDocumentContext: z.string().max(180_000).optional(),
  imageFiles: z.array(z.string().max(6_000_000)).max(4).optional(),
  revision: z.string().trim().max(4_000).optional(),
  currentSlides: z
    .array(
      z.object({
        title: z.string().max(200),
        subtitle: z.string().max(300).optional(),
        bullets: z.array(z.string().max(400)).max(8),
        question: z.string().max(400).optional(),
        speakerNotes: z.string().max(800),
        imagePrompt: z.string().max(500),
        layout: z.enum(['cover', 'split', 'cards', 'quote', 'steps', 'focus', 'closer']).optional(),
        imageUrl: z.string().max(2_000).optional(),
      }),
    )
    .max(20)
    .optional(),
});

/** Text and pictures together must finish inside the web client's 180s presentation timeout. */
const PRESENTATION_ROUTE_BUDGET_MS = 172_000;

/** POST /teacher/tools/presentation-generator */
router.post('/tools/presentation-generator', async (req: AuthRequest, res: Response) => {
  if (!favoriteOwnerId(req)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const parsed = presentationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Grade level, slide count, and a topic or objective are required' });
    return;
  }
  const imageDeadline = Date.now() + PRESENTATION_ROUTE_BUDGET_MS;
  try {
    const deck = await attachPresentationImages(await generatePresentation(parsed.data), parsed.data, imageDeadline);
    res.json(deck);
  } catch (err) {
    console.error('[teacher/tools/presentation-generator] failed', err);
    sendAiError(res, err, 'Something went wrong while generating the presentation. Please try again.');
  }
});

/** POST /teacher/tools/lesson-plan-generator/bookmark */
router.post('/tools/lesson-plan-generator/bookmark', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const parsed = lessonBookmarkBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Lesson id is required' });
    return;
  }
  res.json({ ok: true, id: parsed.data.id, bookmarked: parsed.data.bookmarked });
});

/** GET /teacher/tools/worksheet-generator/history */
router.get('/tools/worksheet-generator/history', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const topic = typeof req.query.topic === 'string' ? req.query.topic.trim() : '';

  try {
    await ensureWorksheetTables();
    const rows = topic
      ? await prisma.$queryRawUnsafe<
          Array<{
            id: string;
            title: string;
            gradeLevel: string;
            topicOrText: string;
            payloadJson: unknown;
            worksheetJson: unknown;
            createdAt: Date;
          }>
        >(
          `SELECT "id", "title", "gradeLevel", "topicOrText", "payloadJson", "worksheetJson", "createdAt"
           FROM "TeacherWorksheetHistory"
           WHERE "teacherId" = $1 AND "topicOrText" ILIKE $2
           ORDER BY "createdAt" DESC
           LIMIT 40`,
          teacherId,
          `%${topic}%`,
        )
      : await prisma.$queryRawUnsafe<
          Array<{
            id: string;
            title: string;
            gradeLevel: string;
            topicOrText: string;
            payloadJson: unknown;
            worksheetJson: unknown;
            createdAt: Date;
          }>
        >(
          `SELECT "id", "title", "gradeLevel", "topicOrText", "payloadJson", "worksheetJson", "createdAt"
           FROM "TeacherWorksheetHistory"
           WHERE "teacherId" = $1
           ORDER BY "createdAt" DESC
           LIMIT 40`,
          teacherId,
        );

    const items: WorksheetHistoryItem[] = rows.map((row) => {
      const payload =
        typeof row.payloadJson === 'object' && row.payloadJson
          ? (row.payloadJson as WorksheetHistoryItem['payload'])
          : { gradeLevel: row.gradeLevel, topicOrText: row.topicOrText };
      const worksheet =
        typeof row.worksheetJson === 'object' && row.worksheetJson
          ? (row.worksheetJson as WorksheetGeneratorResponse)
          : { title: row.title, gradeLevel: row.gradeLevel, sections: [] };
      return {
        id: row.id,
        createdAt: new Date(row.createdAt).toISOString(),
        title: row.title,
        gradeLevel: row.gradeLevel,
        topicOrText: row.topicOrText,
        payload,
        worksheet: { ...worksheet, id: row.id },
      };
    });
    const payload: WorksheetHistoryResponse = { items };
    res.json(payload);
  } catch (err) {
    console.error('[teacher/tools/worksheet-generator/history] failed', err);
    res.status(500).json({ error: 'Failed to load worksheet history' });
  }
});

/** POST /teacher/tools/worksheet-generator/refine */
router.post('/tools/worksheet-generator/refine', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = refineBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid worksheet refine payload' });
    return;
  }

  try {
    const worksheet = await refineWorksheet({
      gradeLevel: parsed.data.gradeLevel,
      topicOrText: parsed.data.topicOrText,
      instruction: parsed.data.instruction,
      attachments: parsed.data.attachments,
      attachedDocumentContext: parsed.data.attachedDocumentContext,
      imageFiles: parsed.data.imageFiles,
      current: parsed.data.currentWorksheet,
    });
    const id = await saveWorksheetHistory(
      req.teacherId ?? null,
      worksheetPayloadForHistory({
        gradeLevel: parsed.data.gradeLevel,
        topicOrText: `${parsed.data.topicOrText}\n\nTeacher follow-up: ${parsed.data.instruction}`,
        attachments: parsed.data.attachments,
        attachedDocumentContext: parsed.data.attachedDocumentContext,
      }),
      { ...worksheet, id: parsed.data.worksheetId },
    ).catch((err) => {
      console.error('[teacher/tools/worksheet-generator/refine] history save failed', err);
      return parsed.data.worksheetId || randomUUID();
    });
    res.json({ ...worksheet, id });
  } catch (err) {
    console.error('[teacher/tools/worksheet-generator/refine] failed', err);
    sendAiError(res, err, 'Something went wrong while changing the worksheet. Please try again.');
  }
});

/** POST /teacher/tools/worksheet-generator/translate */
router.post('/tools/worksheet-generator/translate', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = translateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid worksheet translate payload' });
    return;
  }

  try {
    let current = parsed.data.currentWorksheet as WorksheetGeneratorResponse | undefined;
    if (!current && parsed.data.worksheetId) {
      await ensureWorksheetTables();
      const rows = await prisma.$queryRawUnsafe<Array<{ worksheetJson: unknown }>>(
        `SELECT "worksheetJson" FROM "TeacherWorksheetHistory"
         WHERE "id" = $1 AND "teacherId" = $2
         LIMIT 1`,
        parsed.data.worksheetId,
        req.teacherId ?? teacherId,
      );
      if (rows[0]?.worksheetJson && typeof rows[0].worksheetJson === 'object') {
        current = rows[0].worksheetJson as WorksheetGeneratorResponse;
      }
    }
    if (!current) {
      res.status(400).json({ error: 'Worksheet content is required to translate' });
      return;
    }

    const worksheet = await translateWorksheet({
      targetLanguage: parsed.data.targetLanguage,
      current,
      gradeLevel: current.gradeLevel,
    });
    const id = await saveWorksheetHistory(
      req.teacherId ?? null,
      {
        gradeLevel: current.gradeLevel,
        topicOrText: `${current.title}\n\nTranslated to ${parsed.data.targetLanguage}`,
      },
      { ...worksheet, id: parsed.data.worksheetId },
    ).catch((err) => {
      console.error('[teacher/tools/worksheet-generator/translate] history save failed', err);
      return parsed.data.worksheetId || randomUUID();
    });
    res.json({ ...worksheet, id });
  } catch (err) {
    console.error('[teacher/tools/worksheet-generator/translate] failed', err);
    sendAiError(res, err, 'Something went wrong while translating the worksheet. Please try again.');
  }
});

/** POST /teacher/tools/feedback */
router.post('/tools/feedback', async (req: AuthRequest, res: Response) => {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = feedbackBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feedback payload' });
    return;
  }

  try {
    await ensureWorksheetTables();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "TeacherToolFeedback" ("id", "teacherId", "worksheetId", "rating")
       VALUES ($1, $2, $3, $4)`,
      randomUUID(),
      teacherId,
      parsed.data.worksheetId,
      parsed.data.rating,
    );
    const payload: TeacherToolFeedbackResponse = {
      ok: true,
      worksheetId: parsed.data.worksheetId,
      rating: parsed.data.rating,
    };
    res.json(payload);
  } catch (err) {
    console.error('[teacher/tools/feedback] failed', err);
    res.json({
      ok: true,
      worksheetId: parsed.data.worksheetId,
      rating: parsed.data.rating,
    } satisfies TeacherToolFeedbackResponse);
  }
});

const sharadaChatBody = z.object({
  prompt: z.string().min(1).max(8000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(20000),
      }),
    )
    .max(20)
    .optional(),
});

async function handleSharadaChat(req: AuthRequest, res: Response) {
  const teacherId = favoriteOwnerId(req);
  if (!teacherId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = sharadaChatBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A prompt is required' });
    return;
  }

  try {
    const payload: SharadaChatResponse = await generateSharadaChat(parsed.data);
    res.json(payload);
  } catch (err) {
    console.error('[teacher/sharada/chat] failed', err);
    sendAiError(res, err, 'Something went wrong while Sharada was replying. Please try again.');
  }
}

/** POST /teacher/sharada/chat */
router.post('/sharada/chat', handleSharadaChat);

const emailResponderBody = z.object({
  authorName: z.string().max(120).optional(),
  incomingEmail: z.string().min(1).max(200000),
  responseIntent: z.string().min(1).max(200000),
  attachments: z.array(z.string().max(240)).max(12).optional(),
  followUp: z.string().max(8000).optional(),
  currentEmail: z.string().max(200000).optional(),
});

/** POST /teacher/tools/email-responder */
router.post('/tools/email-responder', async (req: AuthRequest, res: Response) => {
  if (!favoriteOwnerId(req)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const parsed = emailResponderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'The email you received and what you want to say are required' });
    return;
  }
  try {
    const payload: EmailResponderResponse = await generateEmailResponse(parsed.data);
    res.json(payload);
  } catch (err) {
    console.error('[teacher/tools/email-responder] failed', err);
    sendAiError(res, err, 'Something went wrong while drafting the email. Please try again.');
  }
});

const textRewriterBody = z.object({
  originalText: z.string().max(200000),
  rewriteSoThat: z.string().min(1).max(200000),
  attachments: z.array(z.string().max(240)).max(12).optional(),
  attachedDocumentContext: z.string().max(200000).optional(),
  followUp: z.string().max(8000).optional(),
  currentText: z.string().max(200000).optional(),
});

/** POST /teacher/tools/text-rewriter */
router.post('/tools/text-rewriter', async (req: AuthRequest, res: Response) => {
  if (!favoriteOwnerId(req)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const parsed = textRewriterBody.safeParse(req.body);
  const source = `${parsed.success ? parsed.data.originalText : ''} ${parsed.success ? parsed.data.attachedDocumentContext ?? '' : ''}`.trim();
  if (!parsed.success || (!source && !parsed.data.followUp?.trim())) {
    res.status(400).json({ error: 'Original text and rewrite instructions are required' });
    return;
  }
  try {
    const payload: TextRewriterResponse = await generateTextRewrite(parsed.data);
    res.json(payload);
  } catch (err) {
    console.error('[teacher/tools/text-rewriter] failed', err);
    sendAiError(res, err, 'Something went wrong while rewriting the text. Please try again.');
  }
});

export default router;
