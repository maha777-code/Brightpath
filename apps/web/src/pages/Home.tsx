import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  ClipboardList,
  Clock,
  Crown,
  FileText,
  Gamepad2,
  ListChecks,
  Lock,
  Mail,
  Mic,
  Music,
  Pencil,
  Plus,
  Presentation,
  School,
  Sparkles,
  Star,
} from 'lucide-react';
import { getTeacherToolById, hasAiToolAccess } from '@brightpath/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useDisplayUser } from '@/lib/displayUser';
import { workspaceForRole } from '@/lib/workspaceRole';
import { TeacherWorkspaceLayout } from '@/components/teacher/TeacherWorkspaceLayout';
import { SharadaPromptFrame } from '@/components/SharadaChatBadge';
import { proUpgradeHref } from '@/lib/proUpgrade';
import { voicePromptButtonClass } from '@/components/VoiceListeningIndicator';
import { useDictation } from '@/hooks/useDictation';
import { readSavedWorksheets } from '@/lib/savedWorksheets';

import { CYBER_FONT_STYLE } from '@/lib/theme';

const FONT = CYBER_FONT_STYLE;

const HOME_TOOL_IDS = [
  'curriculum-studio',
  'gamified-activity',
  'worksheet-generator',
  'lesson-plan',
  'family-email',
  'quiz-generator',
  'presentation-generator',
  'text-rewriter',
  'song-generator',
] as const;

const HOME_TOOL_LABELS: Record<(typeof HOME_TOOL_IDS)[number], string> = {
  'curriculum-studio': 'Curriculum & Textbook Studio',
  'gamified-activity': 'Gamified Activity',
  'worksheet-generator': 'Worksheet Generator',
  'lesson-plan': 'Lesson Plan',
  'family-email': 'Email Responder',
  'quiz-generator': 'Multiple Choice Quiz',
  'presentation-generator': 'Presentation Generator',
  'text-rewriter': 'Text Rewriter',
  'song-generator': 'Educational Song Generator',
};

const TOOL_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  'book-open': BookOpen,
  music: Music,
  'file-text': FileText,
  pencil: Pencil,
  'clipboard-list': ClipboardList,
  'list-checks': ListChecks,
  'gamepad-2': Gamepad2,
  presentation: Presentation,
  mail: Mail,
  school: School,
};

const RECENT_ACTIVITY = [
  {
    id: 'act-1',
    title: 'Photosynthesis Lesson Plan - 9th Grade...',
    type: 'Lesson Plan',
    href: '/teacher/tools/lesson-plan-generator',
  },
  {
    id: 'act-2',
    title: 'Photosynthesis explained',
    type: 'Lesson Plan',
    href: '/teacher/tools/lesson-plan-generator',
  },
  {
    id: 'act-3',
    title: 'World War II Worksheet',
    type: 'Worksheet Generator',
    href: '/teacher/tools/worksheet-generator',
  },
  {
    id: 'act-4',
    title: 'Data import and visualization in python',
    type: 'Multiple Choice Quiz / Assessment',
    href: '/teacher/tools/quiz-generator',
  },
] as const;

