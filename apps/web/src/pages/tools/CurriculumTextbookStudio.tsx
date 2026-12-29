import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Compass, Gamepad2, RefreshCw } from 'lucide-react';
import type {
  StudentDoubt,
  TeacherChapter,
  TeacherSubtopic,
  Textbook,
} from '@brightpath/shared';
import { hasAiToolAccess } from '@brightpath/shared';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { DocumentUploader } from '@/components/teacher/DocumentUploader';
import { ChapterList } from '@/components/teacher/ChapterList';
import { SubtopicManager } from '@/components/teacher/SubtopicManager';
import { TeacherDoubtAssistant } from '@/components/teacher/TeacherDoubtAssistant';
import { TeacherWorkspaceLayout } from '@/components/teacher/TeacherWorkspaceLayout';
import { AIToolHeader } from '@/components/tools/AIToolHeader';
import { TOOL_WIZARD_CONTENT, TOOL_WIZARD_FRAME } from '@/components/tools/toolTheme';
import { ProUpgradeDialog } from '@/components/billing/ProUpgradeDialog';
import { canUserAccessTool, getRegistryTool } from '@/config/toolsRegistry';
import { KhdaAlignControl } from '@/components/khda/KhdaAlignControl';

export const CURRICULUM_STUDIO_PATH = '/tools/curriculum-textbook-studio';
export const GAMIFIED_VIDEO_PATH = '/tools/curriculum-textbook-studio/gamified-video';

export function gamifiedVideoHref(input: { chapterId?: string | null; subtopicId?: string | null }) {
  const params = new URLSearchParams();
  if (input.chapterId) params.set('chapterId', input.chapterId);
  if (input.subtopicId) params.set('subtopicId', input.subtopicId);
  const query = params.toString();
  return query ? `${GAMIFIED_VIDEO_PATH}?${query}` : GAMIFIED_VIDEO_PATH;
}

