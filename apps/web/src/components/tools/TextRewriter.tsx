import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowUp,
  Bookmark,
  ChevronDown,
  Copy,
  Languages,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  Volume2,
} from 'lucide-react';
import type { TextRewriterRequest } from '@brightpath/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { ToolErrorRetry } from '@/components/tools/ToolErrorRetry';
import { toolBreadcrumbCategory } from '@/components/tools/ToolBreadcrumb';
import { VoiceListeningIndicator } from '@/components/VoiceListeningIndicator';
import {
  documentContext,
  extractDocumentText,
  type AttachedDocument,
} from '@/lib/extractDocumentText';
import {
  TOOL_ACCENT_BUTTON,
  TOOL_BREADCRUMB,
  TOOL_BREADCRUMB_LINK,
  TOOL_CARD,
  TOOL_FIELD,
  TOOL_GENERATE,
  TOOL_LABEL,
  TOOL_MIC,
  TOOL_MUTED,
  TOOL_PAGE,
  TOOL_PANEL,
  TOOL_SECONDARY,
  TOOL_SUBTITLE,
  TOOL_TEXTAREA,
  TOOL_TITLE,
} from '@/components/tools/toolTheme';

const WORD_LIMIT = 75_000;
const TRANSLATE_LANGUAGES = ['Hindi', 'Kannada', 'Spanish', 'French', 'Arabic', 'English'];
const DEFAULT_SUGGESTIONS = [
  'Make the paragraph warmer and more encouraging for the family.',
  'Rewrite it as a constructive teacher comment with a specific next step.',
];

const EXEMPLAR_ORIGINAL =
  'Your child is bright but sometimes has trouble focusing during classroom instruction and does not always show what they know.';
const EXEMPLAR_REWRITE =
  'Write this as a warm family note. Keep the focus challenge, and add that support and encouragement help the child stay engaged.';

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type RewriteResult = {
  id: string;
  title: string;
  createdAt: string;
  originalText: string;
  rewriteSoThat: string;
  attachments: string[];
  attachedDocumentContext?: string;
  rewrittenText: string;
  suggestions: string[];
  exemplar: boolean;
  feedback?: 'up' | 'down' | null;
  saved?: boolean;
};

function wordCount(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function fileWords(files: AttachedDocument[]): number {
  return wordCount(files.map((file) => file.extractedText).join(' '));
}

function relativeTime(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes === 1) return '1 minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours} hours ago`;
  return new Date(iso).toLocaleDateString();
}

function useDictation(onAppend: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);

  const toggle = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.continuous = false;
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

function iconClass(active = false) {
  return active ? 'mv-pres-accent h-4 w-4' : 'h-4 w-4';
}

function RewriteBreadcrumb({ detail, onTool }: { detail?: string; onTool?: () => void }) {
  const { role } = useAuth();
  const { pathname } = useLocation();
  const category = toolBreadcrumbCategory(role, pathname);
  return (
    <nav className={`${TOOL_BREADCRUMB} flex-wrap`} aria-label="Breadcrumb">
      <Link to={category.href} className={TOOL_BREADCRUMB_LINK}>
        {category.label}
      </Link>
      <span className={TOOL_MUTED}>›</span>
      {detail ? (
        <button type="button" onClick={onTool} className="mv-pres-accent text-sm">
          Text Rewriter
        </button>
      ) : (
        <span>Text Rewriter</span>
      )}
      {detail ? (
        <>
          <span className={TOOL_MUTED}>›</span>
          <span>{detail}</span>
        </>
      ) : null}
    </nav>
  );
}

