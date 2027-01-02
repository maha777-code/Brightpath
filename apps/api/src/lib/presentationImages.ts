import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PresentationPayload, PresentationResponse, PresentationSlide } from '@brightpath/shared';
import { PUBLIC_DIR, apiPublicOrigin } from './videoPipeline/mediaPaths.js';

/** Cover plus picture layouts. Cards, quotes, steps, and the closer stay designed text. */
const MAX_PICTURES = 5;
const IMAGE_MODELS = ['gemini-2.5-flash-image', 'gemini-3.1-flash-image', 'gemini-3-pro-image-preview'];
const DRAW_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const GENERIC_PROMPT =
  /classroom illustration|classroom-safe|title illustration|goal markers|vocabulary cards|students noticing|two students|closing slide|teacher reviewing|step cards|claim, a piece of evidence|unordered step/i;
const ALLOWED_TAGS = new Map([
  ['svg', 'svg'],
  ['g', 'g'],
  ['path', 'path'],
  ['circle', 'circle'],
  ['ellipse', 'ellipse'],
  ['rect', 'rect'],
  ['line', 'line'],
  ['polyline', 'polyline'],
  ['polygon', 'polygon'],
  ['defs', 'defs'],
  ['lineargradient', 'linearGradient'],
  ['radialgradient', 'radialGradient'],
  ['stop', 'stop'],
  ['filter', 'filter'],
  ['fegaussianblur', 'feGaussianBlur'],
  ['feoffset', 'feOffset'],
  ['femerge', 'feMerge'],
  ['femergenode', 'feMergeNode'],
  ['feflood', 'feFlood'],
  ['fecomposite', 'feComposite'],
]);

const failedModels = new Set<string>();

function geminiKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || null;
}

/** A prompt is worth drawing only when it names a concrete scene. */
export function teachingImagePrompt(slide: PresentationSlide): string | null {
  const prompt = slide.imagePrompt.trim();
  if (prompt.length < 24 || GENERIC_PROMPT.test(prompt)) return null;
  return prompt.slice(0, 400);
}

function reuseImages(slides: PresentationSlide[], previous: PresentationSlide[]): PresentationSlide[] {
  return slides.map((slide) => {
    const prior = previous.find(
      (item) => item.imageUrl && item.title === slide.title && item.imagePrompt === slide.imagePrompt,
    );
    return prior?.imageUrl ? { ...slide, imageUrl: prior.imageUrl } : slide;
  });
}

function publicUrl(name: string): string {
  const origin = apiPublicOrigin().replace('://localhost:', '://127.0.0.1:');
  return `${origin}/public/presentations/${name}`;
}

async function savePresentationFile(name: string, data: Buffer | string): Promise<string> {
  const dir = path.join(PUBLIC_DIR, 'presentations');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), data);
  return publicUrl(name);
}