export default function CurriculumTextbookStudio() {
  const navigate = useNavigate();
  const { role, planType, subscriptionStatus, user, teacher, parent } = useAuth();
  const email = user?.email ?? teacher?.email ?? parent?.email ?? null;
  const allowed = canUserAccessTool({ role, email }, getRegistryTool('curriculum-studio')?.allowedRoles ?? []);
  const proAccess = hasAiToolAccess({ role, email, planType, subscriptionStatus, requiredPlan: 'pro' });
  const [textbook, setTextbook] = useState<Textbook | null>(null);
  const [chapters, setChapters] = useState<TeacherChapter[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [doubts, setDoubts] = useState<StudentDoubt[]>([]);
  const [previewSubtopic, setPreviewSubtopic] = useState<TeacherSubtopic | null>(null);
  const [engagementNote, setEngagementNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const selectedChapter =
    chapters.find((c) => c.id === selectedChapterId) ??
    [...chapters].sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0] ??
    null;

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [structure, current, doubtRes] = await Promise.all([
        api.teacherChapters(),
        api.teacherTextbookCurrent(),
        api.teacherDoubts(),
      ]);
      const nextTextbook = current.textbook ?? structure.textbook;
      setTextbook(nextTextbook);
      setChapters(structure.chapters);
      setDoubts(doubtRes.doubts);
      const chapterOne = [...structure.chapters].sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0];
      setSelectedChapterId((prev) => {
        if (prev && structure.chapters.some((c) => c.id === prev)) return prev;
        return chapterOne?.id ?? null;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Curriculum & Textbook Studio');
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!role || !allowed || !proAccess) return;
    void load();
  }, [role, load, allowed, proAccess]);

  const refreshChapter = async (chapterId: string) => {
    const res = await api.teacherChapter(chapterId);
    setChapters((prev) => prev.map((c) => (c.id === chapterId ? res.chapter : c)));
  };

  const exploreChapter = (ch: TeacherChapter) => {
    setSelectedChapterId(ch.id);
    const withVideo = ch.subtopics.find((s) => s.hasVideoExplainer || s.generatedVideoUrl);
    setPreviewSubtopic(withVideo ?? ch.subtopics[0] ?? null);
    window.requestAnimationFrame(() => {
      document.getElementById('td-enrichment')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  if (!allowed) {
    return (
      <TeacherWorkspaceLayout>
        <main className="mv-text-plus-2 w-full max-w-lg px-6 py-10">
          <div className="rounded-3xl border border-rose-500/30 bg-slate-900 p-8 text-white">
            <h1 className="text-2xl font-bold">Curriculum & Textbook Studio</h1>
            <p className="mv-status-banner mv-status-banner--rose mt-4 text-sm font-semibold">Teacher access required</p>
          </div>
        </main>
      </TeacherWorkspaceLayout>
    );
  }

  if (!proAccess) {
    return (
      <TeacherWorkspaceLayout>
        <ProUpgradeDialog open onClose={() => navigate('/teacher/tools')} />
      </TeacherWorkspaceLayout>
    );
  }

  return (
    <TeacherWorkspaceLayout>
      <main className="cs-studio mv-tool-surface mv-text-plus-2 w-full max-w-full space-y-8 px-5 py-6 sm:px-8 lg:px-12 lg:py-8">
        <AIToolHeader
          toolName="Curriculum & Textbook Studio"
          description="Upload textbooks, enrich lessons, and approve AI answers before class."
          className={TOOL_WIZARD_FRAME}
          contentClassName={`${TOOL_WIZARD_CONTENT} space-y-8`}
        >
        <div className="td-card rounded-3xl p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-4xl tracking-tight">
                <span className="cs-h font-bold">Curriculum & Textbook Studio. </span>
                <span className="cs-muted font-normal">
                  Upload textbooks, enrich lessons, and approve AI answers before class.
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  navigate(
                    gamifiedVideoHref({
                      chapterId: selectedChapter?.id,
                      subtopicId: previewSubtopic?.id ?? selectedChapter?.subtopics[0]?.id,
                    }),
                  )
                }
                className="cs-btn"
                data-tone="success"
              >
                <Gamepad2 className="h-4 w-4" />
                Gamified Video
              </button>
              <button
                type="button"
                onClick={() => void load()}
                className="cs-btn cs-btn--icon"
                data-tone="outline"
                aria-label="Sync"
                title="Sync"
              >
                <RefreshCw className="h-5 w-5" />
              </button>
              <a
                href="#td-chapters"
                className="cs-btn cs-btn--icon"
                data-tone="outline"
                aria-label="Explore"
                title="Explore"
              >
                <Compass className="h-5 w-5" />
              </a>
            </div>
          </div>
        </div>

        {loading && (
          <p className="td-card cs-muted rounded-2xl p-8 text-center text-base">
            Loading curriculum…
          </p>
        )}
        {error && (
          <p className="mv-status-banner mv-status-banner--rose text-base font-semibold" role="alert">
            {error}
          </p>
        )}

        {!loading && (
          <>
            <KhdaAlignControl compact />

            <DocumentUploader
              textbook={textbook}
              onUploaded={(t) => {
                setTextbook(t);
                setChapters([]);
                setSelectedChapterId(null);
                setPreviewSubtopic(null);
                setDoubts([]);
                setEngagementNote(`Uploaded “${t.title}” — verify to extract curriculum.`);
                void load({ silent: true });
              }}
              onVerified={async ({ textbook: t, chapters: nextChapters }) => {
                setTextbook(t);
                setSelectedChapterId(null);
                setPreviewSubtopic(null);
                setEngagementNote(`Verified “${t.title}” — curriculum refreshed.`);
                if (nextChapters && nextChapters.length > 0) {
                  setChapters(nextChapters);
                  const first = [...nextChapters].sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0];
                  setSelectedChapterId(first?.id ?? null);
                } else {
                  setChapters([]);
                }
                await load({ silent: true });
              }}
            />

            <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-2">
              <ChapterList
                chapters={chapters}
                selectedId={selectedChapter?.id ?? selectedChapterId}
                onExplore={exploreChapter}
              />
              <SubtopicManager
                key={selectedChapter?.id ?? 'none'}
                chapter={selectedChapter}
                onUpdated={(id) => void refreshChapter(id)}
                onPreviewVideo={(sub) => {
                  setPreviewSubtopic(sub);
                  setEngagementNote(
                    sub.videoStatus === 'published'
                      ? `Published video live for students: ${sub.code}`
                      : `Previewing ${sub.code} video explainer`,
                  );
                }}
                onAssignActivity={(sub) => {
                  setPreviewSubtopic(sub);
                  setEngagementNote(`Assigned cinematic activity: ${sub.activityTitle ?? sub.title}`);
                }}
              />
            </div>

            <TeacherDoubtAssistant
              doubts={doubts}
              previewSubtopic={previewSubtopic}
              engagementNote={engagementNote}
              onReviewed={() => void load()}
              onContinue={() => setEngagementNote('Session continued — students may proceed.')}
              onAssignActivity={() =>
                setEngagementNote(
                  previewSubtopic?.activityTitle
                    ? `Activity assigned: ${previewSubtopic.activityTitle}`
                    : 'Select a subtopic with a gamified activity first.',
                )
              }
            />
          </>
        )}
        </AIToolHeader>
      </main>
    </TeacherWorkspaceLayout>
  );
}
