import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PODCAST_VOICES } from '@brightpath/shared';
import {
  ELEVENLABS_FREE_VOICE_RACHEL,
  ELEVENLABS_FREE_VOICE_SARAH,
  getElevenLabsApiKey,
  synthesizeWithElevenLabs,
  synthesizeWithGoogleTts,
} from './speech/elevenlabs.js';
import { apiPublicOrigin } from './videoPipeline/mediaPaths.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PODCASTS_DIR = path.resolve(__dirname, '../../public/teacher-podcasts');

const VOICE_IDS: Record<string, string> = {
  'warm-host': ELEVENLABS_FREE_VOICE_SARAH,
  'clear-narrator': ELEVENLABS_FREE_VOICE_RACHEL,
};

export function podcastVoiceLabel(voiceId: string): string {
  return PODCAST_VOICES.find((voice) => voice.id === voiceId)?.label ?? PODCAST_VOICES[0].label;
}

export function podcastPublicUrl(id: string): string {
  return `${apiPublicOrigin()}/public/teacher-podcasts/${id}.mp3`;
}

export function podcastFilePath(id: string): string {
  return path.join(PODCASTS_DIR, `${id}.mp3`);
}

type ScriptTurn = { speaker: string; text: string };

function parseScriptTurns(script: string): ScriptTurn[] {
  const turns: ScriptTurn[] = [];
  for (const rawLine of script.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^(Host A|Host B|Host|Guest|Narrator)\s*:\s*(.+)$/i);
    if (match) {
      turns.push({ speaker: match[1], text: match[2].trim() });
      continue;
    }
    if (turns.length) {
      turns[turns.length - 1].text = `${turns[turns.length - 1].text} ${line}`.trim();
    } else {
      turns.push({ speaker: 'Host', text: line });
    }
  }
  return turns.filter((turn) => turn.text);
}

function voiceForSpeaker(speaker: string, hostVoiceId: string, guestVoiceId: string): string {
  const guestSpeaker = /guest|host b/i.test(speaker);
  const chosen = guestSpeaker ? guestVoiceId : hostVoiceId;
  return VOICE_IDS[chosen] ?? VOICE_IDS['warm-host'];
}

async function synthesizeTurn(text: string, voiceId: string): Promise<Buffer> {
  const apiKey = getElevenLabsApiKey();
  if (apiKey) {
    try {
      const result = await synthesizeWithElevenLabs(text, apiKey, voiceId);
      return result.audio;
    } catch (err) {
      console.warn('[podcastAudio] ElevenLabs turn failed, using fallback TTS', err instanceof Error ? err.message : err);
    }
  }
  const fallback = await synthesizeWithGoogleTts(text);
  return fallback.audio;
}

export async function renderPodcastAudio(
  id: string,
  input: {
    script: string;
    hostVoiceId: string;
    guestVoiceId?: string;
  },
): Promise<{ audioUrl: string; audioPath: string }> {
  fs.mkdirSync(PODCASTS_DIR, { recursive: true });
  const turns = parseScriptTurns(input.script);
  if (!turns.length) throw new Error('Podcast script is empty');
  const guestVoiceId = input.guestVoiceId || input.hostVoiceId;
  const chunks: Buffer[] = [];
  for (const turn of turns) {
    const spoken = turn.text.replace(/\s+/g, ' ').trim();
    if (!spoken) continue;
    chunks.push(await synthesizeTurn(spoken, voiceForSpeaker(turn.speaker, input.hostVoiceId, guestVoiceId)));
  }
  if (!chunks.length) throw new Error('Podcast audio could not be rendered');
  const dest = podcastFilePath(id);
  fs.writeFileSync(dest, Buffer.concat(chunks));
  return { audioUrl: podcastPublicUrl(id), audioPath: dest };
}
