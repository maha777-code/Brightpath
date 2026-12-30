import { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import {
  FIXED_TOKEN_COSTS,
  PODCAST_DURATIONS,
  PODCAST_FORMATS,
  PODCAST_GRADE_LEVELS,
  PODCAST_STYLES,
  PODCAST_VOICES,
  type TeacherPodcast,
} from '@brightpath/shared';
import { api } from '@/lib/api';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { AIToolHeader } from '@/components/tools/AIToolHeader';
import { TOOL_WIZARD_CONTENT, TOOL_WIZARD_FRAME } from '@/components/tools/toolTheme';
import { TokenCostNotice } from '@/components/billing/TokenCostNotice';

export default function PodcastGenerator({ embedded = false }: { embedded?: boolean }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [topic, setTopic] = useState('');
  const [gradeLevel, setGradeLevel] = useState<(typeof PODCAST_GRADE_LEVELS)[number]>('6–8');
  const [podcastStyle, setPodcastStyle] = useState<(typeof PODCAST_STYLES)[number]>('Storytelling');
  const [format, setFormat] = useState<(typeof PODCAST_FORMATS)[number]>('Single host');
  const [duration, setDuration] = useState<(typeof PODCAST_DURATIONS)[number]>('Short ~2 min');
  const [customInstructions, setCustomInstructions] = useState('');
  const [standards, setStandards] = useState('');
  const [title, setTitle] = useState('');
  const [script, setScript] = useState('');
  const [hostVoiceId, setHostVoiceId] = useState<(typeof PODCAST_VOICES)[number]['id']>(PODCAST_VOICES[0].id);
  const [guestVoiceId, setGuestVoiceId] = useState<(typeof PODCAST_VOICES)[number]['id']>(PODCAST_VOICES[1].id);
  const [scriptBusy, setScriptBusy] = useState(false);
  const [renderBusy, setRenderBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [generated, setGenerated] = useState<TeacherPodcast | null>(null);

  const needsGuest = format !== 'Single host';
  const step1Ready =
    topic.trim().length > 1 && Boolean(gradeLevel) && Boolean(podcastStyle) && Boolean(format) && Boolean(duration);
  const step2Ready = title.trim().length > 1 && script.trim().length > 20 && Boolean(hostVoiceId);

  const scriptPayload = {
    topic: topic.trim(),
    gradeLevel,
    podcastStyle,
    format,
    duration,
    customInstructions: customInstructions.trim() || undefined,
    standards: standards.trim() || undefined,
  };

  const openStep2 = async () => {
    if (!step1Ready || scriptBusy) return;
    setScriptBusy(true);
    setError(null);
    setScriptFailed(false);
    try {
      const draft = await api.generatePodcastScript(scriptPayload);
      setTitle(draft.title);
      setScript(draft.script);
      setGenerated(null);
      setStep(2);
    } catch (err) {
      setTitle('');
      setScript('');
      setStep(1);
      setScriptFailed(true);
      setError(err instanceof Error ? err.message : 'Could not write the podcast script. Please try again.');
    } finally {
      setScriptBusy(false);
    }
  };

  const generatePodcast = async () => {
    if (!step2Ready || renderBusy) return;
    setRenderBusy(true);
    setError(null);
    try {
      const podcast = await api.renderPodcastAudio({
        ...scriptPayload,
        title: title.trim(),
        script: script.trim(),
        hostVoiceId,
        guestVoiceId: needsGuest ? guestVoiceId : undefined,
      });
      setGenerated(podcast);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate the podcast audio. Please try again.');
    } finally {
      setRenderBusy(false);
    }
  };

  const body = (
    <div className="mv-song min-h-0 flex-1 overflow-y-auto bg-[#f3f4f8] text-slate-800">
      <div className="w-full space-y-4 px-4 py-8 md:px-8">
        <nav className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <span>Educational Podcast Generator</span>
          <ChevronRight className="h-4 w-4" />
          <span className="font-medium text-slate-800">New podcast</span>
        </nav>

        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            <p>{error}</p>
            {scriptFailed ? (
              <button
                type="button"
                disabled={scriptBusy}
                onClick={() => void openStep2()}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 py-1 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Try again
              </button>
            ) : null}
          </div>
        ) : null}

        <section className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          <button type="button" className="flex w-full items-center justify-between px-5 py-4 text-left" onClick={() => setStep(1)}>
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">1</span>
              <div>
                <p className="text-base font-semibold text-slate-900">Podcast script</p>
                <p className="text-sm text-slate-500">Set your topic and style</p>
              </div>
            </div>
            <ChevronDown className={`h-5 w-5 text-slate-400 ${step === 1 ? 'rotate-180' : ''}`} />
          </button>
          {step === 1 ? (
            <div className="space-y-4 border-t border-slate-100 px-5 py-5">
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Topic<span className="ml-0.5 text-rose-500">*</span>
                </span>
                <input
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  placeholder="e.g. Sources of Water"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Grade level<span className="ml-0.5 text-rose-500">*</span>
                </span>
                <select
                  value={gradeLevel}
                  onChange={(event) => setGradeLevel(event.target.value as (typeof PODCAST_GRADE_LEVELS)[number])}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                >
                  {PODCAST_GRADE_LEVELS.map((grade) => (
                    <option key={grade} value={grade}>
                      {grade}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Podcast style<span className="ml-0.5 text-rose-500">*</span>
                </span>
                <select
                  value={podcastStyle}
                  onChange={(event) => setPodcastStyle(event.target.value as (typeof PODCAST_STYLES)[number])}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                >
                  {PODCAST_STYLES.map((style) => (
                    <option key={style} value={style}>
                      {style}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Format<span className="ml-0.5 text-rose-500">*</span>
                </span>
                <select
                  value={format}
                  onChange={(event) => setFormat(event.target.value as (typeof PODCAST_FORMATS)[number])}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                >
                  {PODCAST_FORMATS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Duration<span className="ml-0.5 text-rose-500">*</span>
                </span>
                <select
                  value={duration}
                  onChange={(event) => setDuration(event.target.value as (typeof PODCAST_DURATIONS)[number])}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                >
                  {PODCAST_DURATIONS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">Custom instructions</span>
                <textarea
                  value={customInstructions}
                  onChange={(event) => setCustomInstructions(event.target.value)}
                  placeholder="Any specific requirements or style preferences for the podcast?"
                  className="min-h-[96px] w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">Standard sets to align to</span>
                <textarea
                  value={standards}
                  onChange={(event) => setStandards(event.target.value)}
                  placeholder="e.g. CCSS.ELA-LITERACY.RI.5.3, NGSS MS-LS1-1, TEKS Science 7.10A..."
                  className="min-h-[72px] w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                />
              </label>
              <button
                type="button"
                disabled={!step1Ready || scriptBusy}
                onClick={() => void openStep2()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#7c6cf0] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#6d5ce6] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scriptBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Next
              </button>
            </div>
          ) : null}
        </section>

        <section className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          <button
            type="button"
            className="flex w-full items-center justify-between px-5 py-4 text-left disabled:opacity-60"
            onClick={() => script && setStep(2)}
            disabled={!script}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">2</span>
              <div>
                <p className="text-base font-semibold text-slate-900">Podcast settings</p>
                <p className="text-sm text-slate-500">Review script and choose voices</p>
              </div>
            </div>
            <ChevronDown className={`h-5 w-5 text-slate-400 ${step === 2 ? 'rotate-180' : ''}`} />
          </button>
          {step === 2 ? (
            <div className="space-y-4 border-t border-slate-100 px-5 py-5">
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">Podcast title</span>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">Script</span>
                <textarea
                  value={script}
                  onChange={(event) => setScript(event.target.value)}
                  className="min-h-[220px] w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm leading-relaxed outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                  {needsGuest ? 'Host voice' : 'Voice'}
                </span>
                <select
                  value={hostVoiceId}
                  onChange={(event) => setHostVoiceId(event.target.value as (typeof PODCAST_VOICES)[number]['id'])}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                >
                  {PODCAST_VOICES.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {voice.label}
                    </option>
                  ))}
                </select>
              </label>
              {needsGuest ? (
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                    {format === 'Interview' ? 'Guest voice' : 'Second host voice'}
                  </span>
                  <select
                    value={guestVoiceId}
                    onChange={(event) => setGuestVoiceId(event.target.value as (typeof PODCAST_VOICES)[number]['id'])}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-200"
                  >
                    {PODCAST_VOICES.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <TokenCostNotice cost={FIXED_TOKEN_COSTS.podcast_audio} jobLabel="Podcast audio" />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!step2Ready || renderBusy}
                  onClick={() => void generatePodcast()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#6d28d9] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#5b21b6] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {renderBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  Generate Podcast
                </button>
              </div>
            </div>
          ) : null}
        </section>

        <section className="rounded-xl bg-white px-5 py-6 shadow-sm ring-1 ring-slate-200">
          {generated?.audioUrl ? (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Ready</p>
              <h2 className="text-lg font-semibold text-slate-900">{generated.title}</h2>
              <p className="text-sm text-slate-500">
                {generated.topic} · {generated.gradeLevel} · {generated.podcastStyle} · {generated.format} · {generated.duration}
              </p>
              <audio controls src={generated.audioUrl} className="w-full" />
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-slate-500">Your podcast will generate here when complete.</p>
          )}
        </section>
      </div>
    </div>
  );

  if (embedded) return body;

  return (
    <DashboardLayout>
      <AIToolHeader
        toolName="Educational Podcast Generator"
        description="Generate an original podcast episode script and audio."
        className={TOOL_WIZARD_FRAME}
        contentClassName={TOOL_WIZARD_CONTENT}
      >
        {body}
      </AIToolHeader>
    </DashboardLayout>
  );
}
