import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import PptxGenJS from 'pptxgenjs';
import { formatScienceText, slideLayout, type PresentationResponse } from '@brightpath/shared';

export type PresentationExportColors = {
  paper: string;
  ink: string;
  muted: string;
  accent: string;
  soft: string;
  band: string;
  onBand: string;
};

function fileStem(title: string): string {
  return title.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'presentation';
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function slideImageSrc(src: string): string {
  if (typeof window === 'undefined') return src;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return src.replace('://localhost:', '://127.0.0.1:');
  return src;
}

async function imageToPngDataUrl(src: string): Promise<string | null> {
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not load slide image'));
    });
    image.src = slideImageSrc(src);
    await loaded;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(image.naturalWidth || 1280, 640);
    canvas.height = Math.max(image.naturalHeight || 720, 360);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function hex(color: string): string {
  return color.replace('#', '');
}

function addNotes(slide: PptxGenJS.Slide, notes: string) {
  if (notes.trim()) slide.addNotes(notes.trim());
}

export async function exportPresentationPptx(
  deck: PresentationResponse,
  colors: PresentationExportColors,
): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'WIDE', width: 13.333, height: 7.5 });
  pptx.layout = 'WIDE';
  pptx.title = deck.title;
  pptx.author = 'MindVault';

  for (const [index, item] of deck.slides.entries()) {
    const layout = slideLayout(item, index);
    const slide = pptx.addSlide();
    const title = formatScienceText(item.title);
    const subtitle = item.subtitle ? formatScienceText(item.subtitle) : '';
    const bullets = item.bullets.slice(0, 4).map((line) => formatScienceText(line));
    const question = item.question ? formatScienceText(item.question) : '';
    const picture = item.imageUrl ? await imageToPngDataUrl(item.imageUrl) : null;

    if (layout === 'cover') {
      slide.background = { color: hex(colors.band) };
      if (picture) slide.addImage({ data: picture, x: 0, y: 0, w: 13.333, h: 7.5 });
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 4.7,
        w: 13.333,
        h: 2.8,
        fill: { color: '000000', transparency: 35 },
      });
      slide.addText(title, {
        x: 0.7,
        y: 5.15,
        w: 12,
        h: 1.1,
        fontFace: 'Georgia',
        fontSize: 40,
        bold: true,
        color: 'FFFFFF',
        align: 'right',
      });
      if (subtitle) {
        slide.addText(subtitle, {
          x: 4.3,
          y: 6.3,
          w: 8.3,
          h: 0.5,
          fontFace: 'Calibri',
          fontSize: 16,
          color: 'FFFFFF',
          align: 'right',
        });
      }
      addNotes(slide, item.speakerNotes);
      continue;
    }

    if (layout === 'quote') {
      slide.background = { color: hex(colors.paper) };
      slide.addText(title, {
        x: 0.8,
        y: 2.1,
        w: 11.7,
        h: 2.2,
        fontFace: 'Georgia',
        fontSize: 32,
        bold: true,
        color: hex(colors.ink),
      });
      if (subtitle && subtitle !== title) {
        slide.addText(subtitle, {
          x: 0.8,
          y: 4.5,
          w: 11.2,
          h: 0.8,
          fontFace: 'Calibri',
          fontSize: 18,
          color: hex(colors.muted),
        });
      }
      slide.addText(String(index + 1), {
        x: 12.3,
        y: 7.05,
        w: 0.7,
        h: 0.3,
        fontFace: 'Calibri',
        fontSize: 12,
        color: hex(colors.muted),
        align: 'right',
      });
      addNotes(slide, item.speakerNotes);
      continue;
    }

    if (layout === 'closer') {
      slide.background = { color: hex(colors.paper) };
      slide.addText(title, {
        x: 0.8,
        y: 2.2,
        w: 11.7,
        h: 1.8,
        fontFace: 'Georgia',
        fontSize: 32,
        bold: true,
        color: hex(colors.ink),
      });
      if (subtitle || bullets[0]) {
        slide.addText(subtitle || bullets[0], {
          x: 0.8,
          y: 4.2,
          w: 11.2,
          h: 1.2,
          fontFace: 'Calibri',
          fontSize: 18,
          color: hex(colors.muted),
        });
      }
      slide.addText(String(index + 1), {
        x: 12.3,
        y: 7.05,
        w: 0.7,
        h: 0.3,
        fontFace: 'Calibri',
        fontSize: 12,
        color: hex(colors.muted),
        align: 'right',
      });
      addNotes(slide, item.speakerNotes);
      continue;
    }

    slide.background = { color: hex(colors.paper) };
    slide.addText(title, {
      x: 0.7,
      y: 0.4,
      w: 12,
      h: 1.2,
      fontFace: 'Georgia',
      fontSize: 28,
      bold: true,
      color: hex(colors.ink),
    });
    const bodyTop = subtitle ? 2.15 : 1.9;
    if (subtitle) {
      slide.addText(subtitle, {
        x: 0.7,
        y: 1.55,
        w: 12,
        h: 0.5,
        fontFace: /→|->|=/.test(subtitle) ? 'Georgia' : 'Calibri',
        fontSize: /→|->|=/.test(subtitle) ? 22 : 16,
        color: /→|->|=/.test(subtitle) ? hex(colors.ink) : hex(colors.muted),
      });
    }

    if ((layout === 'split' || layout === 'focus') && picture) {
      const imageOnLeft = layout === 'focus';
      slide.addImage({
        data: picture,
        x: imageOnLeft ? 0.7 : 7.3,
        y: bodyTop,
        w: 5.3,
        h: 4.4,
      });
      slide.addText(
        bullets.map((line) => ({ text: line, options: { bullet: false } })),
        {
          x: imageOnLeft ? 6.3 : 0.7,
          y: bodyTop + 0.15,
          w: 6.1,
          h: 4.2,
          fontFace: 'Calibri',
          fontSize: 18,
          color: hex(colors.ink),
          paraSpaceAfter: 12,
        },
      );
    } else if (layout === 'cards') {
      bullets.slice(0, 3).forEach((line, cardIndex) => {
        const x = 0.7 + cardIndex * 4.15;
        slide.addShape(pptx.ShapeType.roundRect, {
          x,
          y: bodyTop,
          w: 3.9,
          h: 4.0,
          fill: { color: hex(colors.soft) },
          rectRadius: 0.15,
        });
        slide.addText(String(cardIndex + 1), {
          x: x + 0.25,
          y: bodyTop + 0.2,
          w: 3.4,
          h: 0.5,
          fontFace: 'Georgia',
          fontSize: 22,
          bold: true,
          color: hex(colors.accent),
        });
        slide.addText(line, {
          x: x + 0.25,
          y: bodyTop + 1.0,
          w: 3.4,
          h: 2.6,
          fontFace: 'Calibri',
          fontSize: 16,
          color: hex(colors.ink),
        });
      });
    } else {
      const lines = bullets.length ? bullets : question ? [question] : [];
      slide.addText(
        lines.map((line, lineIndex) => ({
          text: layout === 'steps' ? `${lineIndex + 1}.  ${line}` : line,
          options: { bullet: layout !== 'steps' },
        })),
        {
          x: 0.8,
          y: bodyTop,
          w: 11.6,
          h: 4.4,
          fontFace: 'Calibri',
          fontSize: 20,
          color: hex(colors.ink),
          paraSpaceAfter: 14,
        },
      );
    }

    slide.addText(String(index + 1), {
      x: 12.3,
      y: 7.05,
      w: 0.7,
      h: 0.3,
      fontFace: 'Calibri',
      fontSize: 12,
      color: hex(colors.muted),
      align: 'right',
    });
    addNotes(slide, item.speakerNotes);
  }

  const blob = (await pptx.write({ outputType: 'blob' })) as Blob;
  downloadBlob(blob, `${fileStem(deck.title)}.pptx`);
}

export async function exportPresentationPdf(title: string, frames: HTMLElement[]): Promise<void> {
  if (!frames.length) throw new Error('No slides to export');
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'in', format: [13.333, 7.5] });
  for (const [index, frame] of frames.entries()) {
    const canvas = await html2canvas(frame, {
      backgroundColor: '#ffffff',
      scale: 2,
      useCORS: true,
      logging: false,
    });
    const image = canvas.toDataURL('image/jpeg', 0.92);
    if (index > 0) pdf.addPage([13.333, 7.5], 'landscape');
    pdf.addImage(image, 'JPEG', 0, 0, 13.333, 7.5);
  }
  pdf.save(`${fileStem(title)}.pdf`);
}

export async function exportPresentationGoogleSlides(
  deck: PresentationResponse,
  colors: PresentationExportColors,
): Promise<void> {
  await exportPresentationPptx(deck, colors);
  window.open('https://docs.google.com/presentation/u/0/', '_blank', 'noopener,noreferrer');
}

export function presentationSlideFrames(root: ParentNode | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>('.mv-slide-frame'));
}
