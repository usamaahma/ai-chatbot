/*!
 * Sire Printing chatbot - embeddable widget loader.
 *
 * Usage on any website - paste before </body> (the admin panel gives each
 * registered company its own snippet):
 *   <script src="https://bot.sireprinting.co.uk/widget.js" data-id="soapboxeswholesale" async></script>
 *
 * Optional: data-position="bl" (bottom-left), and data-title / data-accent /
 * data-greeting to override the company's saved branding.
 * data-sireprinting-id is still accepted in place of data-id.
 */
(function () {
  if (window.__sirePrintingWidgetLoaded) return;
  window.__sirePrintingWidgetLoaded = true;

  var currentScript =
    document.currentScript ||
    (function () {
      var s = document.getElementsByTagName('script');
      return s[s.length - 1];
    })();

  // Base URL of the Sire Printing chatbot server (the folder this script lives in).
  var BASE = new URL('.', currentScript.src).href.replace(/\/+$/, '');
  var SERVER_ORIGIN = new URL(BASE).origin;

  var attr = function (n) { return currentScript.getAttribute(n) || ''; };
  var cfg = {
    siteId: attr('data-id') || attr('data-sireprinting-id') || 'default',
    title: attr('data-title'), // empty = use the company's saved name
    accent: attr('data-accent') || '#4f46e5', // replaced by the company's color below unless set
    accentFixed: !!attr('data-accent'),
    position: currentScript.getAttribute('data-position') || 'br', // br | bl
    greeting: currentScript.getAttribute('data-greeting') || '',
  };

  var host = document.createElement('div');
  host.id = 'sireprinting-widget-host';
  host.style.cssText = 'all: initial;';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var side = cfg.position === 'bl' ? 'left' : 'right';

  var style = document.createElement('style');
  style.textContent = [
    ':host, * { box-sizing: border-box; }',
    '.pb-launcher {',
    '  position: fixed; bottom: 20px; ' + side + ': 20px; z-index: 2147483000;',
    '  width: 60px; height: 60px; border-radius: 50%; border: 0; cursor: pointer;',
    '  background: ' + cfg.accent + '; color: #fff; box-shadow: 0 6px 24px rgba(0,0,0,.25);',
    '  display: flex; align-items: center; justify-content: center;',
    '  transition: transform .15s ease; font-family: system-ui, sans-serif;',
    '}',
    '.pb-launcher:hover { transform: scale(1.06); }',
    '.pb-launcher svg { width: 28px; height: 28px; }',
    '.pb-frame-wrap {',
    '  position: fixed; bottom: 92px; ' + side + ': 20px; z-index: 2147483000;',
    '  width: 384px; height: 620px; max-height: calc(100vh - 112px);',
    '  border-radius: 16px; overflow: hidden; box-shadow: 0 12px 48px rgba(0,0,0,.3);',
    '  opacity: 0; transform: translateY(12px) scale(.98); pointer-events: none;',
    '  transition: opacity .18s ease, transform .18s ease; background: #fff;',
    '}',
    '.pb-frame-wrap.pb-open { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }',
    '.pb-frame-wrap iframe { width: 100%; height: 100%; border: 0; display: block; }',
    // Unread badge on the chat button
    '.pb-badge {',
    '  position: absolute; top: -3px; right: -3px; min-width: 22px; height: 22px; padding: 0 6px;',
    '  border-radius: 11px; background: #ef4444; color: #fff; border: 2px solid #fff;',
    '  font: 700 12px/18px system-ui, sans-serif; text-align: center; display: none;',
    '}',
    '.pb-badge.pb-show { display: block; }',
    '.pb-launcher.pb-wiggle { animation: pb-wiggle .9s ease; }',
    '@keyframes pb-wiggle { 0%,100% { transform: none; } 20% { transform: rotate(-12deg) scale(1.08); } 40% { transform: rotate(10deg) scale(1.08); } 60% { transform: rotate(-6deg); } 80% { transform: rotate(4deg); } }',
    // Message popup above the closed chat button
    '.pb-teaser {',
    '  position: fixed; bottom: 92px; ' + side + ': 20px; z-index: 2147483000;',
    '  width: 300px; max-width: calc(100vw - 40px); padding: 12px 34px 12px 12px;',
    '  display: flex; gap: 10px; align-items: flex-start; cursor: pointer; text-align: left;',
    '  background: #fff; color: #0f172a; border-radius: 14px; box-shadow: 0 10px 36px rgba(0,0,0,.22);',
    '  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;',
    '  opacity: 0; transform: translateY(10px) scale(.97); pointer-events: none;',
    '  transition: opacity .22s ease, transform .22s ease;',
    '}',
    '.pb-teaser.pb-show { opacity: 1; transform: none; pointer-events: auto; }',
    '.pb-teaser:after { content: ""; position: absolute; bottom: -6px; ' + side + ': 24px; width: 12px; height: 12px; background: #fff; transform: rotate(45deg); }',
    '.pb-teaser-img { width: 42px; height: 42px; border-radius: 50%; object-fit: cover; flex: none; background: #e2e8f0; }',
    '.pb-teaser-body { min-width: 0; }',
    '.pb-teaser-name { font-weight: 700; font-size: 13px; margin-bottom: 2px; display: flex; align-items: center; gap: 6px; }',
    '.pb-teaser-dot { width: 8px; height: 8px; border-radius: 50%; background: #22c55e; flex: none; }',
    '.pb-teaser-text { color: #334155; overflow-wrap: anywhere; }',
    '.pb-teaser-cta { display: inline-block; margin-top: 8px; padding: 6px 14px; border-radius: 999px; color: #fff; background: ' + cfg.accent + '; font-weight: 600; font-size: 13px; }',
    '.pb-teaser-close { position: absolute; top: 4px; right: 4px; width: 26px; height: 26px; border: 0; background: transparent; color: #94a3b8; font-size: 20px; line-height: 1; cursor: pointer; border-radius: 50%; }',
    '.pb-teaser-close:hover { background: #f1f5f9; color: #475569; }',
    '@media (prefers-reduced-motion: reduce) { .pb-launcher.pb-wiggle { animation: none; } .pb-teaser { transition: none; } }',
    '@media (max-width: 480px) {',
    '  .pb-teaser { bottom: 88px; }',
    '  .pb-frame-wrap { inset: 0; width: 100%; height: 100%; max-height: 100%; border-radius: 0; bottom: 0; }',
    '  .pb-frame-wrap.pb-open ~ .pb-launcher { display: none; }',
    '}',
  ].join('\n');

  var wrap = document.createElement('div');
  wrap.className = 'pb-frame-wrap';

  var iframe = document.createElement('iframe');
  iframe.title = cfg.title || 'Chat';
  iframe.allow = 'microphone; autoplay';
  // Random visitor ID kept on the customer's own site (first-party storage, so
  // browsers don't wipe it like they do storage inside third-party iframes).
  // Lets a returning visitor continue their chat. Carries no personal data.
  var visitorKey = '';
  try {
    visitorKey = localStorage.getItem('sp_vid') || '';
    if (!/^[A-Za-z0-9-]{8,64}$/.test(visitorKey)) {
      visitorKey = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
      localStorage.setItem('sp_vid', visitorKey);
    }
  } catch (e) {}

  var params = new URLSearchParams({
    siteId: cfg.siteId,
    parentOrigin: window.location.origin,
    // page the visitor is on, so the agent knows which product they're browsing
    pageUrl: (window.location.origin + window.location.pathname).slice(0, 500),
  });
  // Only explicit overrides go on the URL; otherwise the chat uses the company's branding.
  if (cfg.title) params.set('title', cfg.title);
  if (cfg.accentFixed) params.set('accent', cfg.accent);
  if (cfg.greeting) params.set('greeting', cfg.greeting);
  if (visitorKey) params.set('vk', visitorKey);
  iframe.src = BASE + '/chat?' + params.toString();
  wrap.appendChild(iframe);

  var launcher = document.createElement('button');
  launcher.className = 'pb-launcher';
  launcher.setAttribute('aria-label', 'Open chat');
  var ICON_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  launcher.innerHTML = '<span class="pb-icon" style="display:flex">' + ICON_CHAT + '</span><span class="pb-badge" aria-hidden="true"></span>';
  var launcherIcon = launcher.querySelector('.pb-icon');
  var badge = launcher.querySelector('.pb-badge');

  // Message popup shown above the button while the chat is closed.
  var teaser = document.createElement('div');
  teaser.className = 'pb-teaser';
  teaser.setAttribute('role', 'button');
  teaser.tabIndex = 0;
  teaser.innerHTML =
    '<button type="button" class="pb-teaser-close" aria-label="Dismiss message">&times;</button>' +
    '<img class="pb-teaser-img" alt="">' +
    '<div class="pb-teaser-body">' +
    '<div class="pb-teaser-name"><span class="pb-teaser-dot"></span><span class="pb-teaser-who">Online now</span></div>' +
    '<div class="pb-teaser-text" aria-live="polite"></div>' +
    '<span class="pb-teaser-cta">Chat now</span>' +
    '</div>';
  var teaserImg = teaser.querySelector('.pb-teaser-img');
  var teaserWho = teaser.querySelector('.pb-teaser-who');
  var teaserText = teaser.querySelector('.pb-teaser-text');
  var teaserCta = teaser.querySelector('.pb-teaser-cta');
  teaserImg.src = BASE + '/avatar-csr.jpg';

  var open = false;
  function setOpen(next) {
    open = next;
    wrap.classList.toggle('pb-open', open);
    launcher.setAttribute('aria-label', open ? 'Close chat' : 'Open chat');
    launcherIcon.innerHTML = open ? ICON_CLOSE : ICON_CHAT;
    if (open) {
      hideTeaser();
      setUnread(0);
      try {
        iframe.contentWindow.postMessage({ type: 'sireprinting:opened' }, SERVER_ORIGIN);
      } catch (e) {}
    } else {
      // Stop the voice / call when the visitor closes the chat.
      try {
        iframe.contentWindow.postMessage({ type: 'sireprinting:closed' }, SERVER_ORIGIN);
      } catch (e) {}
    }
  }

  launcher.addEventListener('click', function () {
    setOpen(!open);
  });

  // ---- unread badge + message popup ----
  var unread = 0;
  var teaserTimer = null;
  var DISMISS_KEY = 'sp_teaser_dismissed';
  function setUnread(n) {
    unread = n;
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.classList.toggle('pb-show', n > 0);
    launcher.setAttribute('aria-label', open ? 'Close chat' : n > 0 ? 'Open chat, ' + n + ' new message' + (n > 1 ? 's' : '') : 'Open chat');
  }
  function dismissedCount() {
    try { return Number(sessionStorage.getItem(DISMISS_KEY)) || 0; } catch (e) { return 0; }
  }
  function showTeaser(text, delayMs) {
    clearTimeout(teaserTimer);
    teaserTimer = setTimeout(function () {
      if (open || disabled || !text) return;
      teaserText.textContent = text.length > 170 ? text.slice(0, 167).trim() + '...' : text;
      teaser.classList.add('pb-show');
      launcher.classList.remove('pb-wiggle');
      void launcher.offsetWidth; // restart the animation
      launcher.classList.add('pb-wiggle');
    }, delayMs || 0);
  }
  function hideTeaser() {
    clearTimeout(teaserTimer);
    teaser.classList.remove('pb-show');
  }
  // The last line of a reply is usually the question for the visitor.
  function lastLine(text) {
    var lines = String(text || '').split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
    return lines[lines.length - 1] || '';
  }

  teaser.addEventListener('click', function () { setOpen(true); });
  teaser.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); }
  });
  teaser.querySelector('.pb-teaser-close').addEventListener('click', function (e) {
    e.stopPropagation();
    hideTeaser();
    try { sessionStorage.setItem(DISMISS_KEY, String(dismissedCount() + 1)); } catch (x) {}
  });

  window.addEventListener('message', function (event) {
    if (event.origin !== SERVER_ORIGIN) return;
    var data = event.data || {};
    if (data.type === 'sireprinting:close') setOpen(false);
    if (open || typeof data.text !== 'string') return;
    if (data.type === 'sireprinting:teaser') {
      // The greeting for this page. A visitor who closed the popup twice this
      // visit only gets the badge from then on.
      setUnread(Math.max(unread, 1));
      if (dismissedCount() < 2) showTeaser(data.text, 2500);
    } else if (data.type === 'sireprinting:bot') {
      // A reply arrived after the visitor closed the chat.
      setUnread(unread + 1);
      showTeaser(lastLine(data.text), 0);
    }
  });

  root.appendChild(style);
  root.appendChild(wrap);
  root.appendChild(teaser);
  root.appendChild(launcher);

  // The company's saved color and name for the chat button.
  fetch(BASE + '/api/site/' + encodeURIComponent(cfg.siteId))
    .then(function (r) {
      // Paused or deleted in the admin panel: take the chat button off the page.
      if (r.status === 404) { disabled = true; host.remove(); return null; }
      return r.ok ? r.json() : null;
    })
    .then(function (c) {
      if (!c) return;
      if (!cfg.accentFixed && c.accentColor) {
        launcher.style.background = c.accentColor;
        teaserCta.style.background = c.accentColor;
      }
      if (c.chatbotName) teaserWho.textContent = c.chatbotName;
      if (c.avatar && c.avatar.url) teaserImg.src = /^https?:/.test(c.avatar.url) ? c.avatar.url : BASE + c.avatar.url;
      if (!cfg.title && c.companyName) iframe.title = c.companyName + ' chat';
    })
    .catch(function () {});

  var disabled = false;
  function mount() {
    if (!disabled) document.body.appendChild(host);
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);

  window.SirePrinting = {
    open: function () {
      setOpen(true);
    },
    close: function () {
      setOpen(false);
    },
    toggle: function () {
      setOpen(!open);
    },
  };
})();
