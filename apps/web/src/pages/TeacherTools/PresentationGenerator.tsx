import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, FileText, Loader2, Mic, Paperclip, Sparkles, Star } from 'lucide-react';
import {
  LESSON_PLAN_GRADE_LEVELS,
  PRESENTATION_SLIDE_OPTIONS,
  PRESENTATION_THEMES,
  formatScienceText,
  presentationSlideTarget,
  slideLayout,
  type PresentationPayload,
  type PresentationResponse,
  type PresentationSlide,
  type PresentationSlideCount,
  type PresentationTheme,
} from '@brightpath/shared';
import {
  exportPresentationGoogleSlides,
  exportPresentationPdf,
  exportPresentationPptx,
  presentationSlideFrames,
} from '@/lib/presentationExport';
import { api } from '@/lib/api';
import { ToolErrorRetry } from '@/components/tools/ToolErrorRetry';
import {
  documentContext,
  documentImages,
  extractDocumentText,
  type AttachedDocument,
} from '@/lib/extractDocumentText';

const WORD_LIMIT = 75_000;
const FIELD = 'mv-pres-field mt-2 w-full rounded-xl px-4 py-3 text-sm outline-none focus:border-violet-400';

const THEME_STYLE: Record<
  PresentationTheme,
  {
    stage: string;
    wash: string;
    card: string;
    title: string;
    body: string;
    chip: string;
    dot: string;
    art: string;
    paper: string;
    ink: string;
    muted: string;
    accent: string;
    soft: string;
    band: string;
    onBand: string;
  }
> = {
  made: { stage: '#1a241c', wash: '#f6f4ee', card: '#f7f6f1', title: '#1c3a2a', body: '#2d4a38', chip: '#f7f6f1', dot: '#2f6b3a', art: 'linear-gradient(160deg,#dce8d8,#2f6b3a 48%,#1c3a2a)', paper: '#f7f6f1', ink: '#1c3a2a', muted: '#3d5346', accent: '#2f6b3a', soft: '#e7efe6', band: '#1c3a2a', onBand: '#f7f6f1' },
  light: { stage: '#ececef', wash: '#f4f4f5', card: '#ffffff', title: '#18181b', body: '#3f3f46', chip: '#f4f4f5', dot: '#d4d4d8', art: 'linear-gradient(160deg,#fafafa,#d4d4d8 55%,#71717a)', paper: '#ffffff', ink: '#18181b', muted: '#3f3f46', accent: '#52525b', soft: '#f4f4f5', band: '#18181b', onBand: '#fafafa' },
  dark: { stage: '#0c0e14', wash: '#eef1f6', card: '#18181b', title: '#fafafa', body: '#d4d4d8', chip: '#27272a', dot: '#52525b', art: 'linear-gradient(160deg,#3f3f46,#18181b 50%,#09090b)', paper: '#18181b', ink: '#fafafa', muted: '#d4d4d8', accent: '#e4e4e7', soft: '#27272a', band: '#09090b', onBand: '#fafafa' },
  magic: { stage: '#140c24', wash: '#f6f3ff', card: '#f5f3ff', title: '#1e1b4b', body: '#4c1d95', chip: '#ede9fe', dot: '#c4b5fd', art: 'linear-gradient(160deg,#f3e8ff,#7c3aed 46%,#4c1d95)', paper: '#f5f3ff', ink: '#1e1b4b', muted: '#5b21b6', accent: '#7c3aed', soft: '#ede9fe', band: '#4c1d95', onBand: '#f5f3ff' },
  playful: { stage: '#1a120c', wash: '#fff8f1', card: '#fffbeb', title: '#1c1917', body: '#44403c', chip: '#fffbeb', dot: '#fbbf24', art: 'linear-gradient(160deg,#fef3c7,#f59e0b 50%,#c2410c)', paper: '#fffbeb', ink: '#1c1917', muted: '#44403c', accent: '#d97706', soft: '#fef3c7', band: '#c2410c', onBand: '#fffbeb' },
  chalk: { stage: '#0d1f18', wash: '#f3faf6', card: '#f0fdf4', title: '#052e16', body: '#14532d', chip: '#dcfce7', dot: '#4ade80', art: 'linear-gradient(160deg,#bbf7d0,#166534 48%,#052e16)', paper: '#052e16', ink: '#ecfdf5', muted: '#bbf7d0', accent: '#4ade80', soft: '#14532d', band: '#022c22', onBand: '#ecfdf5' },
  notebook: { stage: '#f3efe6', wash: '#f7f4ee', card: '#fffdf8', title: '#1e3a5f', body: '#334155', chip: '#eff6ff', dot: '#93c5fd', art: 'linear-gradient(160deg,#eff6ff,#93c5fd 50%,#1e3a5f)', paper: '#fffdf8', ink: '#1e3a5f', muted: '#334155', accent: '#2563eb', soft: '#dbeafe', band: '#1e3a5f', onBand: '#fffdf8' },
  scholar: { stage: '#0b1220', wash: '#f4f7fb', card: '#f8fafc', title: '#0f172a', body: '#334155', chip: '#e2e8f0', dot: '#eab308', art: 'linear-gradient(160deg,#fef9c3,#1e293b 52%,#0f172a)', paper: '#0f172a', ink: '#f8fafc', muted: '#cbd5e1', accent: '#eab308', soft: '#1e293b', band: '#020617', onBand: '#fef9c3' },
};

