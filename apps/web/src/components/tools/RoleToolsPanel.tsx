import { useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  ClipboardList,
  Crown,
  Eye,
  FileText,
  Gamepad2,
  ListChecks,
  Mail,
  School,
  MessageSquare,
  Mic,
  Monitor,
  Music,
  Pencil,
  Sparkles,
  Star,
  Youtube,
} from 'lucide-react';
import { hasAiToolAccess, TEACHER_TOOLS_CATALOG, teacherToolBadges } from '@brightpath/shared';
import { useAuth } from '@/context/AuthContext';
import { canUserAccessTool, toolsForAppRole, type ToolDefinition } from '@/config/toolsRegistry';
import { ToolRenderer } from '@/components/tools/ToolRenderer';
import { AIToolWizardModal } from '@/components/tools/AIToolWizardModal';
import { ProUpgradeDialog } from '@/components/billing/ProUpgradeDialog';
import { CURRICULUM_STUDIO_PATH } from '@/pages/tools/CurriculumTextbookStudio';
import { proUpgradeHref } from '@/lib/proUpgrade';

function planPill(plan: ToolDefinition['targetPlan']): string {
  if (plan === 'Pro') return 'Teacher';
  if (plan === 'Enterprise') return 'Enterprise';
  return 'Free';
}

const TOOL_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  'book-open': BookOpen,
  music: Music,
  mic: Mic,
  'file-text': FileText,
  pencil: Pencil,
  'clipboard-list': ClipboardList,
  'list-checks': ListChecks,
  'gamepad-2': Gamepad2,
  presentation: Monitor,
  'message-square': MessageSquare,
  youtube: Youtube,
  mail: Mail,
  school: School,
  sparkles: Sparkles,
};