export function TextRewriter({ embedded = false }: { embedded?: boolean }) {
  const [originalText, setOriginalText] = useState('');
  const [rewriteSoThat, setRewriteSoThat] = useState('');
  const [files, setFiles] = useState<AttachedDocument[]>([]);
  const [exemplarOn, setExemplarOn] = useState(false);
  const [favorited, setFavorited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [translateOpen, setTranslateOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [followUp, setFollowUp] = useState('');
  const [notice, setNotice] = useState('');
  const [active, setActive] = useState<RewriteResult | null>(null);
  const [failed, setFailed] = useState<{ message: string; instruction?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const followFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api
      .teacherTools()
      .then((res) => setFavorited(res.favoriteIds.includes('text-rewriter')))
      .catch(() => undefined);
  }, []);

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const originalDictation = useDictation((text) => setOriginalText((current) => (current ? `${current} ${text}` : text)));
  const rewriteDictation = useDictation((text) => setRewriteSoThat((current) => (current ? `${current} ${text}` : text)));
  const followDictation = useDictation((text) => setFollowUp((current) => (current ? `${current} ${text}` : text)));

  const originalWords = wordCount(originalText) + fileWords(files);
  const rewriteWords = wordCount(rewriteSoThat);
  const filesBusy = files.some((file) => file.isProcessing);
  const overLimit = originalWords > WORD_LIMIT || rewriteWords > WORD_LIMIT;
  const hasSource = Boolean(originalText.trim() || files.some((file) => file.extractedText.trim()));
  const canGenerate = hasSource && Boolean(rewriteSoThat.trim()) && !overLimit && !busy && !filesBusy;

  const toggleFavorite = () => {
    setFavorited((value) => !value);
    void api.toggleTeacherToolFavorite('text-rewriter').then((res) => setFavorited(res.favorited)).catch(() => undefined);
  };

  const resetForm = () => {
    setOriginalText('');
    setRewriteSoThat('');
    setFiles([]);
    setExemplarOn(false);
    setFailed(null);
  };

  const showExemplar = () => {
    setOriginalText(EXEMPLAR_ORIGINAL);
    setRewriteSoThat(EXEMPLAR_REWRITE);
    setExemplarOn(true);
  };

  const startNew = () => {
    setActive(null);
    setFailed(null);
    setShowPrompt(false);
    resetForm();
    setFollowUp('');
    setNotice('');
    setTranslateOpen(false);
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  const attach = async (list: FileList | null) => {
    if (!list?.length) return;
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
        setFailed({ message: err instanceof Error ? err.message : `Could not read ${file.name}` });
      }
    }
  };

  const rewrite = async (followInstruction?: string) => {
    const revising = Boolean(active && (followInstruction?.trim() || active.rewrittenText));
    if (!revising && !canGenerate) return;
    const source = active;
    const latestContext = documentContext(files).slice(0, 180_000) || undefined;
    const body: TextRewriterRequest = {
      originalText: (source?.originalText || originalText).trim(),
      rewriteSoThat: (source?.rewriteSoThat || rewriteSoThat).trim(),
      attachments: files.length ? files.map((file) => file.name) : source?.attachments ?? [],
      attachedDocumentContext: latestContext || source?.attachedDocumentContext,
      followUp: followInstruction?.trim() || undefined,
      currentText: followInstruction?.trim() ? source?.rewrittenText : undefined,
    };
    setBusy(true);
    setFailed(null);
    try {
      const result = await api.generateTextRewrite(body);
      const suggestions = result.suggestions?.length ? result.suggestions.slice(0, 2) : DEFAULT_SUGGESTIONS;
      setActive({
        id: source?.id ?? crypto.randomUUID(),
        title: result.title || 'Rewritten text',
        createdAt: new Date().toISOString(),
        originalText: body.originalText,
        rewriteSoThat: body.rewriteSoThat,
        attachments: body.attachments ?? [],
        attachedDocumentContext: body.attachedDocumentContext,
        rewrittenText: result.rewrittenText,
        suggestions,
        exemplar: revising ? Boolean(source?.exemplar) : exemplarOn,
        feedback: null,
        saved: revising ? source?.saved : false,
      });
      setShowPrompt(false);
      setFollowUp('');
      setTranslateOpen(false);
    } catch (err) {
      setFailed({
        message: err instanceof Error ? err.message : 'Could not rewrite this text. Please try again.',
        instruction: revising ? followInstruction : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const copyRewrite = () => {
    if (!active) return;
    void navigator.clipboard.writeText(active.rewrittenText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  const readAloud = () => {
    if (!active) return;
    if (!('speechSynthesis' in window)) return;
    if (speaking || window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(active.rewrittenText);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  };

  const star = (
    <button type="button" onClick={toggleFavorite} className={TOOL_MUTED} aria-label="Favorite" aria-pressed={favorited}>
      <Star className={`h-5 w-5 ${favorited ? 'fill-amber-300 text-amber-300' : ''}`} />
    </button>
  );

  if (active) {
    return (
      <div className={TOOL_PAGE}>
        <RewriteBreadcrumb detail={active.title} onTool={startNew} />
        <div className={TOOL_CARD}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <h1 className={TOOL_TITLE}>
              Text Rewriter
              {star}
            </h1>
            <button
              type="button"
              onClick={() => setShowPrompt((open) => !open)}
              className={TOOL_ACCENT_BUTTON}
              aria-expanded={showPrompt}
            >
              {showPrompt ? 'Hide prompt' : 'Show prompt'}
              <ChevronDown className={`h-4 w-4 transition-transform ${showPrompt ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {showPrompt ? (
            <div className={`${TOOL_PANEL} mt-6 space-y-3 text-sm`}>
              <p className="whitespace-pre-wrap"><span className={TOOL_MUTED}>Original Text: </span>{active.originalText || 'Attached file'}</p>
              <p className="whitespace-pre-wrap"><span className={TOOL_MUTED}>Rewrite so that: </span>{active.rewriteSoThat}</p>
              {active.attachments.length ? (
                <p><span className={TOOL_MUTED}>Files: </span>{active.attachments.join(', ')}</p>
              ) : null}
            </div>
          ) : null}

          <section className="mt-6">
            {active.exemplar ? (
              <span className="mv-pres-accent mb-4 inline-flex items-center gap-1.5 rounded-md bg-violet-500/15 px-2 py-1 text-xs font-semibold">
                <Sparkles className="h-3.5 w-3.5" />
                Exemplar
              </span>
            ) : null}
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{active.rewrittenText}</p>
            <div className="mt-5 flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={copyRewrite} className={TOOL_SECONDARY} aria-label={copied ? 'Copied' : 'Copy rewritten text'}>
                  <Copy className={iconClass(copied)} />
                </button>
                <button type="button" onClick={() => void rewrite()} className={TOOL_SECONDARY} aria-label="Rewrite again" disabled={busy}>
                  <RotateCcw className="h-4 w-4" />
                </button>
                <div className="relative">
                  <button type="button" onClick={() => setTranslateOpen((open) => !open)} className={TOOL_SECONDARY} aria-label="Translate rewritten text" aria-expanded={translateOpen}>
                    <Languages className={iconClass(translateOpen)} />
                  </button>
                  {translateOpen ? (
                    <div className="mv-pres-card absolute bottom-10 left-0 z-20 min-w-36 rounded-xl border p-1 shadow-xl">
                      {TRANSLATE_LANGUAGES.map((language) => (
                        <button
                          key={language}
                          type="button"
                          className={`${TOOL_MUTED} block w-full rounded-lg px-3 py-1.5 text-left text-sm`}
                          onClick={() => {
                            setTranslateOpen(false);
                            void rewrite(`Translate this rewritten text into ${language}. Keep the same meaning and tone.`);
                          }}
                        >
                          {language}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <button type="button" onClick={readAloud} className={TOOL_SECONDARY} aria-label={speaking ? 'Stop reading' : 'Read rewritten text aloud'}>
                  <Volume2 className={iconClass(speaking)} />
                </button>
                <button
                  type="button"
                  onClick={() => setActive({ ...active, saved: !active.saved })}
                  className={TOOL_SECONDARY}
                  aria-label="Save rewritten text"
                  aria-pressed={Boolean(active.saved)}
                >
                  <Bookmark className={iconClass(Boolean(active.saved))} fill={active.saved ? 'currentColor' : 'none'} />
                </button>
                <span className={`${TOOL_MUTED} ml-1 text-xs`}>{relativeTime(active.createdAt)}</span>
                {copied ? <span className={`${TOOL_MUTED} ml-1 text-xs font-semibold`}>Copied</span> : null}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActive({ ...active, feedback: active.feedback === 'up' ? null : 'up' })}
                  className={TOOL_SECONDARY}
                  aria-label="Helpful"
                  aria-pressed={active.feedback === 'up'}
                >
                  <ThumbsUp className={iconClass(active.feedback === 'up')} />
                </button>
                <button
                  type="button"
                  onClick={() => setActive({ ...active, feedback: active.feedback === 'down' ? null : 'down' })}
                  className={TOOL_SECONDARY}
                  aria-label="Needs improvement"
                  aria-pressed={active.feedback === 'down'}
                >
                  <ThumbsDown className={iconClass(active.feedback === 'down')} />
                </button>
              </div>
            </div>
          </section>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(active.suggestions.length ? active.suggestions : DEFAULT_SUGGESTIONS).slice(0, 2).map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                disabled={busy}
                onClick={() => void rewrite(suggestion)}
                className="mv-pres-field rounded-xl px-4 py-3 text-left text-sm disabled:cursor-wait disabled:opacity-60"
              >
                {suggestion}
              </button>
            ))}
          </div>

          {failed ? (
            <ToolErrorRetry
              className="mt-6"
              message={failed.message}
              busy={busy}
              onRetry={() => void rewrite(failed.instruction)}
            />
          ) : null}

          <form
            className="mt-6 w-full"
            onSubmit={(event) => {
              event.preventDefault();
              if (!followUp.trim() || busy) return;
              void rewrite(followUp);
            }}
          >
            <div className="relative">
              <textarea
                value={followUp}
                onChange={(event) => setFollowUp(event.target.value)}
                placeholder="Continue the conversation..."
                className={`${TOOL_FIELD} min-h-24 pb-12 pl-12 pr-20`}
              />
              <button
                type="button"
                className="mv-pres-muted absolute bottom-3 left-3"
                aria-label="Attach a file"
                onClick={() => followFileRef.current?.click()}
              >
                <Plus className="h-4 w-4" />
              </button>
              <input
                ref={followFileRef}
                type="file"
                className="hidden"
                accept=".pdf,.docx,.txt,.md,image/*"
                multiple
                onChange={(event) => {
                  void attach(event.target.files);
                  event.currentTarget.value = '';
                }}
              />
              <button
                type="button"
                className="mv-pres-muted absolute bottom-3 right-12"
                aria-label="Dictate a follow-up"
                aria-pressed={followDictation.listening}
                onClick={followDictation.toggle}
              >
                <Mic className={`h-4 w-4 ${followDictation.listening ? 'text-violet-300' : ''}`} />
              </button>
              <button
                type="submit"
                disabled={!followUp.trim() || busy}
                className="mv-pres-generate absolute bottom-3 right-3 inline-flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-50"
                aria-label="Send follow-up"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </button>
            </div>
            {followDictation.listening ? <VoiceListeningIndicator className="mt-3" isListening onStopListening={followDictation.toggle} /> : null}
          </form>
          <p className={`${TOOL_MUTED} mt-3 text-center text-xs`}>Review AI output for accuracy. Follow school policies.</p>
          {notice ? <p className={`${TOOL_MUTED} mt-2 text-center text-xs font-semibold`}>{notice}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div className={TOOL_PAGE}>
      {embedded ? null : <RewriteBreadcrumb />}
      <form
        className={TOOL_CARD}
        onSubmit={(event) => {
          event.preventDefault();
          void rewrite();
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className={TOOL_TITLE}>
              Text Rewriter
              {star}
            </h1>
            <p className={TOOL_SUBTITLE}>Take any text and rewrite it with custom criteria.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={TOOL_MUTED} aria-label="Clear the form" onClick={resetForm}>
              <Undo2 className="h-4 w-4" />
            </button>
            <button type="button" className={TOOL_ACCENT_BUTTON} onClick={showExemplar}>
              {exemplarOn ? 'Exemplar loaded' : 'Show exemplar'}
            </button>
          </div>
        </div>

        <label className={`${TOOL_LABEL} mt-6`} htmlFor="text-rewriter-original">Original Text: *</label>
        <div className="relative">
          <textarea
            id="text-rewriter-original"
            value={originalText}
            onChange={(event) => {
              setOriginalText(event.target.value);
              setExemplarOn(false);
            }}
            placeholder="Paste the original text here."
            className={`${TOOL_TEXTAREA} min-h-52`}
            required={!files.length}
          />
          <button
            type="button"
            className={TOOL_MIC}
            aria-label={originalDictation.listening ? 'Stop recording' : 'Dictate the original text'}
            onClick={originalDictation.toggle}
          >
            <Mic className={`h-4 w-4 ${originalDictation.listening ? 'text-violet-300' : ''}`} />
          </button>
        </div>
        {originalDictation.listening ? <VoiceListeningIndicator className="mt-2" isListening onStopListening={originalDictation.toggle} /> : null}
        {files.length ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {files.map((file) => (
              <li key={file.id} className="mv-pres-field inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs">
                {file.isProcessing ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                {file.name}
                <button type="button" className={TOOL_MUTED} aria-label={`Remove ${file.name}`} onClick={() => setFiles((prev) => prev.filter((item) => item.id !== file.id))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-3 flex items-center justify-between gap-3 text-xs">
          <button
            type="button"
            className="mv-pres-field inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold"
            onClick={() => fileRef.current?.click()}
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
          <span className={originalWords > WORD_LIMIT ? 'text-rose-300' : TOOL_MUTED}>
            Total file word count: {originalWords.toLocaleString()}/{WORD_LIMIT.toLocaleString()}
          </span>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,image/*"
            className="hidden"
            multiple
            onChange={(event) => {
              void attach(event.target.files);
              event.currentTarget.value = '';
            }}
          />
        </div>

        <label className={TOOL_LABEL} htmlFor="text-rewriter-criteria">Rewrite so that: *</label>
        <div className="relative">
          <input
            id="text-rewriter-criteria"
            value={rewriteSoThat}
            onChange={(event) => {
              setRewriteSoThat(event.target.value);
              setExemplarOn(false);
            }}
            placeholder="it's in different words, it's half as long, it includes the following details"
            className={`${TOOL_FIELD} pr-10`}
            required
          />
          <button
            type="button"
            className={`${TOOL_MUTED} absolute bottom-0 right-3 top-2 flex items-center`}
            aria-label={rewriteDictation.listening ? 'Stop recording' : 'Dictate rewrite instructions'}
            onClick={rewriteDictation.toggle}
          >
            <Mic className={`h-4 w-4 ${rewriteDictation.listening ? 'text-violet-300' : ''}`} />
          </button>
        </div>
        {rewriteDictation.listening ? <VoiceListeningIndicator className="mt-2" isListening onStopListening={rewriteDictation.toggle} /> : null}

        {overLimit ? <p className="mt-4 text-sm text-rose-300">Original text and rewrite instructions must stay within {WORD_LIMIT.toLocaleString()} words.</p> : null}
        {failed ? <ToolErrorRetry className="mt-4" message={failed.message} busy={busy} onRetry={() => void rewrite()} /> : null}

        <button type="submit" disabled={!canGenerate} className={TOOL_GENERATE}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {busy ? 'Generating...' : 'Generate'}
        </button>
      </form>
    </div>
  );
}
