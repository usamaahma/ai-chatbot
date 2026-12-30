const { GoogleGenAI } = require('@google/genai');

// Voice for the chat: Gemini speaks the replies and transcribes the visitor.
// The same male American voice on every phone and computer (browser voices
// differ per device: most phones only have a female one), and Gemini hears
// speech far better than the browser's built-in recognition.

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Male voices: Charon (calm, clear), Orus (firm), Puck (upbeat), Fenrir,
// Iapetus, Algenib, Achird ... See Gemini's TTS voice list.
const TTS_VOICE = process.env.TTS_VOICE || 'Charon';
const TTS_MODELS = (process.env.TTS_MODELS || 'gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts')
  .split(',').map((s) => s.trim()).filter(Boolean);
const STT_MODELS = (process.env.STT_MODELS || 'gemini-3.1-flash-lite,gemini-3.5-flash-lite')
  .split(',').map((s) => s.trim()).filter(Boolean);
const TTS_SAMPLE_RATE = 24000; // Gemini TTS: 16-bit little-endian mono PCM at 24 kHz

// A model that answered "quota exceeded" (429) is skipped for a while, so every
// reply doesn't first wait on a model that is known to refuse.
const coolUntil = new Map(); // model -> timestamp
function usable(models) {
  const now = Date.now();
  const ok = models.filter((m) => !(coolUntil.get(m) > now));
  return ok.length ? ok : models; // all cooling down: try them anyway
}
function noteFailure(model, err) {
  if (err?.status !== 429) return;
  const m = /retry in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/i.exec(String(err.message || ''));
  const secs = m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : 600;
  coolUntil.set(model, Date.now() + Math.min(Math.max(secs, 60), 6 * 3600) * 1000);
}

const enabled = () => process.env.VOICE_ENGINE !== 'browser' && !!process.env.GEMINI_API_KEY;

// No style instructions: Charon already has an American accent, and every
// style line tried ("friendly", "brisk pace"...) made it speak much slower.

/**
 * Stream the spoken reply. Calls onChunk(Buffer) with raw PCM as it arrives.
 * Falls back to the next model if one fails before sending any audio.
 */
async function synthesize(text, onChunk, { signal } = {}) {
  let lastErr;
  for (const model of usable(TTS_MODELS)) {
    let sent = false;
    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents: [{ parts: [{ text }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
          abortSignal: signal,
        },
      });
      for await (const chunk of stream) {
        if (signal?.aborted) return;
        for (const part of chunk.candidates?.[0]?.content?.parts || []) {
          if (part.inlineData?.data) {
            sent = true;
            onChunk(Buffer.from(part.inlineData.data, 'base64'));
          }
        }
      }
      if (sent) return;
      lastErr = new Error(`${model} returned no audio`);
    } catch (err) {
      if (signal?.aborted) return;
      lastErr = err;
      noteFailure(model, err);
      if (sent) throw err; // audio already playing: can't switch voice mid-sentence
      console.warn(`TTS ${model} failed:`, err.status === 429 ? 'quota exceeded (429), skipping it for a while' : String(err.message).slice(0, 160));
    }
  }
  throw lastErr || new Error('No TTS model available');
}

/**
 * Speech to text. `audio` is a WAV buffer; `hint` is the assistant's last
 * question, which helps with names, emails, numbers and box sizes.
 */
async function transcribe(audio, { hint } = {}) {
  const prompt = [
    'Transcribe what the customer says in this recording, exactly, in English.',
    'Context: a website chat with a sales rep for custom printed packaging boxes. Expect box types, sizes like "10 by 8 by 4 inches", quantities, names, email addresses and phone numbers.',
    'Write email addresses in normal form (e.g. "ali.khan@gmail.com", not "ali dot khan at gmail dot com") and phone numbers as digits.',
    hint ? `The rep just asked: "${String(hint).slice(0, 300)}"` : '',
    'If there is no clear speech, or it is only background noise, TV, music or other people talking, output nothing.',
    'Output only the transcript, no quotes or notes.',
  ].filter(Boolean).join('\n');

  let lastErr;
  // Usually ~1.5 s; give up on a slow attempt quickly and ask the next model.
  for (const [i, model] of usable(STT_MODELS).entries()) {
    try {
      const thinkingConfig = /gemini-3\.[5-9]|gemini-[4-9]/.test(model) ? { thinkingLevel: 'minimal' } : { thinkingBudget: 0 };
      const res = await ai.models.generateContent({
        model,
        contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: audio.toString('base64') } }, { text: prompt }] }],
        config: { temperature: 0, maxOutputTokens: 400, thinkingConfig, abortSignal: AbortSignal.timeout(i === 0 ? 5000 : 9000) },
      });
      return String(res.text || '').replace(/^["'\s]+|["'\s]+$/g, '').trim();
    } catch (err) {
      lastErr = err;
      noteFailure(model, err);
      console.warn(`STT ${model} failed:`, err.status === 429 ? 'quota exceeded (429), skipping it for a while' : String(err.message).slice(0, 160));
    }
  }
  throw lastErr || new Error('No speech-to-text model available');
}

module.exports = { enabled, synthesize, transcribe, TTS_SAMPLE_RATE, TTS_VOICE };