type SlideColors = (typeof THEME_STYLE)[PresentationTheme];

function stageInk(stage: string, title: string): string {
  const n = Number.parseInt(stage.replace('#', ''), 16);
  const lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
  return lum < 150 ? '#f8fafc' : title;
}

function countWords(value: string): number {
  return value.trim() ? value.trim().split(/\s+/).length : 0;
}

function science(value: string): string {
  return formatScienceText(value);
}

function fileWords(files: AttachedDocument[]): number {
  return countWords(files.map((file) => file.extractedText).join(' '));
}

function useDictation(onAppend: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<{ stop: () => void } | null>(null);

  const toggle = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const Speech = (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec })
      .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;
    if (!Speech) return;
    const rec = new Speech();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript?.trim();
      if (text) onAppend(text);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  return { listening, toggle };
}

type SpeechRec = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  onend: (() => void) | null;
};

function FileRow({
  files,
  words,
  onPick,
  onRemove,
}: {
  files: AttachedDocument[];
  words: number;
  onPick: (list: FileList | null) => void;
  onRemove: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="mt-3">
      <div className="mv-pres-muted flex items-center justify-between gap-3 text-xs">
        <button
          type="button"
          className="mv-pres-field inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold"
          onClick={() => inputRef.current?.click()}
        >
          <FileText className="h-3.5 w-3.5" />
          Add File
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <span>Total file word count: {words.toLocaleString()}/{WORD_LIMIT.toLocaleString()}</span>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx,.txt,.md,image/*"
          className="hidden"
          multiple
          onChange={(event) => {
            onPick(event.target.files);
            event.target.value = '';
          }}
        />
      </div>
      {files.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {files.map((file) => (
            <li key={file.id} className="mv-pres-field inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs">
              {file.isProcessing ? 'Reading…' : file.name}
              <button type="button" className="mv-pres-muted" onClick={() => onRemove(file.id)} aria-label={`Remove ${file.name}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function slideImageSrc(src: string): string {
  if (typeof window === 'undefined') return src;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return src.replace('://localhost:', '://127.0.0.1:');
  return src;
}

function SlidePicture({ src }: { src: string }) {
  return <img src={slideImageSrc(src)} alt="" className="h-full w-full object-contain" crossOrigin="anonymous" />;
}

function looksLikeEquation(value: string): boolean {
  return /→|->|=/.test(value) && /[A-Za-z][0-9₀-₉]|CO|H₂O|H2O|O₂|O2/.test(value);
}

function PageNumber({ index, colors }: { index: number; colors: SlideColors }) {
  if (index === 0) return null;
  return (
    <span className="mv-slide-copy absolute bottom-[4%] right-[4%] opacity-70" style={{ color: colors.muted }}>
      {index + 1}
    </span>
  );
}

function SlideCopy({ slide, colors }: { slide: PresentationSlide; colors: SlideColors }) {
  return (
    <>
      {slide.subtitle ? <p className="mv-slide-copy mt-[0.45em] line-clamp-2" style={{ color: colors.muted }}>{science(slide.subtitle)}</p> : null}
      {slide.bullets.length ? (
        <ul className="mv-slide-copy mt-[0.7em] list-disc space-y-[0.35em] pl-[1.15em]">
          {slide.bullets.slice(0, 4).map((item) => (
            <li key={item} className="line-clamp-2">{science(item)}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function VisualSlide({ slide, index, colors }: { slide: PresentationSlide; index: number; colors: SlideColors }) {
  const layout = slideLayout(slide, index);
  const picture = slide.imageUrl ? <SlidePicture src={slide.imageUrl} /> : null;
  if (layout === 'cover') {
    return (
      <div className="mv-slide-canvas mv-pres-slide relative overflow-hidden" style={{ background: colors.band, color: '#ffffff' }}>
        {slide.imageUrl ? <img src={slideImageSrc(slide.imageUrl)} alt="" className="absolute inset-0 h-full w-full object-cover" crossOrigin="anonymous" /> : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
        <div className="absolute bottom-[10%] right-[7%] max-w-[70%] text-right">
          <h2 className="mv-slide-title font-semibold tracking-tight text-white">{science(slide.title)}</h2>
          {slide.subtitle ? <p className="mv-slide-copy mt-[0.55em] inline-block rounded-md bg-black/45 px-[0.7em] py-[0.28em] text-white">{science(slide.subtitle)}</p> : null}
        </div>
      </div>
    );
  }
  if (layout === 'quote') {
    return (
      <div className="mv-slide-canvas mv-pres-slide relative flex flex-col justify-center px-[10%]" style={{ background: colors.paper, color: colors.ink }}>
        <h2 className="mv-slide-title max-w-[18ch] font-semibold tracking-tight">{science(slide.title)}</h2>
        {slide.subtitle && slide.subtitle !== slide.title ? (
          <p className="mv-slide-copy mt-[0.8em] max-w-[42ch]" style={{ color: colors.muted }}>{science(slide.subtitle)}</p>
        ) : null}
        <PageNumber index={index} colors={colors} />
      </div>
    );
  }
  if (layout === 'closer') {
    return (
      <div className="mv-slide-canvas mv-pres-slide relative flex flex-col justify-center px-[10%]" style={{ background: colors.paper, color: colors.ink }}>
        <h2 className="mv-slide-title max-w-[22ch] font-semibold tracking-tight">{science(slide.title)}</h2>
        {slide.subtitle || slide.bullets[0] ? (
          <p className="mv-slide-copy mt-[0.8em] max-w-[46ch]" style={{ color: colors.muted }}>{science(slide.subtitle || slide.bullets[0])}</p>
        ) : null}
        <PageNumber index={index} colors={colors} />
      </div>
    );
  }
  if (layout === 'cards') {
    const items = slide.bullets.slice(0, 3);
    return (
      <div className="mv-slide-canvas mv-pres-slide relative flex flex-col px-[6%] py-[7%]" style={{ background: colors.paper, color: colors.ink }}>
        <h2 className="mv-slide-title font-semibold tracking-tight">{science(slide.title)}</h2>
        {slide.subtitle ? (
          <p className={`${looksLikeEquation(slide.subtitle) ? 'mv-slide-title mt-[0.45em] text-[0.72em]' : 'mv-slide-copy mt-[0.35em]'}`} style={{ color: looksLikeEquation(slide.subtitle) ? colors.ink : colors.muted }}>
            {science(slide.subtitle)}
          </p>
        ) : null}
        <div className={`mt-[4%] grid min-h-0 flex-1 gap-[2.5%] ${items.length > 2 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {items.map((item, itemIndex) => (
            <div key={item} className="flex min-h-0 flex-col justify-between rounded-[1.2cqw] p-[7%]" style={{ background: colors.soft }}>
              <span className="font-semibold" style={{ color: colors.accent, fontSize: 'clamp(1rem, 2.4cqw, 1.6rem)' }}>{itemIndex + 1}</span>
              <p className="mv-slide-copy line-clamp-4">{science(item)}</p>
            </div>
          ))}
        </div>
        <PageNumber index={index} colors={colors} />
      </div>
    );
  }
  if (layout === 'steps') {
    return (
      <div className="mv-slide-canvas mv-pres-slide relative flex flex-col justify-center px-[8%] py-[7%]" style={{ background: colors.paper, color: colors.ink }}>
        <h2 className="mv-slide-title font-semibold tracking-tight">{science(slide.title)}</h2>
        {slide.subtitle ? (
          <p className={`${looksLikeEquation(slide.subtitle) ? 'mv-slide-title mt-[0.45em] text-[0.72em]' : 'mv-slide-copy mt-[0.35em]'}`} style={{ color: looksLikeEquation(slide.subtitle) ? colors.ink : colors.muted }}>
            {science(slide.subtitle)}
          </p>
        ) : null}
        <ol className="mt-[4%] space-y-[0.55em]">
          {slide.bullets.slice(0, 4).map((item) => (
            <li key={item} className="mv-slide-copy flex items-start gap-[0.7em]">
              <span className="mt-[0.35em] h-[0.55em] w-[0.55em] shrink-0 rounded-full" style={{ background: colors.accent }} />
              <span className="line-clamp-2">{science(item)}</span>
            </li>
          ))}
        </ol>
        <PageNumber index={index} colors={colors} />
      </div>
    );
  }
  if (layout === 'focus' || layout === 'split') {
    const imageOnLeft = layout === 'focus';
    return (
      <div className="mv-slide-canvas mv-pres-slide relative flex flex-col px-[6%] py-[6%]" style={{ background: colors.paper, color: colors.ink }}>
        <h2 className="mv-slide-title font-semibold tracking-tight">{science(slide.title)}</h2>
        <div className={`mt-[4%] grid min-h-0 flex-1 items-center gap-[4%] ${imageOnLeft ? 'grid-cols-[1.05fr_0.95fr]' : 'grid-cols-[0.95fr_1.05fr]'}`}>
          {imageOnLeft ? <div className="flex h-full min-h-[18cqw] items-center justify-center overflow-hidden rounded-[1cqw] bg-white">{picture}</div> : null}
          <div className="min-w-0">
            <SlideCopy slide={slide} colors={colors} />
          </div>
          {!imageOnLeft ? <div className="flex h-full min-h-[18cqw] items-center justify-center overflow-hidden rounded-[1cqw] bg-white">{picture}</div> : null}
        </div>
        <PageNumber index={index} colors={colors} />
      </div>
    );
  }
  return (
    <div className="mv-slide-canvas mv-pres-slide relative flex flex-col justify-center px-[8%] py-[7%]" style={{ background: colors.paper, color: colors.ink }}>
      <h2 className="mv-slide-title font-semibold tracking-tight">{science(slide.title)}</h2>
      <SlideCopy slide={slide} colors={colors} />
      <PageNumber index={index} colors={colors} />
    </div>
  );
}

export function PresentationGenerator({ embedded = false }: { embedded?: boolean }) {
  const [gradeLevel, setGradeLevel] = useState('9th grade');
  const [slideCount, setSlideCount] = useState<PresentationSlideCount>('standard');
  const [topic, setTopic] = useState('');
  const [criteria, setCriteria] = useState('');
  const [topicFiles, setTopicFiles] = useState<AttachedDocument[]>([]);
  const [criteriaFiles, setCriteriaFiles] = useState<AttachedDocument[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState<{
    body: PresentationPayload;
    instruction: string;
    isRevision: boolean;
    message: string;
  } | null>(null);
  const [deck, setDeck] = useState<PresentationResponse | null>(null);
  const [shown, setShown] = useState(0);
  const [phase, setPhase] = useState<'form' | 'studio'>('form');
  const [theme, setTheme] = useState<PresentationTheme>('made');
  const [promptOpen, setPromptOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [thread, setThread] = useState<string[]>([]);
  const [revising, setRevising] = useState(false);
  const [favorited, setFavorited] = useState(false);
  const seenDeck = useRef(false);
  const studioRef = useRef<HTMLDivElement | null>(null);
  const topicMic = useDictation((text) => setTopic((prev) => (prev ? `${prev} ${text}` : text)));
  const criteriaMic = useDictation((text) => setCriteria((prev) => (prev ? `${prev} ${text}` : text)));

  const topicWordCount = countWords(topic) + fileWords(topicFiles);
  const criteriaWordCount = countWords(criteria) + fileWords(criteriaFiles);
  const overLimit = topicWordCount > WORD_LIMIT || criteriaWordCount > WORD_LIMIT;
  const filesBusy = [...topicFiles, ...criteriaFiles].some((file) => file.isProcessing);
  const canGenerate = topic.trim().length > 2 && Boolean(gradeLevel) && !overLimit && !busy && !filesBusy;

  const attach = async (field: 'topic' | 'criteria', list: FileList | null) => {
    if (!list?.length) return;
    const setFiles = field === 'topic' ? setTopicFiles : setCriteriaFiles;
    for (const [index, file] of Array.from(list).entries()) {
      const id = `file_${Date.now()}_${index}`;
      setFiles((prev) => [...prev, { id, name: file.name, extractedText: '', isProcessing: true }]);
      try {
        const extracted = await extractDocumentText(file);
        setFiles((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, extractedText: extracted.text, imageDataUrl: extracted.imageDataUrl, isProcessing: false } : item,
          ),
        );
      } catch (err) {
        setFiles((prev) => prev.filter((item) => item.id !== id));
        setError(err instanceof Error ? err.message : `Could not read ${file.name}`);
      }
    }
  };

  const payload = (): PresentationPayload => {
    const files = [...topicFiles, ...criteriaFiles];
    return {
      gradeLevel,
      slideCount,
      topic: topic.trim(),
      additionalCriteria: criteria.trim() || undefined,
      attachments: files.map((file) => file.name),
      attachedDocumentContext: documentContext(files).slice(0, 180_000) || undefined,
      imageFiles: documentImages(files).slice(0, 4),
    };
  };

  const send = async (body: PresentationPayload, instruction: string, isRevision: boolean) => {
    setBusy(true);
    setRevising(isRevision);
    setError('');
    setFailed(null);
    setPhase('studio');
    if (!isRevision) {
      seenDeck.current = false;
      setDeck(null);
      setShown(0);
      setThread([]);
    }
    try {
      const next = await api.generatePresentation(body);
      setDeck(next);
      if (isRevision) setThread((prev) => [...prev, instruction]);
      setFollowUp('');
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : 'Could not generate the presentation.';
      setError(message);
      setFailed({ body, instruction, isRevision, message });
      if (!isRevision) {
        setDeck(null);
        setPhase('form');
      }
    } finally {
      setBusy(false);
      setRevising(false);
    }
  };

  const run = async (extra?: string) => {
    const instruction = extra?.trim() ?? '';
    const isRevision = Boolean(instruction && deck);
    if (!isRevision && !canGenerate) return;
    if (topic.trim().length < 3) return;
    const body = payload();
    if (isRevision && deck) {
      body.revision = instruction;
      body.currentSlides = deck.slides;
    }
    await send(body, instruction, isRevision);
  };

  const retryFailed = (revision: boolean) =>
    failed && failed.isRevision === revision && failed.message === error
      ? () => void send(failed.body, failed.instruction, failed.isRevision)
      : null;

  useEffect(() => {
    if (!deck) return;
    if (seenDeck.current) {
      setShown(deck.slides.length);
      return;
    }
    seenDeck.current = true;
    setShown(1);
    let current = 1;
    const timer = window.setInterval(() => {
      current += 1;
      if (current >= deck.slides.length) {
        setShown(deck.slides.length);
        window.clearInterval(timer);
        return;
      }
      setShown(current);
    }, 650);
    return () => window.clearInterval(timer);
  }, [deck]);

  const expected = presentationSlideTarget(slideCount);
  const total = deck?.slides.length ?? expected;
  const visibleSlides = deck?.slides.slice(0, shown) ?? [];
  const writing = !deck || shown < (deck?.slides.length ?? 0);
  const colors = THEME_STYLE[theme];
  const deckTitle = deck?.title || topic.split(/[.\n]/)[0]?.trim() || 'Presentation';

  const exportDeck = async (kind: 'pptx' | 'slides' | 'pdf') => {
    if (!deck || writing || exporting) return;
    setExporting(true);
    setExportNotice('');
    setError('');
    try {
      if (kind === 'pdf') {
        await exportPresentationPdf(deck.title, presentationSlideFrames(studioRef.current));
      } else if (kind === 'slides') {
        await exportPresentationGoogleSlides(deck, colors);
        setExportNotice('PowerPoint file downloaded. In Google Slides, choose File → Import slides and upload that file.');
      } else {
        await exportPresentationPptx(deck, colors);
      }
      setExportOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the presentation.');
    } finally {
      setExporting(false);
    }
  };

  if (phase === 'studio') {
    return (
      <div className="mv-presentation mv-pres-studio grid min-h-[780px] w-full max-w-full grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="mv-pres-rail flex flex-col border-b p-4 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Presentation Generator</h2>
            <button type="button" className="mv-pres-muted" onClick={() => void api.toggleTeacherToolFavorite('presentation-generator').then((res) => setFavorited(res.favorited)).catch(() => setFavorited((value) => !value))} aria-label="Favorite">
              <Star className={`h-4 w-4 ${favorited ? 'fill-amber-300 text-amber-300' : ''}`} />
            </button>
          </div>
          <button type="button" className="mv-pres-muted mt-4 inline-flex items-center gap-2 text-sm" onClick={() => setPromptOpen((open) => !open)}>
            Show prompt <ChevronDown className="h-4 w-4" />
          </button>
          {promptOpen ? (
            <div className="mv-pres-field mt-3 rounded-xl p-3 text-xs leading-5">
              <p>Grade: {gradeLevel}</p>
              <p className="mt-1">Slides: {PRESENTATION_SLIDE_OPTIONS.find((item) => item.id === slideCount)?.label}</p>
              <p className="mt-2 whitespace-pre-wrap">{topic}</p>
              {criteria ? <p className="mv-pres-muted mt-2 whitespace-pre-wrap">{criteria}</p> : null}
            </div>
          ) : null}
          <div className="mv-pres-field mv-pres-status mt-4 rounded-xl p-3">
            <p className="font-semibold">{deckTitle}</p>
            <p className="mv-pres-muted mt-2 text-xs">{revising ? 'Updating the deck…' : writing ? `Writing your slides… ${shown} of ${total}` : `${total} slides ready`}</p>
            {writing ? (
              <div className="mv-pres-progress mt-3" aria-hidden>
                <span style={{ width: `${Math.max(8, Math.round((shown / Math.max(total, 1)) * 100))}%` }} />
              </div>
            ) : null}
          </div>
          {thread.length ? (
            <ul className="mt-3 space-y-2 text-xs">
              {thread.map((note, index) => (
                <li key={`${index}-${note}`} className="mv-pres-field rounded-xl px-3 py-2">{note}</li>
              ))}
            </ul>
          ) : null}
          <div className="pt-4">
            <label className="sr-only" htmlFor="presentation-follow-up">Continue the conversation</label>
            <textarea
              id="presentation-follow-up"
              value={followUp}
              onChange={(event) => setFollowUp(event.target.value)}
              placeholder="Add a slide, change one, or ask for a quiz…"
              className="mv-pres-field h-20 w-full resize-none rounded-xl px-3 py-2 text-sm outline-none"
            />
            <button
              type="button"
              disabled={busy || followUp.trim().length < 2}
              className="mv-pres-generate mt-2 w-full rounded-xl py-2 text-sm font-semibold disabled:opacity-50"
              onClick={() => void run(followUp)}
            >
              {revising ? 'Updating…' : 'Update slides'}
            </button>
            <ToolErrorRetry message={error} busy={busy} onRetry={retryFailed(true)} />
            <button type="button" className="mv-pres-muted mt-2 w-full text-xs" onClick={() => setPhase('form')}>
              Edit the form
            </button>
          </div>
        </aside>
        <section
          ref={studioRef}
          className="mv-pres-stage min-w-0 overflow-x-hidden"
          style={{ background: colors.stage, ['--pres-wash' as string]: colors.wash }}
        >
          <header className="mv-pres-chrome flex items-center justify-between gap-3 border-b border-black/5 px-5 py-3" style={{ color: stageInk(colors.stage, colors.title) }}>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold">{deckTitle}</h1>
              <p className="mt-0.5 text-xs">{revising ? 'Applying your change…' : writing ? `Generating slides… ${shown}/${total}` : `Slide ${Math.min(shown, total)}/${total}`}</p>
            </div>
            <div className="relative shrink-0">
              <button
                type="button"
                className="mv-pres-export rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                disabled={!deck || writing || exporting}
                onClick={() => setExportOpen((open) => !open)}
              >
                {exporting ? 'Exporting…' : 'Export'}
              </button>
              {exportOpen ? (
                <div className="mv-pres-field mv-pres-export-menu absolute right-0 z-10 mt-2 w-56 rounded-xl p-1 text-sm shadow-xl">
                  <button type="button" className="block w-full rounded-lg px-3 py-2 text-left" onClick={() => void exportDeck('pptx')}>Microsoft PowerPoint</button>
                  <button type="button" className="block w-full rounded-lg px-3 py-2 text-left" onClick={() => void exportDeck('slides')}>Google Slides</button>
                  <button type="button" className="block w-full rounded-lg px-3 py-2 text-left" onClick={() => void exportDeck('pdf')}>Export as PDF</button>
                </div>
              ) : null}
            </div>
          </header>
          {exportNotice ? <p className="mv-pres-chrome px-5 py-2 text-xs" style={{ color: stageInk(colors.stage, colors.title) }}>{exportNotice}</p> : null}
          {error && !busy ? <p className="px-5 py-2 text-xs text-rose-200">{error}</p> : null}
          <div className="mx-auto flex w-full max-w-[1080px] flex-wrap items-center gap-2 px-4 py-3 sm:px-8">
            {PRESENTATION_THEMES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTheme(item.id)}
                data-active={theme === item.id ? 'true' : 'false'}
                className="mv-pres-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
              >
                <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/15" style={{ background: THEME_STYLE[item.id].dot }} />
                {item.id === 'made' ? <Sparkles className="h-3 w-3" /> : null}
                {item.label}
              </button>
            ))}
          </div>
          <div className={`mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-8 ${deck ? 'space-y-8' : 'flex min-h-[62vh] flex-col justify-center'}`}>
            {visibleSlides.map((slide, index) => (
              <article key={`${index}-${slide.title}`}>
                <p className="mv-pres-chrome mx-auto mb-2 w-full max-w-[1280px] text-xs" style={{ color: stageInk(colors.stage, colors.title) }}>Slide {index + 1}/{total}</p>
                <div className="mv-slide-frame overflow-hidden rounded-md shadow-xl">
                  <VisualSlide slide={slide} index={index} colors={colors} />
                </div>
                {slide.speakerNotes ? <p className="mv-pres-chrome mx-auto mt-3 w-full max-w-[1280px] text-xs" style={{ color: stageInk(colors.stage, colors.title) }}>Teacher notes: {slide.speakerNotes}</p> : null}
              </article>
            ))}
            {!deck ? (
              <div className="mv-slide-frame mv-pres-loading overflow-hidden rounded-md" role="status">
                <div className="mv-slide-canvas grid grid-cols-1 bg-white">
                  <div className="flex flex-col justify-center gap-3 px-[10%]">
                    <span className="h-6 w-2/5 rounded-lg bg-black/10" />
                    <span className="h-4 w-3/5 rounded-lg bg-black/10" />
                    <span className="h-4 w-1/2 rounded-lg bg-black/10" />
                    <span className="mt-2 h-7 w-1/3 rounded-full bg-black/5" />
                  </div>
                  <p className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-2 text-sm font-medium" style={{ color: '#57534e' }}>
                    <Loader2 className="h-4 w-4 animate-spin" /> Writing your slides…
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mv-presentation mv-pres-form min-h-[780px] w-full px-4 py-8 md:px-8">
      {embedded ? null : (
        <nav className="mb-6 flex w-full items-center gap-2 text-sm" aria-label="Breadcrumb">
          <Link to="/teacher/tools" className="mv-pres-link no-underline">Teacher Tools</Link>
          <span className="mv-pres-muted">›</span>
          <span>Presentation Generator</span>
        </nav>
      )}
      <form
        className="mv-pres-card w-full rounded-2xl p-6 shadow-2xl md:p-8"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              Presentation Generator
              <button type="button" aria-label="Favorite this tool" onClick={() => void api.toggleTeacherToolFavorite('presentation-generator').then((res) => setFavorited(res.favorited)).catch(() => setFavorited((value) => !value))}>
                <Star className={`h-5 w-5 ${favorited ? 'fill-amber-300 text-amber-300' : 'mv-pres-muted'}`} />
              </button>
            </h1>
            <p className="mv-pres-muted mt-2 text-sm">All-new presentation generator experience with images, themes, editing, and exports.</p>
          </div>
          <button
            type="button"
            className="mv-pres-accent text-sm font-semibold"
            onClick={() => {
              setGradeLevel('9th grade');
              setSlideCount('standard');
              setTopic('Mitosis. How can one cell make an exact copy? Explain the stages and why the daughter cells match.');
              setCriteria('Make sure that the slides include at least three questions throughout');
            }}
          >
            Show exemplar
          </button>
        </div>

        <label className="mt-6 block text-sm font-semibold" htmlFor="presentation-grade">Grade level: *</label>
        <select id="presentation-grade" className={FIELD} value={gradeLevel} onChange={(event) => setGradeLevel(event.target.value)} required>
          {LESSON_PLAN_GRADE_LEVELS.map((grade) => (
            <option key={grade} value={grade}>{grade}</option>
          ))}
        </select>

        <label className="mt-5 block text-sm font-semibold" htmlFor="presentation-count">Number of Slides: *</label>
        <select id="presentation-count" className={FIELD} value={slideCount} onChange={(event) => setSlideCount(event.target.value as PresentationSlideCount)} required>
          {PRESENTATION_SLIDE_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>

        <label className="mt-5 block text-sm font-semibold" htmlFor="presentation-topic">Topic, Standard, or Objective: *</label>
        <div className="relative">
          <textarea
            id="presentation-topic"
            className={`${FIELD} min-h-36 pr-10`}
            value={topic}
            required
            onChange={(event) => setTopic(event.target.value)}
            placeholder="Add the topic, standard, or longer description of what you’re teaching. You can also use the paperclip icon to the left to attach content to base your presentation on."
          />
          <button type="button" className="mv-pres-muted absolute bottom-3 left-3" aria-label="Dictate the topic" onClick={topicMic.toggle}>
            <Mic className={`h-4 w-4 ${topicMic.listening ? 'text-violet-300' : ''}`} />
          </button>
          <Paperclip className="mv-pres-muted pointer-events-none absolute bottom-3 right-3 h-4 w-4" />
        </div>
        <FileRow files={topicFiles} words={fileWords(topicFiles)} onPick={(list) => void attach('topic', list)} onRemove={(id) => setTopicFiles((prev) => prev.filter((file) => file.id !== id))} />

        <div className="mt-6 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Additional Criteria:</h2>
          <button
            type="button"
            className="mv-pres-accent inline-flex items-center gap-1 text-sm font-semibold"
            onClick={() => {
              if (topic.trim().length < 3) {
                setError('Add a topic first, then the prompt assistant can expand it.');
                return;
              }
              setCriteria((prev) =>
                prev.trim()
                  ? prev
                  : `Build an advanced ${gradeLevel} deck. Move from a phenomenon, to the model, to a worked example, to a misconception, then a new case. Include at least three student questions.`,
              );
              setTopic((prev) => (prev.length > 180 ? prev : `${prev.trim()}\n\nTeach this so students can explain the mechanism and use it on an example they have not seen.`));
            }}
          >
            <Sparkles className="h-3.5 w-3.5" /> Prompt assistant
          </button>
        </div>
        <div className="relative">
          <textarea
            id="presentation-criteria"
            className={`${FIELD} min-h-24`}
            value={criteria}
            onChange={(event) => setCriteria(event.target.value)}
            placeholder="Make sure that the slides include at least three questions throughout"
          />
          <button type="button" className="mv-pres-muted absolute bottom-3 left-3" aria-label="Dictate additional criteria" onClick={criteriaMic.toggle}>
            <Mic className={`h-4 w-4 ${criteriaMic.listening ? 'text-violet-300' : ''}`} />
          </button>
        </div>
        <FileRow files={criteriaFiles} words={fileWords(criteriaFiles)} onPick={(list) => void attach('criteria', list)} onRemove={(id) => setCriteriaFiles((prev) => prev.filter((file) => file.id !== id))} />

        {overLimit ? <p className="mt-4 text-sm text-rose-300">File and description text must stay within {WORD_LIMIT.toLocaleString()} words.</p> : null}
        <ToolErrorRetry message={error} busy={busy} onRetry={retryFailed(false)} />

        <button
          type="submit"
          disabled={!canGenerate}
          className="mv-pres-generate mt-6 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-base font-semibold disabled:opacity-50"
        >
          {busy || filesBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {filesBusy ? 'Reading files…' : 'Generate'}
        </button>
      </form>
    </div>
  );
}
