const express = require('express');
const rateLimit = require('express-rate-limit');
const Conversation = require('../models/Conversation');
const { getCompany } = require('../companies');
const { str } = require('../util');
const voice = require('../voice');

const router = express.Router();

// Both cost a Gemini call, so they are limited per IP like the chat itself.
const voiceLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 80,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many voice requests. Please wait a few minutes.' },
});

const MAX_TTS_CHARS = 700;
// 16 kHz 16-bit mono WAV from the chat window: 32 KB per second, ~28 s max.
const MAX_AUDIO_BYTES = 900 * 1024;

router.use('/voice', (req, res, next) => {
  if (!voice.enabled()) return res.status(503).json({ error: 'Voice is turned off.' });
  next();
});

// Speak a reply: streams 16-bit little-endian PCM, 24 kHz mono.
router.post('/voice/tts', voiceLimiter, async (req, res) => {
  const text = str(req.body?.text, MAX_TTS_CHARS);
  if (!text) return res.status(400).json({ error: 'Nothing to say.' });
  if (!(await getCompany(str(req.body?.siteId, 80)))) return res.status(404).json({ error: 'This chatbot is not set up yet.' });

  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort()); // visitor interrupted / closed the chat
  try {
    await voice.synthesize(
      text,
      (pcm) => {
        if (!res.headersSent) {
          res.status(200);
          res.set({
            'Content-Type': `audio/L16; rate=${voice.TTS_SAMPLE_RATE}; channels=1`,
            'Cache-Control': 'no-store',
            'X-Accel-Buffering': 'no', // nginx: pass audio through as it arrives
          });
        }
        res.write(pcm);
      },
      { signal: ctrl.signal }
    );
    if (!res.headersSent) return res.status(502).json({ error: 'No audio.' });
    res.end();
  } catch (err) {
    if (ctrl.signal.aborted) return;
    console.error('POST /api/voice/tts failed:', String(err.message).slice(0, 200));
    if (!res.headersSent) return res.status(err.status === 429 ? 429 : 502).json({ error: 'Voice unavailable.' });
    res.end();
  }
});

// Transcribe the visitor: body is a WAV file.
router.post(
  '/voice/transcribe',
  voiceLimiter,
  express.raw({ type: ['audio/wav', 'audio/x-wav', 'application/octet-stream'], limit: MAX_AUDIO_BYTES }),
  async (req, res) => {
    const audio = req.body;
    if (!Buffer.isBuffer(audio) || audio.length < 1000 || audio.toString('latin1', 0, 4) !== 'RIFF' || audio.toString('latin1', 8, 12) !== 'WAVE') {
      return res.status(400).json({ error: 'Send a WAV recording.' });
    }
    if (!(await getCompany(str(req.query.siteId, 80)))) return res.status(404).json({ error: 'This chatbot is not set up yet.' });

    // The assistant's last question helps Gemini with names, emails and numbers.
    // The chat window sends it along (saves a database lookup); older pages don't.
    let hint = str(req.query.hint, 300);
    const conversationId = str(req.query.conversationId, 64);
    if (!hint && conversationId) {
      const c = await Conversation.findOne({ publicId: conversationId }).select({ messages: { $slice: -1 } }).lean().catch(() => null);
      const last = c?.messages?.[0];
      if (last?.role === 'assistant') hint = last.content.split('\n').filter(Boolean).pop();
    }

    try {
      const text = await voice.transcribe(audio, { hint });
      res.json({ text: text.slice(0, 2000) });
    } catch (err) {
      console.error('POST /api/voice/transcribe failed:', String(err.message).slice(0, 200));
      res.status(err.status === 429 ? 429 : 502).json({ error: 'Could not understand the recording.' });
    }
  }
);

module.exports = router;
