(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var SITE_ID = params.get('siteId') || 'default';
  // Defaults until the company's own branding loads from /api/site/<siteId>;
  // title / accent / agent on the URL (widget data attributes) still win.
  var TITLE = params.get('title') || 'Sire Printing';
  var COMPANY_NAME = TITLE;
  var ACCENT = params.get('accent') || '#4f46e5';
  var PARENT_ORIGIN = params.get('parentOrigin') || '';
  var AGENT_NAME = params.get('agent') || 'Sire';
  var PAGE_URL = params.get('pageUrl') || '';

  // "/satin-lined-boxes" -> "satin lined boxes"; mirrors productFromUrl() on the server.
  function productFromUrl(url) {
    try {
      var slug = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
      if (slug === 'box-styles' || !/box|packag|carton|mailer|sleeve|tube|bag|label|insert|tray|display/i.test(slug)) return null;
      return decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\bcbd\b/i, 'CBD').trim();
    } catch (e) { return null; }
  }
  var PAGE_PRODUCT = productFromUrl(PAGE_URL);
  var PRODUCT = PAGE_PRODUCT || 'custom printed boxes';

  // Visitor ID from widget.js (kept on the customer's site). Opened directly
  // without the widget, fall back to this page's own storage.
  var VISITOR_KEY = params.get('vk') || '';
  if (!/^[A-Za-z0-9-]{8,64}$/.test(VISITOR_KEY)) {
    try {
      VISITOR_KEY = localStorage.getItem('sireprinting:vk') || '';
      if (!/^[A-Za-z0-9-]{8,64}$/.test(VISITOR_KEY)) {
        VISITOR_KEY = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
        localStorage.setItem('sireprinting:vk', VISITOR_KEY);
      }
    } catch (e) { VISITOR_KEY = ''; }
  }
  var RETURNING = false; // set by resume(): this visitor has chatted before

  // Greeting as separate lines -> separate bubbles, like a live rep typing.
  var VISITOR_NAME = '';
  function greetingFor(name) {
    VISITOR_NAME = name || '';
    var hello = RETURNING
      ? (name ? 'Hi ' + name + ', welcome back' : 'Welcome back, ' + AGENT_NAME + ' this side')
      : (name ? 'Hi ' + name : 'Hi there, ' + AGENT_NAME + ' this side');
    return hello + '\nLooking for ' + PRODUCT + '?\nI am live here to assist you. Lets chat';
  }
  var GREETING = params.get('greeting') || greetingFor('');

  // ---------- popup next to the closed chat button ----------
  // While the chat is closed, widget.js shows these as a small message bubble
  // above the chat button, so visitors notice the assistant is talking to them.
  function tellParent(msg) {
    if (window.parent === window || !PARENT_ORIGIN) return;
    try { window.parent.postMessage(msg, PARENT_ORIGIN); } catch (e) {}
  }
  function teaserText() {
    if (RETURNING) {
      return 'Welcome back' + (VISITOR_NAME ? ', ' + VISITOR_NAME : '') + '! Need help with your packaging order?';
    }
    if (PAGE_PRODUCT) return 'Looking for ' + PAGE_PRODUCT + '? I can help you choose a size and get a quick price quote.';
    return 'Hi there! Looking for custom packaging? I can help you get a quick price quote.';
  }

  var MUTE_KEY = 'sireprinting:muted';

  var $ = function (id) { return document.getElementById(id); };
  var elRoot = $('pb-root');
  var elMessages = $('pb-messages');
  var elForm = $('pb-form');
  var elText = $('pb-text');
  var elSend = $('pb-send');
  var elMic = $('pb-mic');
  var elCall = $('pb-call');
  var elQuote = $('pb-quote');
  var elClose = $('pb-close');
  var elMute = $('pb-mute');
  var elError = $('pb-error');
  var elAvatar = $('pb-avatar');
  var elRing = document.querySelector('.pb-avatar-ring');
  var elCaption = $('pb-caption');
  var elTitle = $('pb-title');
  var elCallUi = $('pb-call-ui');
  var elCallStatus = $('pb-call-status');
  var elCallLive = $('pb-call-live');
  var elCallMute = $('pb-call-mute');
  var elCallEnd = $('pb-call-end');
  var elLead = $('pb-lead');
  var elLeadForm = $('pb-lead-form');
  var elLeadErr = $('pb-lead-err');
  var elLeadDone = $('pb-lead-done');
  var elLeadSubmit = $('pb-lead-submit');
  var elContact = $('pb-contact');
  var elContactForm = $('pb-contact-form');
  var elContactErr = $('pb-contact-err');
  var elContactSubmit = $('pb-contact-submit');
  var elLeadX = $('pb-lead-x');

  // Company name, chatbot name and color for this website's chatbot.
  function applyBranding() {
    var priv = $('pb-privacy');
    if (priv) priv.href = '/privacy?siteId=' + encodeURIComponent(SITE_ID);
    elTitle.textContent = TITLE;
    document.title = TITLE;
    $('pb-avatar-canvas').setAttribute('aria-label', AGENT_NAME + ', ' + COMPANY_NAME + ' customer service');
    var intro = $('pb-lead-intro');
    if (intro) intro.textContent = 'Leave your details and a ' + COMPANY_NAME + ' rep will get back to you.';
    document.documentElement.style.setProperty('--accent', ACCENT);
    document.documentElement.style.setProperty('--accent-dark', darken(ACCENT, 0.28));
  }

  // Resolves true (loaded), false (no such chatbot) or null (network trouble: use defaults).
  async function loadSite() {
    try {
      var res = await fetch('/api/site/' + encodeURIComponent(SITE_ID));
      if (res.status === 404) return false;
      if (!res.ok) return null;
      var c = await res.json();
      COMPANY_NAME = c.companyName || COMPANY_NAME;
      if (!params.get('title')) TITLE = c.companyName || TITLE;
      if (!params.get('agent')) AGENT_NAME = c.chatbotName || AGENT_NAME;
      if (!params.get('accent') && c.accentColor) ACCENT = c.accentColor;
      if (c.avatar && c.avatar.url && c.avatar.face) AVATAR = c.avatar;
      setServerVoice(c.voice === 'gemini');
      return true;
    } catch (e) {
      return null;
    }
  }

  // The agent's photo on a canvas, lip-synced to the voice. Created once the
  // company's branding has loaded (it may have its own photo); see boot.
  var head = null;
  var AVATAR = null; // { url, face } for a company's own photo, else the default face
  function createHead() {
    if (head || !window.TalkingHead) return;
    head = AVATAR
      ? TalkingHead.create($('pb-avatar-canvas'), AVATAR.url, { face: AVATAR.face })
      : TalkingHead.create($('pb-avatar-canvas'), '/avatar-csr.jpg');
  }

  // ---------- theme ----------
  function darken(hex, amt) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex) ||
      /^#?([a-f\d])([a-f\d])([a-f\d])$/i.exec(hex);
    if (!m) return hex;
    var parts = m.slice(1).map(function (h) { return h.length === 1 ? h + h : h; });
    var rgb = parts.map(function (h) { return Math.max(0, Math.round(parseInt(h, 16) * (1 - amt))); });
    return 'rgb(' + rgb.join(',') + ')';
  }
  applyBranding();

  // ---------- state ----------
  // Kept in memory only: every fresh load of the chat starts a new conversation,
  // so the assistant never continues an old chat the visitor can't see on screen.
  var conversationId = null;
  var muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) {}
  document.body.classList.toggle('pb-muted', muted);

  var sending = false;
  var callMode = false;
  var callState = 'off'; // off | listening | processing | speaking
  var chatStarted = false; // true once the greeting has been shown

  // ---------- rendering ----------
  function scrollDown() { elMessages.scrollTop = elMessages.scrollHeight; }
  function addMessage(role, text) {
    var div = document.createElement('div');
    div.className = 'pb-msg ' + (role === 'user' ? 'user' : 'bot');
    div.textContent = text;
    elMessages.appendChild(div);
    scrollDown();
    return div;
  }
  // The agent sends several short messages per reply, one per line. Show each as
  // its own bubble with a short "typing" pause between them.
  function splitBubbles(text) {
    return String(text).split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  var lastBotLine = ''; // the assistant's last line: helps Gemini hear names, emails, sizes
  function addBotMessages(text) {
    var parts = splitBubbles(text);
    lastBotLine = parts[parts.length - 1] || String(text);
    if (parts.length <= 1) { addMessage('bot', text); return Promise.resolve(); }
    addMessage('bot', parts[0]);
    return parts.slice(1).reduce(function (p, part) {
      return p.then(function () {
        showTyping();
        return new Promise(function (r) { setTimeout(r, Math.min(1200, 350 + part.length * 12)); })
          .then(function () { hideTyping(); addMessage('bot', part); });
      });
    }, Promise.resolve());
  }
  // For speech: one sentence per line so it reads naturally aloud.
  function forSpeech(text) {
    return splitBubbles(text).map(function (s) { return /[.!?]$/.test(s) ? s : s + '.'; }).join(' ');
  }

  function showTyping() {
    if ($('pb-typing')) return;
    var d = document.createElement('div');
    d.className = 'pb-typing';
    d.id = 'pb-typing';
    d.innerHTML = '<span></span><span></span><span></span>';
    elMessages.appendChild(d);
    scrollDown();
  }
  function hideTyping() { var d = $('pb-typing'); if (d) d.remove(); }
  function showError(msg) {
    elError.textContent = msg;
    elError.hidden = false;
    setTimeout(function () { elError.hidden = true; }, 6000);
  }
  function setAvatarState(state) {
    elAvatar.classList.toggle('pb-talking', state === 'talking');
    elAvatar.classList.toggle('pb-listening', state === 'listening');
    if (elRing) {
      elRing.classList.toggle('pb-ring-talk', state === 'talking');
      elRing.classList.toggle('pb-ring-listen', state === 'listening');
    }
  }
  function setCaption(txt) { elCaption.textContent = txt || ''; }
  function setCallStatus(txt) { if (elCallStatus) elCallStatus.textContent = txt || ''; }

  // ---------- text to speech ----------
  var synth = window.speechSynthesis;
  var preferredVoice = null;
  var voicePitch = 1;
  // The agent is a man, so prefer a male voice. Browsers don't expose voice
  // gender, so match known male voice names (Chrome, Edge/Windows, macOS/iOS).
  var MALE_VOICE_RE = /\b(male|guy|andrew|brian|christopher|eric|roger|steffan|ryan|thomas|liam|william|david|mark|james|george|daniel|alex|fred|aaron|arthur|gordon|oliver|rishi|tom|reed|evan|nathan)\b/i;
  var FEMALE_VOICE_RE = /\b(female|woman|zira|aria|jenny|michelle|ana|emma|ava|samantha|victoria|karen|moira|tessa|fiona|susan|hazel|libby|sonia|natasha|allison|serena|kate|zoe|google us english)\b/i;
  function pickVoice() {
    if (!synth) return;
    var voices = synth.getVoices();
    if (!voices.length) return;
    var lang = (navigator.language || 'en-US').toLowerCase();
    var isMale = function (v) { return MALE_VOICE_RE.test(v.name) && !FEMALE_VOICE_RE.test(v.name); };
    var natural = function (v) { return /google|natural|premium|neural|online|enhanced/i.test(v.name); };
    var sameLang = function (v) { return v.lang.toLowerCase() === lang; };
    var english = function (v) { return v.lang.toLowerCase().slice(0, 2) === 'en'; };
    var male =
      voices.find(function (v) { return isMale(v) && sameLang(v) && natural(v); }) ||
      voices.find(function (v) { return isMale(v) && english(v) && natural(v); }) ||
      voices.find(function (v) { return isMale(v) && sameLang(v); }) ||
      voices.find(function (v) { return isMale(v) && english(v); });
    if (male) {
      preferredVoice = male;
      voicePitch = 1;
      return;
    }
    // No male voice installed: use the best non-female English voice, pitched down.
    preferredVoice =
      voices.find(function (v) { return english(v) && !FEMALE_VOICE_RE.test(v.name) && natural(v); }) ||
      voices.find(function (v) { return english(v) && !FEMALE_VOICE_RE.test(v.name); }) ||
      voices.find(function (v) { return english(v); }) ||
      voices[0];
    voicePitch = 0.75;
  }
  if (synth) {
    pickVoice();
    synth.addEventListener('voiceschanged', pickVoice);
  }
  // Browsers load voices asynchronously; speaking before they arrive uses the
  // default (often female) voice, so the greeting started in a woman's voice and
  // switched mid-way. Wait for the voice list (max ~2s) before the first utterance.
  var voicesReady = new Promise(function (resolve) {
    if (!synth || synth.getVoices().length) { resolve(); return; }
    var tries = 0;
    var timer = setInterval(function () {
      if (synth.getVoices().length || ++tries > 20) {
        clearInterval(timer);
        pickVoice();
        resolve();
      }
    }, 100);
    synth.addEventListener('voiceschanged', function () {
      if (synth.getVoices().length) { clearInterval(timer); pickVoice(); resolve(); }
    });
  });
  var speakToken = 0; // bumped on every speak/stop so a stale queued speak() never starts

  var speechLive = false; // the assistant is speaking (or about to)
  function stopSpeaking() {
    speakToken++;
    speechLive = false;
    stopServerAudio();
    if (synth) synth.cancel();
    if (head) head.stop();
    setAvatarState(null);
    if (elCaption.textContent === 'Speaking') setCaption('');
  }

  // speak text; call done() when finished (or immediately if we can't speak)
  function speak(text, done) {
    var after = done || function () {};
    var serverVoice = SERVER_VOICE && Date.now() > ttsOffUntil;
    if (muted || !text || (!synth && !serverVoice)) { after(); return; }
    var token = ++speakToken;
    speechLive = true;
    // Only when it finishes on its own: if it was stopped (interrupted, call
    // ended, a newer reply) whoever stopped it decides what happens next.
    done = function () { if (token !== speakToken) return; speechLive = false; after(); };
    if (callMode) watchBargeIn(token);
    if (serverVoice) {
      speakServer(text, token, done, function fallback() {
        if (token !== speakToken || muted) return;
        if (!synth) { done(); return; }
        voicesReady.then(function () { if (token === speakToken && !muted) speakNow(text, done); });
      });
      return;
    }
    voicesReady.then(function () {
      if (token !== speakToken || muted) return; // cancelled while waiting for voices
      speakNow(text, done);
    });
  }

  // Abbreviations like SEO, UV or CMYK were read as words ("seo"); speak
  // them letter by letter instead. Only affects the voice, not the chat text.
  function spellAcronyms(t) {
    return String(t).replace(/\b[A-Z]{2,5}\b/g, function (m) { return m.split('').join(' '); });
  }

  function speakNow(text, done) {
    synth.cancel();
    text = spellAcronyms(text);
    // Speak a few sentences per utterance: each utterance on a network voice
    // (Chrome's Google voices) costs a round trip, so one per sentence left
    // audible gaps. Stay under ~160 chars - Chrome cuts off very long ones.
    var sentences = String(text).match(/[^.!?]+[.!?]*/g) || [text];
    var chunks = [];
    sentences.forEach(function (sn) {
      sn = sn.trim();
      if (!sn) return;
      var last = chunks[chunks.length - 1];
      if (last && last.length + sn.length < 160) chunks[chunks.length - 1] = last + ' ' + sn;
      else chunks.push(sn);
    });
    if (!chunks.length) chunks = [String(text)];
    var i = 0;
    // one voice for the whole reply, even if the voice list changes mid-way
    var voice = preferredVoice;
    var pitch = voicePitch;
    setAvatarState('talking');
    setCaption('Speaking');
    function next() {
      if (head) head.stop();
      if (i >= chunks.length) {
        setAvatarState(null);
        if (elCaption.textContent === 'Speaking') setCaption('');
        done();
        return;
      }
      var line = chunks[i++].trim();
      var u = new SpeechSynthesisUtterance(line);
      if (voice) { u.voice = voice; u.lang = voice.lang; }
      u.rate = 1.03;
      u.pitch = pitch;
      // lip-sync: start the mouth with the audio, re-sync on every word
      u.onstart = function () { if (head) head.start(line, u.rate); };
      u.onboundary = function (e) { if (head && e.name !== 'sentence') head.sync(e.charIndex); };
      u.onend = next;
      u.onerror = function () {
        if (head) head.stop();
        setAvatarState(null);
        if (elCaption.textContent === 'Speaking') setCaption('');
        done();
      };
      synth.speak(u);
    }
    next();
  }

  // ---------- Gemini voice ----------
  // Replies are spoken by Gemini (the same male American voice on every phone
  // and computer; browser voices differ per device) and the visitor's speech is
  // recorded here and transcribed by Gemini, which hears far better than the
  // browser's own recognition. Falls back to browser speech if Gemini fails.
  var SERVER_VOICE = false; // turned on by the site config (setServerVoice)
  var AC = window.AudioContext || window.webkitAudioContext;
  var CAN_RECORD = !!(AC && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.fetch);
  // Standalone /chat page counts as open; inside the widget, widget.js says when.
  var chatOpen = window.parent === window;
  var audioCtx = null;

  function setServerVoice(on) {
    SERVER_VOICE = !!(on && AC);
    if (SERVER_VOICE && serverRecognition) useRecognizer(serverRecognition);
    else if (nativeRecognition) useRecognizer(nativeRecognition);
    if (!recognitionFor()) { elMic.hidden = true; elCall.hidden = true; }
  }
  function recognitionFor() { return SERVER_VOICE && serverRecognition ? serverRecognition : nativeRecognition; }
  // Switch recognizers, keeping the event handlers set up below.
  function useRecognizer(r) {
    if (!r || r === recognition || !recognition) { if (r && !recognition) recognition = r; return; }
    try { if (recActive) recognition.abort(); } catch (e) {}
    ['onstart', 'onresult', 'onerror', 'onend'].forEach(function (k) { r[k] = recognition[k]; });
    r.lang = recognition.lang;
    recognition = r;
  }

  function getAudioCtx() {
    if (!audioCtx) { try { audioCtx = new AC(); } catch (e) { return null; } }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    return audioCtx;
  }
  // Browsers only allow audio after a tap/click inside the chat: unlock on the first one.
  ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, function () { if (SERVER_VOICE) getAudioCtx(); }, { capture: true, passive: true });
  });

  // ---- speaking ----
  var ttsCtrl = null;
  var ttsSources = [];
  var ttsAnalyser = null;
  var ttsLevelBuf = null;
  var ttsGain = null; // turned down while the visitor starts talking over it
  var TTS_RATE = 24000;
  // Gemini's voice refused (out of quota): use the browser's voice for a while
  // instead of waiting on a request that will fail for every reply.
  var ttsOffUntil = 0;

  function stopServerAudio() {
    if (ttsCtrl) { try { ttsCtrl.abort(); } catch (e) {} ttsCtrl = null; }
    ttsSources.forEach(function (src) { src.onended = null; try { src.stop(); } catch (e) {} });
    ttsSources = [];
  }
  function ttsLevel() {
    if (!ttsAnalyser) return 0;
    ttsAnalyser.getFloatTimeDomainData(ttsLevelBuf);
    var sum = 0;
    for (var i = 0; i < ttsLevelBuf.length; i++) sum += ttsLevelBuf[i] * ttsLevelBuf[i];
    return Math.min(1, Math.sqrt(sum / ttsLevelBuf.length) * 5);
  }

  // Streams the reply's audio and plays it as it arrives (~0.5 s to first sound).
  function speakServer(text, token, done, fallback) {
    var ctx = getAudioCtx();
    if (!ctx) { fallback(); return; }
    var ready = ctx.state === 'running' ? Promise.resolve()
      : Promise.race([ctx.resume().catch(function () {}), new Promise(function (r) { setTimeout(r, 300); })]);
    ready.then(function () {
      if (token !== speakToken) return;
      if (ctx.state !== 'running') { fallback(); return; } // audio not allowed yet
      stopServerAudio();
      if (!ttsAnalyser) {
        ttsAnalyser = ctx.createAnalyser();
        ttsAnalyser.fftSize = 512;
        ttsAnalyser.connect(ctx.destination);
        ttsLevelBuf = new Float32Array(ttsAnalyser.fftSize);
        ttsGain = ctx.createGain();
        ttsGain.connect(ttsAnalyser);
      }
      ttsGain.gain.cancelScheduledValues(ctx.currentTime);
      ttsGain.gain.value = 1;
      var ctrl = new AbortController();
      ttsCtrl = ctrl;
      var nextTime = 0, started = false, streamEnded = false, playing = 0, leftover = null, finished = false;

      function finish() {
        if (finished || token !== speakToken) return;
        finished = true;
        if (head) head.stop();
        setAvatarState(null);
        if (elCaption.textContent === 'Speaking') setCaption('');
        done();
      }
      function play(bytes) {
        if (leftover) { var m = new Uint8Array(leftover.length + bytes.length); m.set(leftover); m.set(bytes, leftover.length); bytes = m; leftover = null; }
        var n = bytes.length >> 1;
        if (bytes.length & 1) leftover = bytes.slice(bytes.length - 1);
        if (!n) return;
        var buf = ctx.createBuffer(1, n, TTS_RATE);
        var ch = buf.getChannelData(0);
        var dv = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
        for (var i = 0; i < n; i++) ch[i] = dv.getInt16(i * 2, true) / 32768;
        var src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ttsGain);
        var now = ctx.currentTime;
        if (!started) {
          started = true;
          nextTime = now + 0.12; // small cushion so the stream stays ahead
          setAvatarState('talking');
          setCaption('Speaking');
          if (head) head.follow(ttsLevel);
        }
        if (nextTime < now + 0.02) nextTime = now + 0.06; // network hiccup: resume smoothly
        src.start(nextTime);
        nextTime += buf.duration;
        playing++;
        ttsSources.push(src);
        src.onended = function () {
          playing--;
          var k = ttsSources.indexOf(src);
          if (k >= 0) ttsSources.splice(k, 1);
          if (streamEnded && !playing) finish();
        };
      }

      fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: String(text).slice(0, 1200), siteId: SITE_ID }),
        signal: ctrl.signal,
      })
        .then(function (res) {
          if (!res.ok || !res.body || !res.body.getReader) {
            if (res.status === 429 || res.status === 503) ttsOffUntil = Date.now() + 10 * 60 * 1000;
            try { if (res.body) res.body.cancel(); } catch (e) {} // don't leave the request hanging open
            throw new Error('voice ' + res.status);
          }
          var reader = res.body.getReader();
          function pump() {
            return reader.read().then(function (r) {
              if (token !== speakToken) { try { ctrl.abort(); } catch (e) {} return; }
              if (r.done) { streamEnded = true; if (!playing) finish(); return; }
              play(r.value);
              return pump();
            });
          }
          return pump();
        })
        .catch(function (err) {
          if (token !== speakToken || ctrl.signal.aborted) return;
          console.warn('[voice] Gemini voice failed, using browser voice:', err && err.message);
          if (!started) fallback();
          else { streamEnded = true; if (!playing) finish(); }
        });
    });
  }

  // ---- listening ----
  // Records the mic, notices when the visitor starts and stops talking, then
  // has Gemini transcribe it. Looks like the browser's SpeechRecognition (same
  // start/stop/abort and onstart/onresult/onerror/onend), so the call and
  // push-to-talk code below works with either.
  var mic = null; // { stream, source, node }
  var micHandler = null;
  function openMic() {
    if (mic && mic.stream.active) return Promise.resolve();
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    }).then(function (stream) {
      var ctx = getAudioCtx();
      var source = ctx.createMediaStreamSource(stream);
      var node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = function (e) { if (micHandler) micHandler(e.inputBuffer.getChannelData(0)); };
      var silent = ctx.createGain();
      silent.gain.value = 0; // the processor must be connected to run; keep it inaudible
      source.connect(node);
      node.connect(silent);
      silent.connect(ctx.destination);
      mic = { stream: stream, source: source, node: node, silent: silent };
    });
  }
  // In a call the mic stays on (like a phone call) so the visitor can talk over
  // the assistant and reopening it doesn't add a delay to every turn. Outside a
  // call (push-to-talk) it is only on while recording.
  function closeMic() {
    micHandler = null;
    if (!mic) return;
    mic.stream.getTracks().forEach(function (t) { t.stop(); });
    try { mic.source.disconnect(); mic.node.disconnect(); mic.silent.disconnect(); } catch (e) {}
    mic = null;
  }

  var TURN_END_SILENCE_MS = 800; // pause that ends the visitor's turn
  var MAX_TURN_MS = 25000;
  var NO_SPEECH_MS = 8000;

  function GeminiRecognizer() {
    this.lang = 'en-US';
    this.continuous = true;
    this.interimResults = true;
    this.maxAlternatives = 1;
    this.onstart = this.onresult = this.onerror = this.onend = null;
    this.onspeechstart = this.onspeechend = null;
    this.state = 'idle'; // idle | starting | listening | transcribing
    this.token = 0;
  }
  // start(initial): `initial` = { frames, floor } when the visitor started
  // talking over the assistant - they are already mid-sentence.
  GeminiRecognizer.prototype.start = function (initial) {
    if (this.state !== 'idle') throw new Error('already started');
    var self = this;
    var token = ++this.token;
    this.state = 'starting';
    openMic().then(function () {
      if (token !== self.token || self.state !== 'starting') return;
      self._listen(token, initial);
    }, function (err) {
      if (token !== self.token) return;
      self.state = 'idle';
      var name = err && err.name;
      self._emit('onerror', { error: name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : 'audio-capture', message: err && err.message });
      self._emit('onend');
    });
  };
  GeminiRecognizer.prototype._listen = function (token, initial) {
    var self = this;
    var rate = getAudioCtx().sampleRate;
    var frames = [];
    var preroll = [];
    var floor = -1;
    var loud = 0;
    var speaking = false;
    var spokenMs = 0;
    var quietMs = 0;
    var waitedMs = 0;
    this.state = 'listening';
    this._emit('onstart');
    if (token !== this.token) return; // onstart aborted it (contact form open)
    if (initial) {
      speaking = true;
      frames = initial.frames.slice();
      floor = initial.floor;
      frames.forEach(function (f) { spokenMs += f.length / rate * 1000; });
      if (this.onspeechstart) this.onspeechstart();
    }
    micHandler = function (data) {
      if (token !== self.token) return;
      var chunk = new Float32Array(data);
      var ms = chunk.length / rate * 1000;
      var sum = 0;
      for (var i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i];
      var rms = Math.sqrt(sum / chunk.length);
      if (floor < 0) floor = rms;
      var threshold = Math.max(0.012, floor * 3);
      if (!speaking) {
        floor = floor * 0.95 + rms * 0.05; // follow the room's background level
        preroll.push(chunk);
        if (preroll.length > 10) preroll.shift(); // keep ~0.4 s from before they started
        loud = rms > threshold ? loud + 1 : 0;
        waitedMs += ms;
        if (loud >= 3) {
          speaking = true;
          frames = preroll.slice();
          if (self.onspeechstart) self.onspeechstart();
        } else if (waitedMs > NO_SPEECH_MS) {
          self._stopListening();
          self.state = 'idle';
          self._emit('onerror', { error: 'no-speech' });
          self._emit('onend');
        }
        return;
      }
      frames.push(chunk);
      spokenMs += ms;
      quietMs = rms > threshold * 0.6 ? 0 : quietMs + ms;
      if (quietMs > TURN_END_SILENCE_MS || spokenMs > MAX_TURN_MS) self._transcribe(token, frames, rate);
    };
    this._frames = function () { return speaking ? frames : null; };
    this._rate = rate;
  };
  GeminiRecognizer.prototype._stopListening = function () {
    micHandler = null;
    if (!callMode) closeMic();
  };
  GeminiRecognizer.prototype._transcribe = function (token, frames, rate) {
    var self = this;
    this._stopListening();
    this.state = 'transcribing';
    if (this.onspeechend) this.onspeechend();
    var url = '/api/voice/transcribe?siteId=' + encodeURIComponent(SITE_ID) + (conversationId ? '&conversationId=' + encodeURIComponent(conversationId) : '') +
      (lastBotLine ? '&hint=' + encodeURIComponent(lastBotLine.slice(0, 280)) : '');
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: encodeWav(frames, rate, 16000) })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, status: res.status, data: data }; });
      })
      .then(function (r) {
        if (token !== self.token) return;
        self.state = 'idle';
        if (!r.ok) {
          console.warn('[voice] transcription failed', r.status, r.data && r.data.error);
          // Out of Gemini quota etc.: use the browser's recognition from now on.
          if (nativeRecognition) useRecognizer(nativeRecognition);
          self._emit('onerror', { error: 'network' });
          self._emit('onend');
          return;
        }
        var text = String((r.data && r.data.text) || '').trim();
        console.log('[voice] heard:', text || '(nothing)');
        if (text) {
          var alt = [{ transcript: text, confidence: 0 }];
          alt.isFinal = true;
          self._emit('onresult', { results: [alt] });
        }
        self._emit('onend');
      })
      .catch(function () {
        if (token !== self.token) return;
        self.state = 'idle';
        self._emit('onerror', { error: 'network' });
        self._emit('onend');
      });
  };
  // stop(): the visitor is done (push-to-talk tapped again) - send what we have.
  GeminiRecognizer.prototype.stop = function () {
    if (this.state === 'listening') {
      var frames = this._frames && this._frames();
      if (frames && frames.length) { this._transcribe(this.token, frames, this._rate); return; }
      this._stopListening();
      this.state = 'idle';
      this._emit('onend');
    } else if (this.state === 'starting') {
      this.token++;
      this.state = 'idle';
      this._emit('onend');
    }
  };
  // abort(): throw it away (call ended, form opened, chat closed).
  GeminiRecognizer.prototype.abort = function () {
    var was = this.state;
    this.token++;
    this._stopListening();
    this.state = 'idle';
    if (was !== 'idle') this._emit('onend');
  };
  GeminiRecognizer.prototype._emit = function (name, ev) {
    var fn = this[name];
    if (fn) { try { fn.call(this, ev || {}); } catch (e) { console.error(e); } }
  };

  // Float32 frames at the mic's rate -> 16 kHz 16-bit mono WAV (~32 KB per second).
  function encodeWav(frames, inRate, outRate) {
    var total = 0;
    frames.forEach(function (f) { total += f.length; });
    var all = new Float32Array(total);
    var off = 0;
    frames.forEach(function (f) { all.set(f, off); off += f.length; });
    var ratio = inRate / outRate;
    var n = Math.floor(total / ratio);
    var view = new DataView(new ArrayBuffer(44 + n * 2));
    function str(o, s) { for (var i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, outRate, true); view.setUint32(28, outRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      // average the input samples that fall into this output sample
      var a = Math.floor(i * ratio), b = Math.min(total, Math.floor((i + 1) * ratio));
      var sum = 0;
      for (var j = a; j < b; j++) sum += all[j];
      var v = Math.max(-1, Math.min(1, b > a ? sum / (b - a) : 0));
      view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }
    return new Blob([view.buffer], { type: 'audio/wav' });
  }

  // ---- talking over the assistant ----
  // While it speaks in a call, the mic keeps listening. The visitor starting to
  // talk first turns the voice down; if they keep talking it stops and their
  // words (from the start, nothing lost) become the next turn - like a phone
  // call. Echo cancellation keeps the assistant from hearing itself, and the
  // bar is raised while it is loud in case the speakers leak into the mic.
  var DUCK_AFTER_MS = 120;   // voice detected this long: turn the assistant down
  var BARGE_IN_MS = 380;     // still talking after this long: stop it, it's their turn
  var BARGE_IN_BROWSER_MS = 550; // browser voice can't be turned down or echo-cancelled as well
  function watchBargeIn(token) {
    if (!CAN_RECORD || !callMode) return;
    openMic().then(function () {
      if (token !== speakToken || !speechLive || !callMode) return;
      var ctx = getAudioCtx();
      var rate = ctx.sampleRate;
      var preroll = [];
      var floor = -1;
      var loudMs = 0, quietMs = 0, ducked = false;
      function duck(v) {
        if (ttsGain) { try { ttsGain.gain.setTargetAtTime(v, ctx.currentTime, 0.04); } catch (e) {} }
      }
      var handler = function (data) {
        if (token !== speakToken || !speechLive || !callMode) {
          if (micHandler === handler) micHandler = null;
          if (ducked) duck(1);
          return;
        }
        if (contactOpen() || typingInCall()) return;
        var chunk = new Float32Array(data);
        var ms = chunk.length / rate * 1000;
        var sum = 0;
        for (var i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i];
        var rms = Math.sqrt(sum / chunk.length);
        preroll.push(chunk);
        if (preroll.length > 16) preroll.shift(); // ~0.7 s, so their first word isn't cut
        if (floor < 0) floor = Math.min(rms, 0.02);
        var browserVoice = !ttsSources.length && !!(synth && synth.speaking);
        var echoGuard = ttsSources.length ? ttsLevel() / 5 * 0.4 : 0; // what may leak back from the speakers
        var threshold = Math.max(browserVoice ? 0.05 : 0.03, floor * 3, echoGuard);
        if (rms > threshold) { loudMs += ms; quietMs = 0; }
        else {
          quietMs += ms;
          floor = floor * 0.95 + rms * 0.05;
          if (quietMs > 250) loudMs = 0; // a cough or a bump, not speech
        }
        if (!ducked && loudMs >= DUCK_AFTER_MS) { ducked = true; duck(0.2); }
        else if (ducked && !loudMs && quietMs > 350) { ducked = false; duck(1); }
        if (loudMs >= (browserVoice ? BARGE_IN_BROWSER_MS : BARGE_IN_MS)) {
          micHandler = null;
          bargeIn({ frames: preroll, floor: floor });
        }
      };
      micHandler = handler;
    }, function () {});
  }
  function bargeIn(initial) {
    console.log('[voice] visitor talked over the assistant: listening');
    stopSpeaking();
    if (!callMode) return;
    if (elCallLive) elCallLive.textContent = '';
    callRetry = 0;
    if (recognition === serverRecognition && serverRecognition.state === 'idle') {
      callState = 'listening';
      try { serverRecognition.start(initial); } catch (e) { callListen(); }
    } else callListen();
  }

  // ---------- speech recognition ----------
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var recognition = null;
  var recActive = false;      // recognition currently running
  var pttRecording = false;   // push-to-talk session active
  var finalTranscript = '';
  // Lowest confidence Chrome gave the finalised words (0 = not reported).
  // Background TV / music / other voices come back with low confidence.
  var finalConfidence = 0;
  var MIN_CONFIDENCE = 0.4;
  var callRetry = 0;
  // The visitor's turn ends only after this much silence. Recognition runs in
  // continuous mode, so short pauses mid-sentence (to think or breathe) no
  // longer cut them off and send half a sentence.
  var TURN_SILENCE_MS = 800;
  var silenceTimer = 0;
  // Always listen in English: following the browser's UI language (e.g. Urdu)
  // turned spoken English into nonsense. ?voiceLang=en-IN etc. overrides it.
  var nav = navigator.language || '';
  var VOICE_LANG = params.get('voiceLang') || (/^en\b/i.test(nav) ? nav : 'en-US');

  var nativeRecognition = SR ? new SR() : null;
  var serverRecognition = CAN_RECORD ? new GeminiRecognizer() : null;
  recognition = nativeRecognition || serverRecognition;
  if (serverRecognition) {
    serverRecognition.onspeechstart = function () { if (callMode) setCallStatus('Listening…'); };
    serverRecognition.onspeechend = function () {
      if (callMode) { setCallStatus('One moment…'); setAvatarState(null); }
      else setCaption('One moment');
    };
  }
  if (recognition) {
    recognition.lang = VOICE_LANG;
    recognition.maxAlternatives = 1;
    recognition.interimResults = true;
    recognition.continuous = true; // we end the turn ourselves after TURN_SILENCE_MS

    recognition.onstart = function () {
      console.log('[voice] listening, lang', recognition.lang);
      recActive = true;
      // The contact form opened while the mic was starting: stop it again.
      if (callMode && contactOpen()) { callState = 'form'; try { recognition.abort(); } catch (e) {} return; }
      finalTranscript = '';
      finalConfidence = 0;
      if (callMode) {
        callState = 'listening';
        setAvatarState('listening');
        setCallStatus('Listening…');
        if (elCallLive) elCallLive.textContent = '';
      } else {
        pttRecording = true;
        elMic.classList.add('pb-recording');
        setAvatarState('listening');
        setCaption('Listening');
      }
    };

    recognition.onresult = function (e) {
      // Continuous mode keeps every phrase of the turn in e.results; rebuild
      // the whole transcript each time so nothing is duplicated or dropped.
      var interim = '';
      finalTranscript = '';
      finalConfidence = 0;
      for (var i = 0; i < e.results.length; i++) {
        var t = e.results[i][0].transcript;
        if (e.results[i].isFinal) {
          finalTranscript += (finalTranscript ? ' ' : '') + t.trim();
          var c = e.results[i][0].confidence;
          if (c > 0) finalConfidence = finalConfidence ? Math.min(finalConfidence, c) : c;
        } else interim += t;
      }
      // Still talking: push the end of the turn back.
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(function () {
        if (recActive) { try { recognition.stop(); } catch (x) {} } // stop() still delivers the final result
      }, TURN_SILENCE_MS);
      var shown = (finalTranscript + ' ' + interim).trim();
      console.log('[voice] heard:', shown, finalTranscript && !interim ? '(final, confidence ' + finalConfidence.toFixed(2) + ')' : '(guess)');
      if (callMode) {
        if (elCallLive) elCallLive.textContent = shown;
      } else {
        elText.value = shown;
        autosize();
      }
    };

    // Every recognition failure is shown on screen (and logged) - silent
    // failures just looked like "it isn't listening".
    recognition.onerror = function (e) {
      console.warn('[voice] recognition error:', e.error, e.message || '', '| lang', recognition.lang);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        showError('Microphone permission is blocked. Click the lock icon in the address bar and allow the microphone.');
        if (callMode) exitCall();
      } else if (e.error === 'audio-capture') {
        showError('No microphone found. Check that a mic is connected and selected in your system sound settings.');
        if (callMode) exitCall();
      } else if (e.error === 'language-not-supported' && recognition.lang !== 'en-US') {
        recognition.lang = 'en-US';
        showError('Voice language not supported, switched to US English. Please try again.');
      } else if (e.error === 'network') {
        if (callMode) setCallStatus('Cannot reach the voice service, retrying…');
        else showError('Voice typing needs an internet connection (Chrome sends audio to Google). Please try again.');
      } else if (e.error === 'no-speech') {
        if (callMode) setCallStatus("I can't hear you - check your microphone. Listening…");
        else showError("I didn't hear anything. Check that your microphone is on and not muted.");
      }
    };

    recognition.onend = function () {
      recActive = false;
      clearTimeout(silenceTimer);
      if (callMode) {
        if (callState !== 'listening') return; // we stopped it on purpose
        var text = finalTranscript.trim();
        if (text && isUnclear()) {
          // Probably background noise: don't send it, just ask again.
          callRetry = 0;
          if (elCallLive) elCallLive.textContent = '';
          callState = 'speaking';
          setCallStatus("Sorry, I didn't catch that");
          speak("Sorry, I didn't catch that. Could you say it again?", function () {
            if (callMode) { setCallStatus('Listening…'); callListen(); }
          });
        } else if (text) {
          callRetry = 0;
          handleCallTurn(text);
        } else if (++callRetry < 8) {
          setTimeout(callListen, 250);
        } else {
          setCallStatus('Still there? Tap the mic circle or say something.');
          callRetry = 0;
          setTimeout(callListen, 400);
        }
      } else {
        pttRecording = false;
        elMic.classList.remove('pb-recording');
        setAvatarState(null);
        if (elCaption.textContent === 'Listening' || elCaption.textContent === 'One moment') setCaption('');
        var t = elText.value.trim();
        if (t && isUnclear()) {
          // Leave it in the box so the visitor can fix it and press send.
          showError("I didn't catch that clearly. Please check the text, then press send.");
          elText.focus();
        } else if (t) { lastInputVoice = true; submit(t); }
      }
    };

    function isUnclear() {
      return finalConfidence > 0 && finalConfidence < MIN_CONFIDENCE;
    }

    elMic.addEventListener('click', function () {
      if (callMode) return;
      if (pttRecording) { try { recognition.stop(); } catch (e) {} return; }
      stopSpeaking();
      try { recognition.start(); } catch (e) {}
    });
  } else {
    elMic.hidden = true;
    elCall.hidden = true;
  }

  // ---------- voice call mode ----------
  function callListen() {
    if (!callMode) return;
    if (recActive) return;
    if (contactOpen()) return; // the visitor is typing their details
    if (typingInCall()) { callState = 'typing'; setCallStatus('Type your message below'); return; }
    callState = 'listening';
    try {
      recognition.start();
    } catch (e) {
      setTimeout(function () { if (callMode && !recActive) { try { recognition.start(); } catch (x) {} } }, 300);
    }
  }

  async function handleCallTurn(text, contactForm) {
    callState = 'processing';
    setAvatarState(null);
    setCallStatus('Thinking…');
    if (elCallLive) elCallLive.textContent = contactForm ? '' : text;
    addMessage('user', text);

    var reply = await sendToServer(text, contactForm);
    if (!callMode) return;

    if (reply == null) {
      setCallStatus('Sorry, I missed that. Listening again…');
      setTimeout(callListen, 500);
      return;
    }
    addBotMessages(reply);
    if (elCallLive) elCallLive.textContent = '';
    callState = 'speaking';
    setCallStatus('Speaking…');
    // Asked for contact details: show the form while it speaks, and don't
    // switch the mic back on until the form is sent or closed.
    if (askContact) setTimeout(openContactForm, 600);
    speak(forSpeech(reply), function () {
      if (!callMode) return;
      if (contactOpen()) { callState = 'form'; setCallStatus('Type your details in the form'); return; }
      setCallStatus('Listening…');
      callListen();
    });
  }

  function enterCall() {
    if (!recognition) { showError('Voice calls need Chrome or Edge.'); return; }
    if (callMode) return;
    callMode = true;
    callRetry = 0;
    elRoot.classList.add('pb-call');
    elCallUi.hidden = false;
    elCall.classList.add('pb-active');
    if (pttRecording) { try { recognition.stop(); } catch (e) {} }
    stopSpeaking();
    setCallStatus('Connecting…');
    // Short spoken cue, then start listening (user tapped, so audio is allowed).
    if (synth) { try { synth.resume(); } catch (e) {} }
    speak("You're connected. How can I help?", function () {
      if (callMode) { setCallStatus('Listening…'); callListen(); }
    });
  }

  function exitCall() {
    if (!callMode) return;
    callMode = false;
    callState = 'off';
    elRoot.classList.remove('pb-call');
    elCallUi.hidden = true;
    elCall.classList.remove('pb-active');
    setAvatarState(null);
    setCaption('');
    stopSpeaking();
    try { recognition.abort(); } catch (e) {}
    closeMic();
  }

  elCall.addEventListener('click', function () { callMode ? exitCall() : enterCall(); });
  elCallEnd.addEventListener('click', exitCall);
  elCallMute.addEventListener('click', function () { setMuted(!muted); });

  // Tap the avatar to interrupt the assistant while it's speaking in a call.
  elAvatar.addEventListener('click', function () {
    if (callMode && callState === 'speaking') {
      stopSpeaking();
      setCallStatus('Listening…');
      callListen();
    }
  });

  // ---------- mute ----------
  function setMuted(v) {
    muted = v;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) {}
    document.body.classList.toggle('pb-muted', muted);
    if (elCallMute) elCallMute.classList.toggle('pb-on', muted);
    if (muted && speechLive) {
      stopSpeaking();
      // Muted mid-reply in a call: carry on listening instead of waiting forever.
      if (callMode && callState === 'speaking' && !contactOpen()) { setCallStatus('Listening…'); callListen(); }
    }
  }
  elMute.addEventListener('click', function () { setMuted(!muted); });

  // ---------- close ----------
  elClose.addEventListener('click', function () {
    exitCall();
    stopSpeaking();
    if (window.parent !== window && PARENT_ORIGIN) {
      window.parent.postMessage({ type: 'sireprinting:close' }, PARENT_ORIGIN);
    }
  });

  // ---------- lead / callback form ----------
  function openLeadForm() {
    exitCall();
    elLeadForm.hidden = false;
    elLeadDone.hidden = true;
    elLeadErr.hidden = true;
    elLeadSubmit.disabled = false;
    elLead.hidden = false;
    var nameInput = elLeadForm.elements.name;
    setTimeout(function () { try { nameInput.focus(); } catch (e) {} }, 50);
  }
  function closeLeadForm() { elLead.hidden = true; }

  elQuote.addEventListener('click', openLeadForm);
  elLeadX.addEventListener('click', closeLeadForm);
  elLead.addEventListener('click', function (e) { if (e.target === elLead) closeLeadForm(); });

  elLeadForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    elLeadErr.hidden = true;
    var f = elLeadForm.elements;
    var name = (f.name.value || '').trim();
    var email = (f.email.value || '').trim();
    var phone = (f.phone.value || '').trim();
    var message = (f.message.value || '').trim();

    if (name.length < 2) { showLeadError('Please enter your name.'); return; }
    if (!email && !phone) { showLeadError('Please add an email or a phone number.'); return; }

    elLeadSubmit.disabled = true;
    elLeadSubmit.textContent = 'Sending…';
    try {
      var res = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name, email: email, phone: phone, message: message,
          conversationId: conversationId,
          siteId: SITE_ID,
          siteOrigin: PARENT_ORIGIN || undefined,
        }),
      });
      var data = await res.json();
      if (!res.ok) { showLeadError(data.error || 'Could not send. Please try again.'); return; }
      elLeadForm.hidden = true;
      elLeadDone.hidden = false;
      addMessage('bot', "Thanks " + name + "! Your request is in — a " + COMPANY_NAME + " rep will contact you soon.");
      setTimeout(closeLeadForm, 2600);
      elLeadForm.reset();
    } catch (err) {
      showLeadError('Network error. Please try again.');
    } finally {
      elLeadSubmit.disabled = false;
      elLeadSubmit.textContent = 'Send request';
    }
  });
  function showLeadError(msg) { elLeadErr.textContent = msg; elLeadErr.hidden = false; }

  // ---------- contact details form (voice chats) ----------
  // Speech recognition often gets names, emails and phone numbers wrong, so
  // when the assistant asks for them in a voice chat the visitor types them.
  var lastInputVoice = false; // the last message was spoken with the mic button
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var contactSkipped = false; // skipped once: never pop the form up again in this chat
  var sendSkippedFlag = false; // tell the server with the next message
  function contactOpen() { return !elContact.hidden; }
  function openContactForm() {
    if (contactOpen() || !elLead.hidden || contactSkipped) return;
    if (document.activeElement === elText) elText.blur();
    // Don't let the mic pick up typing or the room while the form is open.
    if (callMode) { callState = 'form'; setCallStatus('Type your details in the form'); }
    if (recActive) { try { recognition.abort(); } catch (e) {} }
    elContactErr.hidden = true;
    elContactSubmit.disabled = false;
    elContact.hidden = false;
    var first = elContactForm.elements.name.value ? elContactForm.elements.email : elContactForm.elements.name;
    setTimeout(function () { try { first.focus(); } catch (e) {} }, 50);
  }
  // Skip (or X): say so in the chat like a quick reply, so the assistant answers
  // kindly (no pressure, they can type it below any time) and moves on.
  function skipContactForm() {
    if (!contactOpen()) return;
    elContact.hidden = true;
    contactSkipped = true;
    sendSkippedFlag = true;
    var text = "I'd rather not share my details right now.";
    if (callMode) { stopSpeaking(); handleCallTurn(text); }
    else submit(text);
  }
  $('pb-contact-x').addEventListener('click', skipContactForm);
  $('pb-contact-skip').addEventListener('click', skipContactForm);
  // Clicking outside the form does nothing: it used to close it, and visitors
  // were left not knowing where to type.

  elContactForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = elContactForm.elements;
    var name = (f.name.value || '').trim();
    var email = (f.email.value || '').trim();
    var phone = (f.phone.value || '').trim();
    elContactErr.hidden = true;
    if (!email && !phone) return showContactError('Please add your email (or at least a phone number).');
    if (email && !EMAIL_RE.test(email)) return showContactError('That email address does not look right.');

    // Sent as the visitor's own message, so the chat reads naturally and the
    // assistant carries on from here.
    var parts = [];
    if (name) parts.push('My name is ' + name);
    if (email) parts.push('my email is ' + email);
    if (phone) parts.push('my phone number is ' + phone);
    var text = parts.join(', ') + '.';
    text = text.charAt(0).toUpperCase() + text.slice(1);
    var details = { name: name, email: email, phone: phone };

    elContact.hidden = true;
    if (callMode) {
      stopSpeaking();
      handleCallTurn(text, details);
    } else {
      submit(text, details);
    }
  });
  function showContactError(msg) { elContactErr.textContent = msg; elContactErr.hidden = false; }

  // ---------- text input ----------
  function autosize() {
    elText.style.height = '40px';
    var h = Math.max(40, Math.min(elText.scrollHeight, 104));
    elText.style.height = h + 'px';
    elText.style.overflowY = elText.scrollHeight > 104 ? 'auto' : 'hidden';
    elSend.disabled = sending || !elText.value.trim();
  }
  elText.addEventListener('input', autosize);
  elText.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); elForm.requestSubmit(); }
  });
  elForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = elText.value.trim();
    if (!text) return;
    if (callMode) {
      // Typed during a call: the assistant answers out loud and keeps listening.
      elText.value = '';
      autosize();
      if (callState === 'processing') return;
      stopSpeaking();
      handleCallTurn(text);
      return;
    }
    submit(text);
  });

  // In a call, typing pauses the mic (so it doesn't hear the keyboard or the
  // room); it listens again when they leave the box without sending.
  function typingInCall() { return callMode && document.activeElement === elText; }
  elText.addEventListener('focus', function () {
    if (!callMode) return;
    if (recActive || callState === 'listening') {
      callState = 'typing';
      try { recognition.abort(); } catch (x) {}
    }
    if (callState !== 'speaking' && callState !== 'processing') setCallStatus('Type your message below');
  });
  elText.addEventListener('blur', function () {
    setTimeout(function () {
      if (!callMode || document.activeElement === elText || contactOpen()) return;
      if (callState === 'typing' || callState === 'form') { setCallStatus('Listening…'); callListen(); }
    }, 200);
  });

  // ---------- server call ----------
  // Returns the reply string, or null on failure.
  // Set by every reply: the assistant just asked for name / email / phone.
  var askContact = false;
  async function sendToServer(text, contactForm) {
    askContact = false;
    try {
      var res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: conversationId,
          visitorKey: VISITOR_KEY || undefined,
          message: text,
          siteId: SITE_ID,
          siteOrigin: PARENT_ORIGIN || undefined,
          language: navigator.language,
          pageUrl: PAGE_URL || undefined,
          contactForm: contactForm || undefined,
          contactSkipped: sendSkippedFlag || undefined,
        }),
      });
      var data = await res.json();
      // The server can refuse with a message for the visitor (e.g. the chat
      // length limit) - show/speak it as the agent's reply rather than an error.
      if (!res.ok && data.reply) return data.reply;
      if (!res.ok) {
        showError(data.error || 'Something went wrong. Please try again.');
        return null;
      }
      if (data.conversationId) {
        conversationId = data.conversationId;
      }
      if (data.showLeadForm) setTimeout(openLeadForm, 400);
      askContact = !!data.askContact;
      sendSkippedFlag = false;
      return data.reply || '';
    } catch (err) {
      showError('Cannot reach the assistant. Check your connection and try again.');
      return null;
    }
  }

  // Text / push-to-talk submit
  async function submit(text, contactForm) {
    if (sending) return;
    sending = true;
    var byVoice = !contactForm && lastInputVoice;
    lastInputVoice = false;
    stopSpeaking();
    addMessage('user', text);
    elText.value = '';
    autosize();
    elSend.disabled = true;
    showTyping();

    var reply = await sendToServer(text, contactForm);
    hideTyping();
    if (reply != null) {
      tellParent({ type: 'sireprinting:bot', text: reply });
      speak(forSpeech(reply));
      if (askContact && byVoice) setTimeout(openContactForm, 600);
      await addBotMessages(reply);
    }
    sending = false;
    autosize();
  }

  // ---------- boot ----------
  function maybeSpeakGreeting() {
    if (!chatStarted || !chatOpen) return;
    if (synth) { try { synth.resume(); } catch (x) {} }
    if (!sessionStorage.getItem('sireprinting:greeted')) {
      sessionStorage.setItem('sireprinting:greeted', '1');
      speak(forSpeech(GREETING));
    }
  }
  function startChat() {
    if (chatStarted) return;
    chatStarted = true;
    addBotMessages(GREETING);
    tellParent({ type: 'sireprinting:teaser', text: teaserText() });
    autosize();
    maybeSpeakGreeting();
  }

  // Ask the server whether this visitor has a recent chat to continue.
  async function resume() {
    if (!VISITOR_KEY) return null;
    try {
      var res = await fetch('/api/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteId: SITE_ID, visitorKey: VISITOR_KEY }),
      });
      return res.ok ? await res.json() : null;
    } catch (e) {
      return null;
    }
  }

  // Show the earlier messages (instantly, no typing pauses or voice) so what the
  // visitor sees matches what the assistant remembers.
  function showHistory(data) {
    conversationId = data.conversationId;
    chatStarted = true;
    var note = document.createElement('div');
    note.className = 'pb-note';
    note.innerHTML = 'Continuing your earlier chat · <button type="button">Start a new chat</button>';
    elMessages.appendChild(note);
    data.messages.forEach(function (m) {
      if (m.role === 'user') addMessage('user', m.content);
      else splitBubbles(m.content).forEach(function (line) { addMessage('bot', line); });
    });
    note.querySelector('button').addEventListener('click', function () {
      stopSpeaking();
      conversationId = null; // the server links the new chat to this one
      elMessages.innerHTML = '';
      chatStarted = false;
      if (!params.get('greeting')) GREETING = greetingFor(data.visitorName || '');
      startChat();
    });
    scrollDown();
    autosize();
    tellParent({ type: 'sireprinting:teaser', text: 'Welcome back' + (data.visitorName ? ', ' + data.visitorName : '') + '! Want to pick up where we left off?' });
  }

  window.addEventListener('message', function (e) {
    if (PARENT_ORIGIN && e.origin !== PARENT_ORIGIN) return;
    if (e.data && e.data.type === 'sireprinting:opened') { chatOpen = true; maybeSpeakGreeting(); }
    if (e.data && e.data.type === 'sireprinting:closed') { chatOpen = false; exitCall(); stopSpeaking(); }
  });

  // Load this website's branding, then greet. No form up front: the agent asks
  // for the visitor's details in the chat.
  loadSite().then(function (ok) {
    createHead();
    if (ok === false) {
      addMessage('bot', 'This chat is not set up yet. Please contact the website owner.');
      elText.disabled = true;
      elSend.disabled = true;
      elMic.hidden = true;
      elCall.hidden = true;
      return;
    }
    applyBranding();
    resume().then(function (r) {
      if (r && r.conversationId && r.messages && r.messages.length) {
        showHistory(r);
        return;
      }
      RETURNING = !!(r && r.returning);
      if (!params.get('greeting')) GREETING = greetingFor((r && r.visitorName) || '');
      startChat();
    });
  });

  autosize();
  requestAnimationFrame(autosize);
  window.addEventListener('load', autosize);
})();