/** Lists registry tools this role may open and renders the same production component. */
export function RoleToolsPanel({
  tone = 'light',
  showHeading = true,
}: {
  tone?: 'light' | 'dark';
  showHeading?: boolean;
  /** Kept so existing callers compile. The wizard header owns close and expand. */
  hideOuterClose?: boolean;
}) {
  const { role, planType, subscriptionStatus, user, teacher, parent } = useAuth();
  const email = user?.email ?? teacher?.email ?? parent?.email ?? null;
  const navigate = useNavigate();
  const tools = toolsForAppRole(role, email);
  const [active, setActive] = useState<ToolDefinition | null>(null);
  const [denied, setDenied] = useState('');
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const studioAccess = hasAiToolAccess({ role, email, planType, subscriptionStatus, requiredPlan: 'pro' });
  const launch = (tool: ToolDefinition) => {
    if (!canUserAccessTool({ role, email }, tool.allowedRoles)) {
      setDenied('This tool is not available for your role');
      setActive(null);
      return;
    }
    setDenied('');
    if (tool.id === 'classroom') {
      navigate('/teacher/tools/classroom');
      return;
    }
    if (tool.id === 'curriculum-studio') {
      if (!hasAiToolAccess({ role, email, planType, subscriptionStatus, requiredPlan: 'pro' })) {
        setUpgradeOpen(true);
        return;
      }
      navigate(CURRICULUM_STUDIO_PATH);
      return;
    }
    setActive(tool);
  };
  const dark = tone === 'dark';

  if (!tools.length) return null;

  return (
    <section className={dark ? 'space-y-3' : 'rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm'}>
      {showHeading ? (
        <>
          <h2 className={dark ? 'text-lg font-extrabold tracking-tight text-white' : 'text-sm font-extrabold text-slate-800'}>AI Tools</h2>
          <p className={dark ? 'text-xs font-medium text-slate-400 sm:text-sm' : 'text-xs text-slate-500'}>
            Tools available for your role. Opening one uses the same generator as the teacher workspace.
          </p>
        </>
      ) : null}
      {denied ? (
        <p className={dark ? 'text-sm font-semibold text-rose-300' : 'text-sm font-semibold text-rose-600'}>{denied}</p>
      ) : null}
      {dark ? (
        <div className="grid w-full grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {tools.map((tool) => {
            const Icon = TOOL_ICONS[tool.icon] ?? Sparkles;
            const catalogTool = TEACHER_TOOLS_CATALOG.find((item) => item.id === tool.id);
            const badges = catalogTool ? teacherToolBadges(catalogTool) : [];
            if (tool.id === 'curriculum-studio' && !studioAccess) {
              return (
                <div
                  key={tool.id}
                  aria-disabled
                  className="flex cursor-default flex-col justify-between rounded-2xl border border-amber-500/25 bg-[#090e1a] p-5 text-left text-white shadow-lg"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="rounded-xl border border-slate-700/60 bg-[#0e172a] p-2.5 text-slate-500">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-sm font-extrabold uppercase tracking-wider text-amber-300">
                        Subscribe
                      </span>
                    </div>
                    <h3 className="mt-3 line-clamp-1 text-lg font-bold tracking-tight text-slate-300">{tool.title}</h3>
                    <p className="mt-1 line-clamp-2 min-h-[3.25rem] text-base leading-relaxed text-slate-400">{tool.description}</p>
                  </div>
                  <div className="mt-2 border-t border-slate-800/60 pt-4">
                    <button
                      type="button"
                      onClick={() => navigate(proUpgradeHref(role))}
                      className="inline-flex cursor-pointer appearance-none items-center gap-1.5 rounded-xl border-0 bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:brightness-110"
                    >
                      <Crown className="h-4 w-4" /> Upgrade
                    </button>
                  </div>
                </div>
              );
            }
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => launch(tool)}
                className="group flex cursor-pointer appearance-none flex-col justify-between rounded-2xl border border-slate-800/80 bg-[#090e1a] p-5 text-left text-white shadow-lg transition-all duration-200 hover:border-cyan-500/40 hover:bg-[#0c1426]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="rounded-xl border border-cyan-500/20 bg-[#0e172a] p-2.5 text-cyan-400 transition-colors group-hover:border-cyan-500/40">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex items-center gap-2">
                      {badges.map((badge) => (
                        <span
                          key={badge}
                          className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-sm font-extrabold uppercase tracking-wider text-cyan-400"
                        >
                          {badge}
                        </span>
                      ))}
                      <Star className="h-4 w-4 text-slate-600 transition-colors group-hover:text-amber-400" />
                    </div>
                  </div>
                  <h3 className="mt-3 line-clamp-1 text-lg font-bold tracking-tight text-white transition-colors group-hover:text-cyan-300">
                    {tool.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 min-h-[3.25rem] text-base leading-relaxed text-slate-400">{tool.description}</p>
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-slate-800/60 pt-4">
                  <span className="inline-flex items-center gap-1.5 text-base font-bold text-cyan-400 group-hover:underline">
                    <Eye className="h-4 w-4" /> Open Tool
                  </span>
                  <span className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-sm font-extrabold uppercase text-slate-400">
                    {planPill(tool.targetPlan)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {tools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => launch(tool)}
              className="cursor-pointer appearance-none rounded-xl border border-slate-200 bg-slate-50 p-4 text-left hover:border-indigo-300"
            >
              <span className="block text-sm font-bold">{tool.title}</span>
              <span className="mt-1 block text-xs text-slate-500">{tool.description}</span>
            </button>
          ))}
        </div>
      )}
      {active ? (
        <AIToolWizardModal
          isOpen
          onClose={() => setActive(null)}
          toolName={active.title}
          description={active.description}
          defaultExpanded={active.id === 'quiz-generator'}
        >
          <ToolRenderer tool={active} embed hideHeader onClose={() => setActive(null)} />
        </AIToolWizardModal>
      ) : null}
      <ProUpgradeDialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />
    </section>
  );
}