export function HomePage() {
  const { role, planType, subscriptionStatus, user, teacher, parent } = useAuth();
  const email = user?.email ?? teacher?.email ?? parent?.email ?? null;
  const { firstName } = useDisplayUser();
  const workspace = workspaceForRole(role);
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [prompt, setPrompt] = useState('');
  const [reply, setReply] = useState<string | null>(null);
  const [savedWorksheets, setSavedWorksheets] = useState(() => readSavedWorksheets());
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const studioAccess = hasAiToolAccess({ role, email, planType, subscriptionStatus, requiredPlan: 'pro' });
  const { listening, toggle } = useDictation((text) => {
    setPrompt((current) => (current.trim() ? `${current.trim()} ${text}` : text));
    setReply(null);
  });

  const recommendedTools = useMemo(
    () => {
      const ids =
        role === 'org_admin' || role === 'center_admin'
          ? (['classroom', ...HOME_TOOL_IDS] as const)
          : HOME_TOOL_IDS;
      return ids.map((id) => {
        const tool = getTeacherToolById(id);
        return {
          id,
          name: id === 'classroom' ? 'Classroom' : HOME_TOOL_LABELS[id as (typeof HOME_TOOL_IDS)[number]],
          description: tool?.description ?? '',
          route: tool?.href ?? '/teacher/tools',
          iconName: tool?.icon ?? 'sparkles',
        };
      });
    },
    [role],
  );

  useEffect(() => {
    const refresh = () => setSavedWorksheets(readSavedWorksheets());
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    void api
      .teacherTools()
      .then((res) => setFavoriteIds(res.favoriteIds))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const field = textareaRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.max(88, Math.min(field.scrollHeight, 220))}px`;
  }, [prompt]);

  const toggleFavorite = async (toolId: string) => {
    const wasFav = favoriteIds.includes(toolId);
    setFavoriteIds((prev) => (wasFav ? prev.filter((id) => id !== toolId) : [...prev, toolId]));
    try {
      const res = await api.toggleTeacherToolFavorite(toolId);
      setFavoriteIds(res.favoriteIds);
    } catch {
      setFavoriteIds((prev) => (wasFav ? [...prev, toolId] : prev.filter((id) => id !== toolId)));
    }
  };

  const openRecommended = (id: string, route: string) => {
    if (id === 'curriculum-studio' && !studioAccess) return;
    navigate(route);
  };

  const sendPrompt = useCallback(() => {
    const text = prompt.trim();
    if (!text) return;
    navigate('/chat/sharada', {
      state: {
        prompt: text,
        initialPrompt: text,
        topic: text.slice(0, 30),
        startedAt: Date.now(),
      },
    });
  }, [navigate, prompt]);

  return (
    <TeacherWorkspaceLayout>
      <div
        className="custom-scrollbar flex h-full min-h-screen w-full flex-col justify-between overflow-y-auto bg-[#040711] p-8 font-sans text-slate-100"
        style={FONT}
      >
        <section className="w-full text-center">
          <SharadaPromptFrame name={firstName || workspace.greetingFallback} onChat={() => navigate('/chat/sharada')}>
          <form
            className="flex min-h-[150px] w-full flex-col justify-between rounded-3xl border border-slate-800/90 bg-gradient-to-b from-slate-900/90 via-slate-900/80 to-slate-950/90 p-5 text-left shadow-[0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-2xl transition-all duration-300 focus-within:border-cyan-500/60 focus-within:ring-2 focus-within:ring-cyan-500/20"
            onSubmit={(event) => {
              event.preventDefault();
              sendPrompt();
            }}
          >
            <textarea
              ref={textareaRef}
              rows={3}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  sendPrompt();
                }
              }}
              placeholder="Ask Sharada or enter prompt..."
              className="custom-scrollbar min-h-[88px] w-full flex-1 resize-none overflow-y-auto border-none bg-transparent px-2 py-1 font-sans text-base font-normal leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-0 md:text-lg"
              style={FONT}
            />
            <div className="mt-2 flex items-center justify-between border-t border-slate-800/80 pt-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  className="cursor-pointer appearance-none rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 text-slate-400 transition-all hover:border-slate-700 hover:text-cyan-400"
                  aria-label="Add file or attachment"
                  title="Attach file"
                  onClick={() => fileRef.current?.click()}
                >
                  <Plus className="h-4 w-4" />
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  className="hidden"
                  accept="image/*,.pdf,.doc,.docx,.txt"
                  onChange={() => {
                    setReply('Sharada: Attachment added. Tell me how you’d like to use this file.');
                  }}
                />
                <button
                  type="button"
                  className={voicePromptButtonClass(listening)}
                  aria-label={listening ? 'Stop recording' : 'Use voice input'}
                  title="Voice Input"
                  onClick={() => {
                    const started = toggle();
                    if (!started) {
                      setReply('Voice input needs a browser that supports speech recognition.');
                    }
                  }}
                >
                  <span className={`rounded-lg p-1 ${listening ? 'bg-white/20 text-white' : 'bg-cyan-500/20 text-cyan-400'}`}>
                    <Mic className="h-4 w-4" />
                  </span>
                  <span className="font-semibold">{listening ? 'Listening...' : 'Voice'}</span>
                </button>
                <button
                  type="button"
                  className="mv-image-chip hidden cursor-pointer appearance-none items-center gap-1.5 rounded-xl border border-cyan-500/20 bg-cyan-950/40 px-3.5 py-2 text-xs font-medium text-cyan-300 shadow-sm md:inline-flex"
                  onClick={() => {
                    setPrompt('Generate a classroom image of ');
                    setReply(null);
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" /> New! Ask Sharada to generate images
                </button>
              </div>
              <button
                type="submit"
                disabled={!prompt.trim()}
                className={`flex appearance-none items-center justify-center rounded-2xl p-3 font-bold shadow-md transition-all duration-300 ${
                  prompt.trim()
                    ? 'cursor-pointer border-0 bg-gradient-to-r from-cyan-500 to-blue-500 text-slate-950 shadow-[0_0_20px_rgba(6,182,212,0.4)] hover:scale-105 hover:from-cyan-400 hover:to-blue-400'
                    : 'cursor-not-allowed border border-slate-700/50 bg-slate-800/80 text-slate-600'
                }`}
                aria-label="Send message"
              >
                <ArrowUp className="h-5 w-5 stroke-[2.5]" />
              </button>
            </div>
          </form>

          {reply ? (
            <p className="mt-3 w-full rounded-xl border border-slate-800 bg-[#080d1a] px-4 py-3 text-left text-lg text-slate-300">
              {reply}
            </p>
          ) : null}
          </SharadaPromptFrame>
        </section>

        <div className="mt-10 grid w-full flex-1 grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-normal text-slate-300">
                <strong className="mr-1 text-xl font-black text-white">Recommended tools.</strong>
                <span className="text-base text-slate-300">Curated for you, based on your profile and MindVault activity.</span>
              </h2>
              <button
                type="button"
                onClick={() => navigate('/teacher/tools')}
                className="inline-flex shrink-0 cursor-pointer appearance-none items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2 text-base font-bold text-cyan-400 transition-all hover:bg-cyan-500/20"
              >
                Discover all tools <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid w-full grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {recommendedTools.map((tool) => {
                const Icon = TOOL_ICONS[tool.iconName] ?? Sparkles;
                const favorited = favoriteIds.includes(tool.id);
                const locked = tool.id === 'curriculum-studio' && !studioAccess;
                return (
                  <div
                    key={tool.id}
                    role={locked ? undefined : 'link'}
                    tabIndex={locked ? undefined : 0}
                    aria-disabled={locked || undefined}
                    onClick={locked ? undefined : () => openRecommended(tool.id, tool.route)}
                    onKeyDown={
                      locked
                        ? undefined
                        : (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              openRecommended(tool.id, tool.route);
                            }
                          }
                    }
                    className={
                      locked
                        ? 'flex min-h-[160px] cursor-default flex-col justify-between rounded-2xl border border-amber-500/25 bg-[#080d1a] p-5 shadow-lg'
                        : 'group flex min-h-[160px] cursor-pointer flex-col justify-between rounded-2xl border border-slate-800/80 bg-[#080d1a] p-5 shadow-lg transition-all duration-200 hover:border-cyan-500/40 hover:bg-[#0b1326]'
                    }
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={`rounded-xl border p-2.5 ${locked ? 'border-slate-700/60 bg-[#0e172a] text-slate-500' : 'border-cyan-500/20 bg-[#0e172a] text-cyan-400'}`}>
                          <Icon className="h-5 w-5" />
                        </div>
                        {locked ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-amber-300">
                            <Lock className="h-3 w-3" /> Subscribe
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className={`cursor-pointer appearance-none border-0 bg-transparent p-0 ${favorited ? 'text-amber-400' : 'text-slate-600 hover:text-amber-400'}`}
                        aria-label={favorited ? `Unpin ${tool.name}` : `Pin ${tool.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          void toggleFavorite(tool.id);
                        }}
                      >
                        <Star className="h-4 w-4" fill={favorited ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                    <div>
                      <h3 className={`mt-3 text-lg font-extrabold transition-colors ${locked ? 'text-slate-300' : 'text-white group-hover:text-cyan-300'}`}>{tool.name}</h3>
                      <p className={`mt-1 line-clamp-2 text-base leading-relaxed ${locked ? 'text-slate-400' : 'text-slate-300'}`}>{tool.description}</p>
                      {locked ? (
                        <button
                          type="button"
                          onClick={() => navigate(proUpgradeHref(role))}
                          className="mt-4 inline-flex cursor-pointer appearance-none items-center gap-1.5 rounded-xl border-0 bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.3)] transition hover:brightness-110"
                        >
                          <Crown className="h-4 w-4" /> Upgrade
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-5">
            <h2 className="text-base font-normal text-slate-300">
              <strong className="mr-1 text-xl font-black text-white">Recent activity.</strong>
              <span className="text-base text-slate-300">{workspace.activity}</span>
            </h2>
            <div className="mt-4 w-full space-y-4 rounded-2xl border border-slate-800/80 bg-[#080d1a] p-5 shadow-lg">
              {savedWorksheets.map((item) => (
                <div
                  key={item.id}
                  className="group cursor-pointer space-y-1.5 rounded-xl border border-amber-500/20 bg-[#0a0f20] p-4 transition-all hover:bg-slate-800/50"
                  onClick={() =>
                    navigate('/teacher/tools/worksheet-generator', { state: { savedWorksheetId: item.id } })
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      navigate('/teacher/tools/worksheet-generator', { state: { savedWorksheetId: item.id } });
                    }
                  }}
                  role="link"
                  tabIndex={0}
                >
                  <h4 className="line-clamp-1 text-lg font-bold text-slate-100 transition-colors group-hover:text-cyan-400">
                    {item.title}
                  </h4>
                  <div className="flex items-center justify-between text-sm font-medium text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-amber-400" /> Saved worksheet
                    </span>
                    <span>{item.gradeLevel}</span>
                  </div>
                </div>
              ))}
              {RECENT_ACTIVITY.map((act) => (
                <div
                  key={act.id}
                  className="group cursor-pointer space-y-1.5 rounded-xl border border-slate-800/60 bg-[#0a0f20] p-4 transition-all hover:bg-slate-800/50"
                  onClick={() => navigate(act.href)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      navigate(act.href);
                    }
                  }}
                  role="link"
                  tabIndex={0}
                >
                  <h4 className="line-clamp-1 text-lg font-bold text-slate-100 transition-colors group-hover:text-cyan-400">
                    {act.title}
                  </h4>
                  <div className="flex items-center justify-between text-sm font-medium text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-slate-500" /> {act.type}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </TeacherWorkspaceLayout>
  );
}

export default HomePage;