function sanitizeSvg(raw: string): string | null {
  const unfenced = raw.replace(/```(?:xml|svg)?/gi, '').trim();
  const match = unfenced.match(/<svg\b[\s\S]*<\/svg>/i);
  if (!match) return null;
  let svg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|image|use|style|object|embed)\b[\s\S]*?(?:<\/\1>|\/>)/gi, '')
    .replace(/<filter\b[\s\S]*?<\/filter>/gi, '')
    .replace(/\sfilter\s*=\s*(['"]).*?\1/gi, '');
  svg = svg.replace(/<\/?([a-zA-Z0-9:-]+)([^>]*)>/g, (full, tag: string, attrs: string) => {
    const name = ALLOWED_TAGS.get(tag.toLowerCase().replace(/^.*:/, ''));
    if (!name) return '';
    const selfClose = /\/\s*$/.test(attrs);
    const clean = attrs
      .replace(/\/\s*$/, '')
      .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '')
      .replace(/\s(?:href|xlink:href)\s*=\s*(['"])(?!#).*?\1/gi, '');
    if (full.startsWith('</')) return `</${name}>`;
    return `<${name}${clean}${selfClose ? ' />' : '>'}`;
  });
  if (!/<svg\b/i.test(svg) || svg.length < 40 || svg.length > 80_000) return null;
  if (!/viewBox\s*=/i.test(svg)) svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 640 360"');
  svg = svg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const cleaned = attrs.replace(/\s(?:width|height)\s*=\s*(['"]).*?\1/gi, '');
    return `<svg${cleaned} width="640" height="360">`;
  });
  return svg;
}

function imagePromptFor(slide: PresentationSlide, prompt: string): string {
  if (slide.layout === 'cover') {
    return [
      'Create one photorealistic 16:9 classroom cover photograph.',
      prompt,
      'Natural light, sharp detail, no text, no letters, no labels, no watermark, no collage.',
    ].join(' ');
  }
  return [
    'Create one clean educational textbook diagram on a plain white background.',
    prompt,
    'Scientifically accurate, simple shapes, no text, no letters, no numbers, no labels, no watermark.',
  ].join(' ');
}

async function drawTeachingPhoto(slide: PresentationSlide, prompt: string, deadline: number): Promise<string | null> {
  const key = geminiKey();
  if (!key) return null;
  for (const model of IMAGE_MODELS) {
    if (failedModels.has(model)) continue;
    const remaining = deadline - Date.now();
    if (remaining < 2_000) return null;
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(Math.min(40_000, remaining)),
          body: JSON.stringify({
            contents: [{ parts: [{ text: imagePromptFor(slide, prompt) }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          }),
        },
      );
      if (res.status === 404) {
        failedModels.add(model);
        continue;
      }
      if (res.status === 429 || res.status === 503) {
        console.error('[presentation] image model busy', model, res.status);
        await new Promise((resolve) => setTimeout(resolve, 2500));
        continue;
      }
      if (!res.ok) {
        console.error('[presentation] image generation failed', model, res.status);
        continue;
      }
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }[] } }[];
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const image = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
      const raw = image?.inlineData?.data || image?.inline_data?.data;
      if (!raw) continue;
      const mime = image?.inlineData?.mimeType || image?.inline_data?.mime_type || 'image/png';
      const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
      const bytes = Buffer.from(raw, 'base64');
      if (bytes.length < 2_000) continue;
      const url = await savePresentationFile(`${randomUUID()}.${ext}`, bytes);
      console.log(`[presentation] drew a teaching photo with ${model}`);
      return url;
    } catch (err) {
      console.error('[presentation] image generation failed', model, err instanceof Error ? err.message : err);
    }
  }
  return null;
}

async function drawTeachingSvg(prompt: string, deadline: number): Promise<string | null> {
  const key = geminiKey();
  if (!key) return null;
  for (const model of DRAW_MODELS) {
    if (failedModels.has(model)) continue;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remaining = deadline - Date.now();
      if (remaining < 1_000) return null;
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(Math.min(35_000, remaining)),
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: [
                        'Draw one classroom illustration as a single SVG.',
                        `Scene: ${prompt}`,
                        'Return only the SVG. viewBox="0 0 640 360".',
                        'Use a plain white or very light cream background. Do not use black, navy, night, or dark laboratory backgrounds.',
                        'Draw large high-contrast shapes a student can see from the back of the room.',
                        'No text, letters, numbers, words, or labels.',
                        'No scripts. Show the objects and the action a student needs to see, with a few clear filled shapes.',
                      ].join('\n'),
                    },
                  ],
                },
              ],
              generationConfig: { temperature: 0.4 },
            }),
          },
        );
        if (res.status === 404 || res.status === 503 || res.status === 429) {
          failedModels.add(model);
          break;
        }
        if (!res.ok) break;
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
        const svg = sanitizeSvg(text);
        if (!svg) break;
        const url = await savePresentationFile(`${randomUUID()}.svg`, svg);
        console.log(`[presentation] drew a teaching image with ${model}`);
        return url;
      } catch (err) {
        if (attempt === 1) failedModels.add(model);
        console.error('[presentation] image generation failed', model, err instanceof Error ? err.message : err);
      }
    }
  }
  return null;
}

function svgLooksTooDark(svg: string): boolean {
  const fills = [...svg.matchAll(/stop-color="(#[0-9a-fA-F]{6})"|fill="(#[0-9a-fA-F]{6})"/g)]
    .map((match) => match[1] || match[2])
    .slice(0, 4);
  if (!fills.length) return false;
  const luminance = fills.map((hex) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
  });
  return luminance.reduce((sum, value) => sum + value, 0) / luminance.length < 70;
}

async function drawTeachingSvgChecked(prompt: string, deadline: number): Promise<string | null> {
  const first = await drawTeachingSvg(prompt, deadline);
  if (!first) return null;
  try {
    const file = first.split('/public/presentations/')[1];
    if (!file) return first;
    const svg = await readFile(path.join(PUBLIC_DIR, 'presentations', file), 'utf8');
    if (!svgLooksTooDark(svg)) return first;
    console.log('[presentation] redrew a dark teaching image');
    return (await drawTeachingSvg(`${prompt} Use a bright white background and vivid colors.`, deadline)) ?? first;
  } catch {
    return first;
  }
}

async function drawSlideImage(slide: PresentationSlide, prompt: string, deadline: number): Promise<string | null> {
  const photo = await drawTeachingPhoto(slide, prompt, deadline);
  if (photo) return photo;
  return drawTeachingSvgChecked(prompt, deadline);
}

function wantsPicture(slide: PresentationSlide, index: number): boolean {
  if (index === 0 || slide.layout === 'cover') return true;
  return slide.layout === 'split' || slide.layout === 'focus';
}

/**
 * Draws a picture on the cover and on slides whose prompt names a concept a student should see.
 * Stops drawing at `deadline` (epoch ms); later slides keep no picture.
 */
export async function attachPresentationImages(
  deck: PresentationResponse,
  input: PresentationPayload,
  deadline = Number.POSITIVE_INFINITY,
): Promise<PresentationResponse> {
  const seeded = reuseImages(deck.slides, input.currentSlides ?? []);
  let budget = MAX_PICTURES - seeded.filter((slide) => slide.imageUrl).length;
  const jobs: { index: number; slide: PresentationSlide; prompt: string }[] = [];
  const slides = seeded.map((slide, index) => {
    const prompt = teachingImagePrompt(slide);
    if (slide.imageUrl || !wantsPicture(slide, index) || !prompt || budget <= 0) {
      return slide.imageUrl ? slide : { ...slide, imageUrl: undefined };
    }
    budget -= 1;
    jobs.push({ index, slide, prompt });
    return slide;
  });

  const drawn: { index: number; imageUrl: string | null }[] = [];
  for (const job of jobs) {
    drawn.push({
      index: job.index,
      imageUrl: await drawSlideImage(job.slide, job.prompt, deadline),
    });
  }
  for (const item of drawn) {
    slides[item.index] = item.imageUrl
      ? { ...slides[item.index], imageUrl: item.imageUrl }
      : { ...slides[item.index], imageUrl: undefined };
  }
  return { ...deck, slides };
}
