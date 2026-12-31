 

 
function tsnAlive(){try{return !!chrome.runtime?.id;}catch(_){return false;}}
function tsnSafe(fn){if(!tsnAlive())return;try{fn();}catch(_){}}
const TSN_FONT_URL_400=(()=>{try{return chrome.runtime.getURL('fonts/genjyuu-gothic-x-400.woff2');}catch(_){return '';}})();
const TSN_FONT_URL_700=(()=>{try{return chrome.runtime.getURL('fonts/genjyuu-gothic-x-700.woff2');}catch(_){return '';}})();
const TSN_LINESEED_URLS=(()=>{const o={};try{for(const v of ['tw','jp','kr','en','tw-punct'])for(const w of [400,700])o[v+w]=chrome.runtime.getURL(`fonts/line-seed-${v}-${w}.woff2`);}catch(_){}return o;})();

const translationStyles = `
  .translated-message {
    position: relative;
    display: inline;
    cursor: pointer;
    transition: background-color 0.2s ease;
  }
  
  .translated-message:hover {
    background-color: rgba(255, 255, 255, 0.1);
    border-radius: 4px;
  }
  
  .original-text-tooltip {
    position: fixed;
    background: rgba(0, 0, 0, 0.95);
    color: white;
    padding: 8px 12px;
    border-radius: 6px;
    font-size: 12px;
    max-width: 300px;
    word-wrap: break-word;
    white-space: normal;
    z-index: 999999;
    opacity: 1;
    visibility: visible;
    transition: opacity 0.15s ease, visibility 0.15s ease;
    pointer-events: auto;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
    border: 1px solid rgba(255, 255, 255, 0.2);
    font-family: inherit;
  }
  
  .original-text-tooltip::after {
    content: '';
    position: absolute;
    bottom: 100%;
    left: 50%;
    transform: translateX(-50%);
    border: 5px solid transparent;
    border-bottom-color: rgba(0, 0, 0, 0.95);
  }

  p[data-a-target="stream-title"][data-tsn-translated="1"],
  [data-a-target="about-panel"] p[data-tsn-translated="1"] {
    white-space: normal;
    line-height: 1.35;
  }

  .translated-message[data-tsn-display-style="inline"]::after {
    content: " | " attr(data-tsn-translation);
    color: #bf94ff;
  }
  .tsn-bilingual-translation {
    display: block;
    opacity: 0.88;
    margin-top: 2px;
  }

  .tsn-user-toast {
    position: fixed;
    left: 50%;
    bottom: 22px;
    transform: translateX(-50%);
    background: rgba(0, 0, 0, 0.85);
    color: #fff;
    padding: 10px 14px;
    border-radius: 10px;
    font-size: 13px;
    line-height: 1.3;
    z-index: 9999999;
    max-width: 86vw;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
    opacity: 1;
    pointer-events: none;
    white-space: pre-line;
  }

  .tsn-user-toast strong {
    font-weight: 700;
  }
`;

 
const styleSheet = document.createElement('style');
styleSheet.id = 'chat-translator-styles';
styleSheet.textContent = translationStyles;

function getFallbackToastText() {
  const lang = String(navigator?.language || '').toLowerCase();
  const isZhTw = lang.includes('zh-tw') || lang.includes('zh-hant') || lang.includes('zh-hk') || lang.includes('zh-mo');
  const isZhCn = lang.includes('zh-cn') || lang.includes('zh-hans') || lang.includes('zh-sg');

  if (isZhTw) return '翻譯服務提供商 翻譯服務暫時無法使用，已切換至 Google 翻譯。';
  if (isZhCn) return '翻译服务提供商 翻译服务暂时无法使用，已切换至 Google 翻译。';
  if (lang.startsWith('ja')) return '翻訳サービス提供者：翻訳サービスを一時的に利用できません。Google 翻訳に切り替えました。';
  if (lang.startsWith('ko')) return '번역 서비스 제공업체: 번역 서비스가 일시적으로 사용할 수 없습니다. Google 번역으로 전환했습니다.';

  return 'Translation service provider: Translation service is temporarily unavailable. Switched to Google Translate.';
}

function showUserToast(message, durationMs = 5000) {
  try {
    const existing = document.getElementById('tsn-user-toast');
    if (existing) {
      existing.textContent = message;
      existing.style.display = 'block';
      clearTimeout(existing._tsnToastTimer);
    } else {
      const toast = document.createElement('div');
      toast.id = 'tsn-user-toast';
      toast.className = 'tsn-user-toast';
      toast.textContent = message;
      document.body.appendChild(toast);
      toast._tsnToastTimer = null;
      return setTimeout(() => {
        toast.style.display = 'none';
      }, durationMs);
    }

    const node = document.getElementById('tsn-user-toast');
    if (node) {
      node._tsnToastTimer = setTimeout(() => {
        node.style.display = 'none';
      }, durationMs);
    }
  } catch (_) {}
}

const SHARED_CHAT_SOURCE_STYLE_ID = 'shared-chat-source-styles';
const SHARED_CHAT_GQL_ENDPOINT = 'https://gql.twitch.tv/gql';
const SHARED_CHAT_GQL_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const sharedChatSourceState = {
  enabled: false,
  observer: null,
  chatContainer: null,
  sharedChannels: new Set(),
  refreshTimer: null,
  ready: false,
  reidentifyTimers: new WeakMap(),
  badgeRepairLog: new WeakMap(),
  iconCache: new Map(),
  iconInflight: new Map(),
  roomMetaInflight: new Map(),
  roomMetaFailedAt: new Map(),
  userSourceCache: new Map(),
  roomIdByLogin: new Map(),
  loginByRoomId: new Map(),
  sourceRoomByUserLogin: new Map(),
  seenSourceRooms: new Set(),
  displayNameByKey: new Map(),
  lastPath: '',
  roomResolveInflight: new Set(),
  ircTapInstalled: false,
  isMutating: false,
  colorPalette: ['#9146FF', '#E91E63', '#00BCD4', '#FF9800', '#4CAF50', '#FF5722', '#9C27B0', '#3F51B5'],
  colorIndex: 0
};

const sharedChatSourceStyles = `
  .tsn-source-badge {
    display: inline-block !important;
    width: 18px !important;
    height: 18px !important;
    margin-right: 4px !important;
    vertical-align: middle !important;
    border-radius: 2px !important;
    background-color: rgba(0, 0, 0, 0.2) !important;
    user-select: none !important;
    flex-shrink: 0 !important;
    overflow: hidden !important;
  }

  .tsn-source-icon {
    width: 100% !important;
    height: 100% !important;
    border-radius: 2px !important;
    object-fit: cover !important;
    display: block !important;
  }
`;

const sharedChatSource = {
  installIrcTap() {
    if (sharedChatSourceState.ircTapInstalled) return;
    sharedChatSourceState.ircTapInstalled = true;

    const script = document.createElement('script');
    if(!tsnAlive()){sharedChatSourceState.ircTapInstalled=false;return;}
    try{script.src = chrome.runtime.getURL('irc-tap.page.js');}catch(_){sharedChatSourceState.ircTapInstalled=false;return;}
    script.async = false;
    (document.documentElement || document.head || document.body).appendChild(script);
    script.remove();

    window.addEventListener('__tsn_shared_irc_raw', (event) => {
      const payload = event?.detail;
      if (typeof payload !== 'string') return;
      this.parseIrcPayload(payload);
    });
    window.dispatchEvent(new CustomEvent('__tsn_shared_irc_ready'));
  },

  parseIrcPayload(payload) {
    const lines = payload.split('\r\n');
    for (const line of lines) {
      if (!line || line.indexOf('source-room-id=') === -1) continue;
      const parsed = this.parseIrcLine(line);
      if (!parsed) continue;
      if (!parsed.userLogin || !parsed.sourceRoomId) continue;
      sharedChatSourceState.sourceRoomByUserLogin.set(parsed.userLogin, parsed.sourceRoomId);
      sharedChatSourceState.seenSourceRooms.add(parsed.sourceRoomId);
      if (sharedChatSourceState.seenSourceRooms.size >= 2) sharedChatSourceState.ready = true;
      if (!sharedChatSourceState.loginByRoomId.has(parsed.sourceRoomId)) {
        this.resolveLoginForRoomId(parsed.sourceRoomId);
      }
      if (sharedChatSourceState.sourceRoomByUserLogin.size > 8000) {
        const oldest = sharedChatSourceState.sourceRoomByUserLogin.keys().next().value;
        if (oldest) sharedChatSourceState.sourceRoomByUserLogin.delete(oldest);
      }
    }
  },

  parseIrcLine(line) {
    let rest = String(line || '');
    if (!rest) return null;

    let tags = {};
    if (rest.startsWith('@')) {
      const firstSpace = rest.indexOf(' ');
      if (firstSpace <= 0) return null;
      tags = this.parseIrcTags(rest.slice(1, firstSpace));
      rest = rest.slice(firstSpace + 1);
    }

    let prefix = '';
    if (rest.startsWith(':')) {
      const firstSpace = rest.indexOf(' ');
      if (firstSpace <= 0) return null;
      prefix = rest.slice(1, firstSpace);
      rest = rest.slice(firstSpace + 1);
    }

    const firstSpace = rest.indexOf(' ');
    const command = (firstSpace === -1 ? rest : rest.slice(0, firstSpace)).toUpperCase();
    if (command !== 'PRIVMSG' && command !== 'USERNOTICE') return null;

    const sourceRoomId = String(tags['source-room-id'] || '').trim();
    if (!sourceRoomId) return null;

    const userLogin = String(tags['login'] || this.extractLoginFromPrefix(prefix) || '').toLowerCase();
    if (!userLogin) return null;

    return { userLogin, sourceRoomId };
  },

  parseIrcTags(raw) {
    const out = {};
    if (!raw) return out;
    const parts = raw.split(';');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx === -1) {
        out[part] = '';
      } else {
        out[part.slice(0, idx)] = part.slice(idx + 1);
      }
    }
    return out;
  },

  extractLoginFromPrefix(prefix) {
    const raw = String(prefix || '');
    const ex = raw.indexOf('!');
    if (ex <= 0) return '';
    return raw.slice(0, ex);
  },

  withDomMute(fn) {
    sharedChatSourceState.isMutating = true;
    try {
      fn();
    } finally {
      queueMicrotask(() => {
        sharedChatSourceState.isMutating = false;
      });
    }
  },

  needsBadgeRepair(messageNode) {
    if (!messageNode) return false;
    if (messageNode.querySelector(':scope > .tsn-source-badge, .tsn-source-badge')) return false;
    return !!messageNode.dataset.tsnSourceTagged;
  },

  scheduleIdentify(messageNode, delayMs = 60) {
    if (!messageNode || !this.needsBadgeRepair(messageNode)) return;
    const existing = sharedChatSourceState.reidentifyTimers.get(messageNode);
    if (existing) clearTimeout(existing);
    const id = setTimeout(() => {
      sharedChatSourceState.reidentifyTimers.delete(messageNode);
      if (!this.needsBadgeRepair(messageNode)) return;
      this.repairBadge(messageNode);
    }, delayMs);
    sharedChatSourceState.reidentifyTimers.set(messageNode, id);
  },

  repairBadge(messageNode) {
    const streamerName = messageNode?.dataset?.tsnSourceTagged;
    if (!messageNode || !streamerName) return false;
    const now = Date.now();
    const log = (sharedChatSourceState.badgeRepairLog.get(messageNode) || []).filter((t) => now - t < 30000);
    if (log.length >= 3) { sharedChatSourceState.badgeRepairLog.set(messageNode, log); return false; }
    log.push(now);
    sharedChatSourceState.badgeRepairLog.set(messageNode, log);
    this.withDomMute(() => this.renderBadge(messageNode, streamerName));
    return true;
  },

  findChatContainer() {
    try {
      for (const selector of CHAT_CONTAINER_SELECTORS || []) {
        const el = document.querySelector(selector);
        if (el) return el;
      }
    } catch (_) {}
    return null;
  },

  refreshSharedChannelsFromHeader() {
    const next = new Set();
    const buttons = document.querySelectorAll('[aria-haspopup="dialog"][role="button"][aria-label]');
    let participantCount = 0;
    for (const btn of buttons) {
      const label = btn.getAttribute('aria-label') || '';
      const display = this.extractParticipantDisplayName(label);
      if (!display) continue;
      participantCount++;
      const login = this.extractChannelNameFromAvatarLabel(label);
      const lower = (login || display).toLowerCase();
      next.add(lower);
      sharedChatSourceState.displayNameByKey.set(lower, display);

      const headerIcon =
        this.extractImageUrlFromElement(btn.querySelector('img')) ||
        this.extractImageUrlFromElement(btn.querySelector('picture source, source[srcset]')) ||
        this.extractImageUrlFromElement(btn.querySelector('[style*="background-image"], [class*="avatar"], figure, div'));
      if (headerIcon) {
        const info = this.getStreamerInfo(lower);
        info.icon = headerIcon;
      }
      this.updateRoomMappingForLogin(lower);
    }
    sharedChatSourceState.sharedChannels = next;
    sharedChatSourceState.ready = participantCount >= 2
      || next.size >= 2
      || sharedChatSourceState.seenSourceRooms.size >= 2
      || (next.size >= 1 && sharedChatSourceState.seenSourceRooms.size >= 1);
  },

  processBacklog(limit = 60) {
    const container = sharedChatSourceState.chatContainer || this.findChatContainer();
    if (!container) return;
    const msgs = Array.from(container.querySelectorAll('.chat-line__message'));
    msgs.slice(Math.max(0, msgs.length - limit)).forEach((m) => this.identifyMessage(m));
  },

  isLikelyChannelLogin(token) {
    const t = String(token || '').toLowerCase();
    if (!t) return false;
    if (!/^[a-z][a-z0-9_]{3,24}$/.test(t)) return false;
    const blocked = new Set([
      'badge',
      'badges',
      'insigne',
      'insignes',
      'abzeichen',
      'sign',
      'signs',
      'знак',
      'значок',
      'значки',
      'viewer',
      'views',
      'vip',
      'moderator',
      'mod',
      'admin',
      'staff',
      'turbo',
      'subscriber',
      'founder',
      'partner',
      'verified',
      'prime'
    ]);
    if (blocked.has(t)) return false;
    return true;
  },

  ensureStyle() {
    if (document.getElementById(SHARED_CHAT_SOURCE_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = SHARED_CHAT_SOURCE_STYLE_ID;
    style.textContent = sharedChatSourceStyles;
    document.head.appendChild(style);
  },

  pickBestImageUrlFromSrcset(srcset) {
    const raw = String(srcset || '').trim();
    if (!raw) return null;
    const entries = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((part) => {
        const [url, descriptor] = part.split(/\s+/, 2);
        const w = descriptor && descriptor.endsWith('w') ? Number(descriptor.slice(0, -1)) : NaN;
        const x = descriptor && descriptor.endsWith('x') ? Number(descriptor.slice(0, -1)) : NaN;
        const score = Number.isFinite(w) ? w : Number.isFinite(x) ? x * 1000 : 0;
        return { url, score };
      })
      .filter((e) => e.url);
    if (entries.length === 0) return null;
    entries.sort((a, b) => b.score - a.score);
    return entries[0].url || null;
  },

  extractImageUrlFromElement(el) {
    if (!el) return null;
    if (el.tagName === 'IMG') {
      const img = el;
      return (
        img.currentSrc ||
        img.src ||
        this.pickBestImageUrlFromSrcset(img.getAttribute('srcset')) ||
        img.getAttribute('data-src') ||
        img.getAttribute('data-a-src') ||
        null
      );
    }
    if (el.tagName === 'SOURCE') {
      return (
        this.pickBestImageUrlFromSrcset(el.getAttribute('srcset')) ||
        el.getAttribute('src') ||
        null
      );
    }
    try {
      const bg = window.getComputedStyle(el).backgroundImage || '';
      const m = bg.match(/url\(["']?(.*?)["']?\)/i);
      if (m && m[1]) return m[1];
    } catch (_) {}
    return null;
  },

  getCurrentChannel() {
    const parts = window.location.pathname.split('/').filter(Boolean);
    if (parts[0] === 'popout') return (parts[1] || '').toLowerCase();
    return (parts[0] || '').toLowerCase();
  },

  extractParticipantDisplayName(label) {
    const raw = String(label || '').trim();
    const match = raw.match(/(?:共享聊天室參與者|shared chat participant|共同チャットの参加者|공유 채팅 참여자)\s+(.+)$/i);
    return match ? match[1].trim() : null;
  },

  extractSentFromChannel(messageNode) {
    const btn = messageNode.querySelector('.chat-line__username-container button[aria-label], button[data-a-target="chat-message-username"], .chat-author__display-name');
    const label = btn?.getAttribute?.('aria-label') || btn?.getAttribute?.('title') || '';
    const match = String(label).match(/Sent from\s+(.+)$/i);
    return match ? match[1].trim() : null;
  },

  extractChannelNameFromAvatarLabel(label) {
    const trimmed = String(label || '').trim();
    if (!trimmed) return null;
    const tokens = trimmed.match(/[a-z0-9_]{2,25}/gi) || [];
    if (tokens.length === 0) return null;
    const stop = new Set([
      'badge',
      'badges',
      'insigne',
      'insignes',
      'abzeichen',
      'значок',
      'значки',
      '徽章',
      'バッジ',
      '배지'
    ]);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const t = String(tokens[i] || '').toLowerCase();
      if (!t || stop.has(t)) continue;
      if (this.isLikelyChannelLogin(t)) return t;
    }
    return null;
  },

  extractChannelNameFromBadgeLabel(label) {
    const raw = String(label || '').trim();
    if (!raw) return null;
    const lastComma = raw.lastIndexOf(',');
    if (lastComma === -1) return null;
    const tail = raw.slice(lastComma + 1).trim();
    const tokens = tail.match(/[a-z0-9_]{2,25}/gi) || [];
    if (tokens.length === 0) return null;
    const stop = new Set([
      'badge',
      'badges',
      'insigne',
      'insignes',
      'abzeichen',
      'sign',
      'signs',
      'знак',
      'значок',
      'значки',
      '徽章',
      'バッジ',
      '배지'
    ]);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const t = String(tokens[i] || '').toLowerCase();
      if (!t || stop.has(t)) continue;
      if (this.isLikelyChannelLogin(t)) return t;
    }
    return null;
  },

  findAvatarFromHeader(channelName) {
    const avatarContainers = document.querySelectorAll('[aria-haspopup="dialog"][role="button"][aria-label]');
    for (const container of avatarContainers) {
      const label = container.getAttribute('aria-label') || '';
      const display = this.extractParticipantDisplayName(label);
      if (this.extractChannelNameFromAvatarLabel(label) !== channelName.toLowerCase()
        && (display || '').toLowerCase() !== channelName.toLowerCase()) continue;
      const img = container.querySelector('img');
      const imgUrl = this.extractImageUrlFromElement(img);
      if (imgUrl) return imgUrl;
      const source = container.querySelector('picture source, source[srcset]');
      const sourceUrl = this.extractImageUrlFromElement(source);
      if (sourceUrl) return sourceUrl;
      const bgNode = container.querySelector('[style*="background-image"], [class*="avatar"], figure, div');
      const bgUrl = this.extractImageUrlFromElement(bgNode);
      if (bgUrl) return bgUrl;
    }
    return null;
  },

  async fetchAvatarFromApi(channelName) {
    const lowerName = channelName.toLowerCase();
    if (sharedChatSourceState.iconInflight.has(lowerName)) {
      return sharedChatSourceState.iconInflight.get(lowerName);
    }
    const req = (async () => {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 6000) : null;
      try {
        const response = await fetch(SHARED_CHAT_GQL_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Client-ID': SHARED_CHAT_GQL_CLIENT_ID
          },
          body: JSON.stringify({
            query: 'query SharedChatUserAvatar($login: String!) { user(login: $login) { profileImageURL(width: 70) } }',
            variables: { login: lowerName }
          }),
          signal: controller ? controller.signal : undefined
        });
        if (!response.ok) return null;
        const data = await response.json();
        return data?.data?.user?.profileImageURL || null;
      } catch (_) {
        return null;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        sharedChatSourceState.iconInflight.delete(lowerName);
      }
    })();
    sharedChatSourceState.iconInflight.set(lowerName, req);
    return req;
  },

  async fetchUserMetaByLogin(channelName) {
    const lowerName = channelName.toLowerCase();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 6000) : null;
    try {
      const response = await fetch(SHARED_CHAT_GQL_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Client-ID': SHARED_CHAT_GQL_CLIENT_ID
        },
        body: JSON.stringify({
          query: 'query SharedChatUserMeta($login: String!) { user(login: $login) { id profileImageURL(width: 70) } }',
          variables: { login: lowerName }
        }),
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) return null;
      const data = await response.json();
      const user = data?.data?.user;
      if (!user?.id) return null;
      return {
        roomId: String(user.id),
        icon: user.profileImageURL || null
      };
    } catch (_) {
      return null;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  },

  async updateRoomMappingForLogin(login) {
    const lower = String(login || '').toLowerCase();
    if (!lower) return;
    if (sharedChatSourceState.roomIdByLogin.has(lower)) return;
    if (sharedChatSourceState.roomMetaInflight.has(lower)) return sharedChatSourceState.roomMetaInflight.get(lower);
    const failedAt = sharedChatSourceState.roomMetaFailedAt.get(lower) || 0;
    if (Date.now() - failedAt < 60000) return;
    const task = (async () => {
    const meta = await this.fetchUserMetaByLogin(lower);
    if (!meta?.roomId) { sharedChatSourceState.roomMetaFailedAt.set(lower, Date.now()); return; }
    sharedChatSourceState.roomIdByLogin.set(lower, meta.roomId);
    sharedChatSourceState.loginByRoomId.set(meta.roomId, lower);
    if (meta.icon) {
      const info = this.getStreamerInfo(lower);
      info.icon = meta.icon;
    }
    })().finally(() => sharedChatSourceState.roomMetaInflight.delete(lower));
    sharedChatSourceState.roomMetaInflight.set(lower, task);
    return task;
  },

  async resolveLoginForRoomId(roomId) {
    const id = String(roomId || '');
    if (!id || sharedChatSourceState.roomResolveInflight.has(id)) return;
    sharedChatSourceState.roomResolveInflight.add(id);
    try {
      const response = await fetch(SHARED_CHAT_GQL_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Client-ID': SHARED_CHAT_GQL_CLIENT_ID },
        body: JSON.stringify({
          query: 'query SharedChatUserById($id: ID!) { user(id: $id) { login profileImageURL(width: 70) } }',
          variables: { id }
        })
      });
      if (!response.ok) return;
      const data = await response.json();
      const user = data?.data?.user;
      if (!user?.login) return;
      const login = String(user.login).toLowerCase();
      sharedChatSourceState.loginByRoomId.set(id, login);
      sharedChatSourceState.roomIdByLogin.set(login, id);
      if (user.profileImageURL) this.getStreamerInfo(login).icon = user.profileImageURL;
      this.processBacklog(60);
    } catch (_) {
    } finally {
      sharedChatSourceState.roomResolveInflight.delete(id);
    }
  },

  getStreamerInfo(name) {
    const lowerName = name.toLowerCase();
    if (!sharedChatSourceState.iconCache.has(lowerName)) {
      sharedChatSourceState.iconCache.set(lowerName, {
        color: sharedChatSourceState.colorPalette[sharedChatSourceState.colorIndex++ % sharedChatSourceState.colorPalette.length],
        icon: null
      });
    }
    return sharedChatSourceState.iconCache.get(lowerName);
  },

  getStreamerNameFromMessage(messageNode) {
    const userLogin = (messageNode.getAttribute('data-a-user') || '').toLowerCase();
    if (userLogin) {
      const sourceRoomId = sharedChatSourceState.sourceRoomByUserLogin.get(userLogin);
      if (sourceRoomId) {
        const mapped = sharedChatSourceState.loginByRoomId.get(sourceRoomId);
        if (mapped) return mapped;
      }

      const cachedSource = sharedChatSourceState.userSourceCache.get(userLogin);
      if (cachedSource) return cachedSource;
    }

    const sentFrom = this.extractSentFromChannel(messageNode);
    if (sentFrom) {
      const key = sentFrom.toLowerCase();
      sharedChatSourceState.displayNameByKey.set(key, sentFrom);
      return key;
    }

    const byRoom = messageNode.getAttribute('data-room');
    if (byRoom) return byRoom.toLowerCase();

    const badges = messageNode.querySelectorAll('.chat-badge');
    for (const badge of badges) {
      const label = badge.getAttribute('aria-label') || '';
      const channelName = this.extractChannelNameFromBadgeLabel(label);
      if (!channelName || channelName.length <= 1) continue;
      const lower = channelName.toLowerCase();
      if (sharedChatSourceState.sharedChannels?.has(lower)) return lower;
    }

    return null;
  },

  async updateIconForStreamer(streamerName) {
    const info = this.getStreamerInfo(streamerName);
    if (info.icon) return info.icon;
    const fromHeader = this.findAvatarFromHeader(streamerName);
    if (fromHeader) {
      info.icon = fromHeader;
      return info.icon;
    }
    const fromApi = await this.fetchAvatarFromApi(streamerName);
    if (fromApi) info.icon = fromApi;
    return info.icon;
  },

  findBadgeHost(messageNode) {
    if (!messageNode) return null;
    const usernameContainer = messageNode.querySelector('.chat-line__username-container');
    if (usernameContainer) {
      const withBadges = usernameContainer.querySelector(':scope > span:has(.chat-badge), :scope > span button:has(.chat-badge)');
      if (withBadges) {
        return withBadges.closest('span') || withBadges;
      }

      const firstSpan = usernameContainer.querySelector(':scope > span');
      if (firstSpan) return firstSpan;
    }

    const legacy = messageNode.querySelector('.chat-line__message--badges, .chat-line__badges');
    if (legacy) return legacy;

    return null;
  },

  renderBadge(messageNode, streamerName) {
    const info = this.getStreamerInfo(streamerName);
    const existing = messageNode.querySelector('.tsn-source-badge');
    if (existing) existing.remove();

    const badge = document.createElement('div');
    badge.className = 'tsn-source-badge';
    const host = this.findBadgeHost(messageNode) || messageNode;
    host.insertBefore(badge, host.firstChild);

    badge.title = `Source: ${sharedChatSourceState.displayNameByKey.get(streamerName.toLowerCase()) || streamerName}`;
    let iconUrl = null;
    try { const u = new URL(info.icon); if (u.protocol === 'https:') iconUrl = u.href; } catch (_) {}
    if (iconUrl) {
      const img = document.createElement('img');
      img.className = 'tsn-source-icon';
      img.src = iconUrl;
      img.alt = '';
      badge.appendChild(img);
      delete badge.dataset.initial;
      badge.style.backgroundColor = info.color;
    } else {
      badge.dataset.initial = '?';
      badge.style.backgroundColor = info.color;
      const mark = document.createElement('div');
      mark.style.cssText = 'display:flex;align-items:center;justify-content:center;color:white;font-size:10px;height:100%';
      mark.textContent = '?';
      badge.appendChild(mark);
    }

    messageNode.style.borderLeft = `2px solid ${info.color}`;
    messageNode.style.paddingLeft = '4px';
    messageNode.dataset.tsnSourceTagged = streamerName;
  },

  async identifyMessage(messageNode) {
    if (!messageNode || !sharedChatSourceState.enabled) return;
    if (!sharedChatSourceState.ready) return;
    if (messageNode.dataset.tsnSourceTagged && messageNode.querySelector('.tsn-source-badge')) return;
    const streamerName =
      messageNode.dataset.tsnSourceTagged ||
      this.getStreamerNameFromMessage(messageNode);
    if (!streamerName) return;

    const userLogin = (messageNode.getAttribute('data-a-user') || '').toLowerCase();
    if (userLogin) {
      sharedChatSourceState.userSourceCache.set(userLogin, streamerName);
      if (sharedChatSourceState.userSourceCache.size > 4000) {
        const oldestKey = sharedChatSourceState.userSourceCache.keys().next().value;
        if (oldestKey) sharedChatSourceState.userSourceCache.delete(oldestKey);
      }
    }

    this.withDomMute(() => this.renderBadge(messageNode, streamerName));
    const iconBefore = this.getStreamerInfo(streamerName).icon;
    await this.updateIconForStreamer(streamerName);
    if (messageNode.isConnected && this.getStreamerInfo(streamerName).icon !== iconBefore) {
      this.withDomMute(() => this.renderBadge(messageNode, streamerName));
    }
  },

  clearBadges() {
    document.querySelectorAll('.tsn-source-badge').forEach((node) => node.remove());
    document.querySelectorAll('.chat-line__message[data-tsn-source-tagged]').forEach((node) => {
      delete node.dataset.tsnSourceTagged;
      node.style.borderLeft = '';
      node.style.paddingLeft = '';
    });
    sharedChatSourceState.userSourceCache.clear();
  },

  repairMissingBadges(limit = 40) {
    const container = sharedChatSourceState.chatContainer || this.findChatContainer();
    if (!container) return;
    const msgs = Array.from(container.querySelectorAll('.chat-line__message[data-tsn-source-tagged]'));
    msgs.slice(Math.max(0, msgs.length - limit)).forEach((msg) => {
      if (this.needsBadgeRepair(msg)) this.repairBadge(msg);
    });
  },

  async repairMissingIcons(limit = 40) {
    const container = sharedChatSourceState.chatContainer || this.findChatContainer();
    if (!container) return;
    const msgs = Array.from(container.querySelectorAll('.chat-line__message[data-tsn-source-tagged]'));
    const recent = msgs.slice(Math.max(0, msgs.length - limit));
    for (const msg of recent) {
      if (!msg.isConnected) continue;
      const streamerName = msg.dataset.tsnSourceTagged;
      if (!streamerName) continue;
      const info = this.getStreamerInfo(streamerName);
      if (info.icon) continue;
      await this.updateIconForStreamer(streamerName);
      if (msg.isConnected) {
        this.withDomMute(() => this.renderBadge(msg, streamerName));
      }
    }
  },

  startObserver() {
    if (sharedChatSourceState.observer) return;
    this.installIrcTap();
    this.refreshSharedChannelsFromHeader();
    if (!sharedChatSourceState.refreshTimer) {
      sharedChatSourceState.refreshTimer = setInterval(() => {
        if (!sharedChatSourceState.enabled) return;
        if (sharedChatSourceState.lastPath !== location.pathname) {
          sharedChatSourceState.lastPath = location.pathname;
          sharedChatSourceState.seenSourceRooms.clear();
          sharedChatSourceState.sourceRoomByUserLogin.clear();
          sharedChatSourceState.userSourceCache.clear();
          sharedChatSourceState.ready = false;
        }
        this.refreshSharedChannelsFromHeader();
        const nextContainer = this.findChatContainer();
        if (nextContainer && nextContainer !== sharedChatSourceState.chatContainer) {
          this.stopObserver();
          this.startObserver();
        }
        this.repairMissingBadges(40);
        this.repairMissingIcons(40);
        if (sharedChatSourceState.ready) this.processBacklog(40);
      }, 4000);
    }

    const container = this.findChatContainer();
    if (!container) return;
    sharedChatSourceState.chatContainer = container;
    sharedChatSourceState.observer = new MutationObserver((mutations) => {
      if (sharedChatSourceState.isMutating) return;
      const deadline = performance.now() + 8;
      for (const mutation of mutations) {
        if (performance.now() > deadline) break;
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (node.classList?.contains('tsn-source-badge')) return;
          const asEl = node;
          if (asEl.classList?.contains('chat-line__message')) {
            this.identifyMessage(asEl);
          } else {
            const nested = asEl.querySelectorAll?.('.chat-line__message');
            if (nested && nested.length) {
              nested.forEach((m) => this.identifyMessage(m));
            }
          }

          const hostMsg = asEl.closest?.('.chat-line__message');
          if (hostMsg) this.scheduleIdentify(hostMsg, 50);
        });

        mutation.removedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (node.classList?.contains('tsn-source-badge')) {
            const hostMsg = mutation.target?.closest?.('.chat-line__message');
            if (hostMsg) this.scheduleIdentify(hostMsg, 0);
            return;
          }
          if (node.querySelector?.('.tsn-source-badge')) {
            const hostMsg = mutation.target?.closest?.('.chat-line__message');
            if (hostMsg) this.scheduleIdentify(hostMsg, 0);
          }
        });
      }
    });
    sharedChatSourceState.observer.observe(container, { childList: true, subtree: true });
  },

  stopObserver() {
    if (sharedChatSourceState.refreshTimer) {
      clearInterval(sharedChatSourceState.refreshTimer);
      sharedChatSourceState.refreshTimer = null;
    }
    if (!sharedChatSourceState.observer) { sharedChatSourceState.ready = false; return; }
    sharedChatSourceState.observer.disconnect();
    sharedChatSourceState.observer = null;
    sharedChatSourceState.chatContainer = null;
    sharedChatSourceState.ready = false;
    if (sharedChatSourceState.refreshTimer) {
      clearInterval(sharedChatSourceState.refreshTimer);
      sharedChatSourceState.refreshTimer = null;
    }
  },

  applySettings(settings) {
    sharedChatSourceState.enabled = settings.enabled === true;
    if (sharedChatSourceState.enabled) {
      this.ensureStyle();
      this.startObserver();
    } else {
      this.stopObserver();
      this.clearBadges();
    }
  },

  init() {
    tsnSafe(()=>chrome.storage.local.get(['tsn_settings'], (result) => {
      const settings = result?.tsn_settings || {};
      this.applySettings({ enabled: settings.sharedChatSourceEnabled === true });
    }));
  }
};

 
function detectBrowserTargetLang() {
  const supported = new Set(['zh-tw','zh-cn','en','ja','ko','es','fr','de','ru','pt','it','ar','hi','th','vi','id','ms','tl','tr','pl','nl','sv','da','no','fi','cs','hu','ro','bg','hr','sk','sl','et','lv','lt','el','he','fa','ur','bn','ta','te','ml','kn','gu','pa','mr','ne','si','my','km','lo','ka','am','sw','zu','af','sq','mk','sr','bs','uk','be','kk','ky','uz','tg','mn','az','ku','ps','sd','so']);
  const candidates = [];
  try { if (chrome?.i18n?.getUILanguage) candidates.push(chrome.i18n.getUILanguage()); } catch (_) {}
  if (Array.isArray(navigator?.languages)) candidates.push(...navigator.languages);
  if (navigator?.language) candidates.push(navigator.language);
  for (const raw of candidates) {
    const lang = String(raw || '').toLowerCase().replace(/_/g, '-');
    if (!lang) continue;
    if (lang.startsWith('zh')) {
      if (/(hant|tw|hk|mo)/.test(lang)) return 'zh-tw';
      return 'zh-cn';
    }
    if (supported.has(lang)) return lang;
    const base = lang.split('-')[0];
    const mapped = { iw: 'he', fil: 'tl', nb: 'no', nn: 'no', in: 'id' }[base] || base;
    if (supported.has(mapped)) return mapped;
  }
  return 'en';
}
function resolveTargetLang(value) {
  if (!value || value === 'auto') return detectBrowserTargetLang();
  return value === 'iw' ? 'he' : value;
}

const translatorState = {
  enabled: false,
  targetLang: detectBrowserTargetLang(),
  targetLangSetting: 'auto',
  provider: 'microsoft',
  messageStore: new Map(),
  cache: new Map(),
  inflight: new Map(),
  watcher: null,
  originalTexts: new Map(),
  translatedElements: new Map(),
  maxCacheSize: 3000,
  maxTranslatedElements: 150,
  maxOriginalTexts: 150,
  cacheTTL: 86400000,
  cacheLoaded: false,
  bootstrapped: false,
  customPrefix: '',
  displayStyle: 'replace',
  translateBots: true,
  translateBotsPreference: false,
  inputPreview: true,
  inputPreviewManualOff: false,
  proUnlocked: false,
  messageQueue: [],
  providerByText: new Map(),
  queuedElements: new Set(),
  queueProcessing: false,
  mutationDebounceTimer: null,
  pendingMutations: [],
  cleanupInterval: null,
  reinitInterval: null,
  tooltipHideTimer: null,
  tooltipOver: false,
  tooltipAnchor: null,
  selfMutating: 0,
  seenFragments: new WeakSet(),
  tooltipDelegationBound: false
};

const TRANSLATION_QUEUE_BATCH = 24;
const DOM_APPLY_CHUNK = 8;
const TRANSLATION_QUEUE_DELAY_MS = 80;
const MUTATION_DEBOUNCE_MS = 350;
const API_BATCH_SIZE = 20;
const API_BATCH_MAX_CHARS = 6000;
const MAX_TRANSLATION_QUEUE_SIZE = 100;
const KEEP_RECENT_TRANSLATION_QUEUE_SIZE = 80;
const BATCH_TEXT_SEPARATOR = '\uE000';
const CACHE_STORAGE_KEY = 'chatTranslationCache';
const CHAT_CONTAINER_RETRY_MS = 800;
const CHAT_CONTAINER_MAX_RETRIES = 40;
const ROUTE_CHANGE_DEBOUNCE_MS = 200;
const ROUTE_POLL_MS = 3000;
const BODY_OBSERVER_DEBOUNCE_MS = 350;
const CHAT_NAV_OBSERVER_MAX_MS = 10000;

const CHAT_CONTAINER_SELECTORS = [
  '[data-test-selector="chat-scrollable-area__message-container"]',
  '.chat-scrollable-area__message-container',
  '[data-a-target="chat-scroller"] [data-test-selector="chat-scrollable-area__message-container"]',
  '.chat-list [data-test-selector="chat-scrollable-area__message-container"]',
  '.video-chat__message-list-wrapper ul',
  '.video-chat__message-list-wrapper',
  '[data-a-target="chat-messages"]',
  'section[data-test-selector="chat-room-component"] [role="log"]'
];
const CHAT_FRAGMENT_SELECTOR = 'span.text-fragment, [data-a-target="chat-message-text"]';

const STREAM_TITLE_SELECTOR = 'p[data-a-target="stream-title"]';
const ABOUT_PANEL_SELECTOR = '[data-a-target="about-panel"], #live-channel-about-panel';
const PAGE_TEXT_RETRY_MS = 800;
const PAGE_TEXT_MAX_RETRIES = 40;
const STREAM_TITLE_RETRY_MS = 500;
const STREAM_TITLE_MAX_RETRIES = 80;
const STREAM_TITLE_CONTENT_POLL_MS = 600;
const STREAM_TITLE_CONTENT_MAX_ATTEMPTS = 60;
const TRANSLATOR_REINIT_MS = 15000;
const CHAT_BACKLOG_TRANSLATE_MAX = 50;
const STREAM_TITLE_PLACEHOLDER_RE = /^(loading|載入|加载|讀取|读取|\.\.\.)$/i;

const EMOJI_REGEX = /[\u{1F300}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}]/u;
const PUNCTUATION_REGEX = /[\p{P}\p{S}]/gu;
const NON_ASCII_REGEX = /[^\x00-\x7F]/;
const PREFIX_BY_LANG = new Map();
const PREFIX_STRIP_REGEXES = [];

 
const supportedLanguages = [
  { code: 'zh-tw', name: '繁體中文', prefix: '譯' },
  { code: 'zh-cn', name: '简体中文', prefix: '译' },
  { code: 'en', name: 'English', prefix: 'Trans' },
  { code: 'ja', name: '日本語', prefix: '訳' },
  { code: 'ko', name: '한국어', prefix: '번역' },
  { code: 'es', name: 'Español', prefix: 'Trad' },
  { code: 'fr', name: 'Français', prefix: 'Trad' },
  { code: 'de', name: 'Deutsch', prefix: 'Übers' },
  { code: 'ru', name: 'Русский', prefix: 'Перев' },
  { code: 'pt', name: 'Português', prefix: 'Trad' },
  { code: 'it', name: 'Italiano', prefix: 'Trad' },
  { code: 'ar', name: 'العربية', prefix: 'ترجمة' },
  { code: 'hi', name: 'हिन्दी', prefix: 'अनुवाद' },
  { code: 'th', name: 'ไทย', prefix: 'แปล' },
  { code: 'vi', name: 'Tiếng Việt', prefix: 'Dịch' },
  { code: 'id', name: 'Bahasa Indonesia', prefix: 'Terj' },
  { code: 'ms', name: 'Bahasa Melayu', prefix: 'Terj' },
  { code: 'tl', name: 'Filipino', prefix: 'Trans' },
  { code: 'tr', name: 'Türkçe', prefix: 'Çeviri' },
  { code: 'pl', name: 'Polski', prefix: 'Tłum' },
  { code: 'nl', name: 'Nederlands', prefix: 'Vert' },
  { code: 'sv', name: 'Svenska', prefix: 'Övers' },
  { code: 'da', name: 'Dansk', prefix: 'Oversat' },
  { code: 'no', name: 'Norsk', prefix: 'Oversatt' },
  { code: 'fi', name: 'Suomi', prefix: 'Käännös' },
  { code: 'cs', name: 'Čeština', prefix: 'Překl' },
  { code: 'hu', name: 'Magyar', prefix: 'Ford' },
  { code: 'ro', name: 'Română', prefix: 'Trad' },
  { code: 'bg', name: 'Български', prefix: 'Превод' },
  { code: 'hr', name: 'Hrvatski', prefix: 'Prijevod' },
  { code: 'sk', name: 'Slovenčina', prefix: 'Preklad' },
  { code: 'sl', name: 'Slovenščina', prefix: 'Prevod' },
  { code: 'et', name: 'Eesti', prefix: 'Tõlge' },
  { code: 'lv', name: 'Latviešu', prefix: 'Tulkojums' },
  { code: 'lt', name: 'Lietuvių', prefix: 'Vertimas' },
  { code: 'el', name: 'Ελληνικά', prefix: 'Μετάφρ' },
  { code: 'he', name: 'עברית', prefix: 'תרגום' },
  { code: 'fa', name: 'فارسی', prefix: 'ترجمه' },
  { code: 'ur', name: 'اردو', prefix: 'ترجمہ' },
  { code: 'bn', name: 'বাংলা', prefix: 'অনুবাদ' },
  { code: 'ta', name: 'தமிழ்', prefix: 'மொழிபெயர்ப்பு' },
  { code: 'te', name: 'తెలుగు', prefix: 'అనువాదం' },
  { code: 'ml', name: 'മലയാളം', prefix: 'തർജ്ജമ' },
  { code: 'kn', name: 'ಕನ್ನಡ', prefix: 'ಅನುವಾದ' },
  { code: 'gu', name: 'ગુજરાતી', prefix: 'અનુવાદ' },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', prefix: 'ਅਨੁਵਾਦ' },
  { code: 'mr', name: 'मराठी', prefix: 'अनुवाद' },
  { code: 'ne', name: 'नेपाली', prefix: 'अनुवाद' },
  { code: 'si', name: 'සිංහල', prefix: 'පරිවර්තනය' },
  { code: 'my', name: 'မြန်မာ', prefix: 'ဘာသာပြန်ခြင်း' },
  { code: 'km', name: 'ខ្មែរ', prefix: 'ការបកន្ឮាយ' },
  { code: 'lo', name: 'ລາວ', prefix: 'ການແປ' },
  { code: 'ka', name: 'ქართული', prefix: 'თარგმანი' },
  { code: 'am', name: 'አማርኛ', prefix: 'ትርጉም' },
  { code: 'sw', name: 'Kiswahili', prefix: 'Ukalima' },
  { code: 'zu', name: 'isiZulu', prefix: 'Ukuguqulela' },
  { code: 'af', name: 'Afrikaans', prefix: 'Vertaal' },
  { code: 'sq', name: 'Shqip', prefix: 'Përkthim' },
  { code: 'mk', name: 'Македонски', prefix: 'Превод' },
  { code: 'sr', name: 'Српски', prefix: 'Превод' },
  { code: 'bs', name: 'Bosanski', prefix: 'Prijevod' },
  { code: 'uk', name: 'Українська', prefix: 'Переклад' },
  { code: 'be', name: 'Беларуская', prefix: 'Пераклад' },
  { code: 'kk', name: 'Қазақ тілі', prefix: 'Аударма' },
  { code: 'ky', name: 'Кыргызча', prefix: 'Котормо' },
  { code: 'uz', name: 'Oʻzbekcha', prefix: 'Tarjima' },
  { code: 'tg', name: 'Тоҷикӣ', prefix: 'Тарҷума' },
  { code: 'mn', name: 'Монгол', prefix: 'Орчуулга' },
  { code: 'az', name: 'Azərbaycanca', prefix: 'Tərcümə' },
  { code: 'ku', name: 'Kurdî', prefix: 'Wergerand' },
  { code: 'ps', name: 'پښتو', prefix: 'ژباړنه' },
  { code: 'sd', name: 'سنڌي', prefix: 'ترجمو' },
  { code: 'so', name: 'Soomaali', prefix: 'Tarjumaad' },
  { code: 'hy', name: 'Հայերեն', prefix: 'Թարգմ' },
  { code: 'eu', name: 'Euskara', prefix: 'Itzulpen' },
  { code: 'ca', name: 'Català', prefix: 'Traducció' },
  { code: 'ceb', name: 'Cebuano', prefix: 'Hubad' },
  { code: 'ny', name: 'Chichewa', prefix: 'Kumasulira' },
  { code: 'co', name: 'Corsu', prefix: 'Traduzzione' },
  { code: 'eo', name: 'Esperanto', prefix: 'Traduko' },
  { code: 'fy', name: 'Frysk', prefix: 'Oersetting' },
  { code: 'gl', name: 'Galego', prefix: 'Tradución' },
  { code: 'ht', name: 'Kreyòl Ayisyen', prefix: 'Tradiksyon' },
  { code: 'ha', name: 'Hausa', prefix: 'Fassara' },
  { code: 'haw', name: 'ʻŌlelo Hawaiʻi', prefix: 'Unuhi' },
  { code: 'iw', name: 'עברית', prefix: 'תרגום' },
  { code: 'hmn', name: 'Hmoob', prefix: 'Txhais' },
  { code: 'is', name: 'Íslenska', prefix: 'Þýðing' },
  { code: 'ig', name: 'Igbo', prefix: 'Ntụgharị' },
  { code: 'ga', name: 'Gaeilge', prefix: 'Aistriúchán' },
  { code: 'jw', name: 'Basa Jawa', prefix: 'Terjemahan' },
  { code: 'la', name: 'Latina', prefix: 'Translatio' },
  { code: 'lb', name: 'Lëtzebuergesch', prefix: 'Iwwersetzung' },
  { code: 'mg', name: 'Malagasy', prefix: 'Dikanteny' },
  { code: 'mt', name: 'Malti', prefix: 'Traduzzjoni' },
  { code: 'mi', name: 'Māori', prefix: 'Whakamāori' },
  { code: 'pt-br', name: 'Português (Brasil)', prefix: 'Trad' },
  { code: 'sm', name: 'Gagana Samoa', prefix: "Fa'aliliuga" },
  { code: 'gd', name: 'Gàidhlig', prefix: 'Eadar' },
  { code: 'st', name: 'Sesotho', prefix: 'Phetolelo' },
  { code: 'sn', name: 'Shona', prefix: 'Shanduro' },
  { code: 'su', name: 'Basa Sunda', prefix: 'Tarjamahan' },
  { code: 'cy', name: 'Cymraeg', prefix: 'Cyfieithiad' },
  { code: 'xh', name: 'isiXhosa', prefix: 'Uguqulelo' },
  { code: 'yi', name: 'ייִדיש', prefix: 'איבערזעצונג' },
  { code: 'yo', name: 'Yorùbá', prefix: 'Itumọ' }
];

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

supportedLanguages.forEach((lang) => {
  PREFIX_BY_LANG.set(lang.code, lang.prefix);
});
const PREFIX_ALTERNATION = [...new Set(supportedLanguages.map((lang) => lang.prefix))]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');
PREFIX_STRIP_REGEXES.push(new RegExp(`^(?:\\[(?:${PREFIX_ALTERNATION})\\]|(?:${PREFIX_ALTERNATION}))\\s+`));

function migrateLegacyCustomPrefix(value, isRaw) {
  const text = String(value || '');
  if (isRaw === true) return text;
  const match = text.trim().match(/^\[([^\[\]]+)\]$/);
  return match ? match[1].trim() : text;
}

function hasTranslationPrefix(text) {
  if (!text) return false;
  for (const regex of PREFIX_STRIP_REGEXES) {
    if (regex.test(text)) return true;
  }
  return false;
}

function getTranslationPrefix(targetLang, customPrefixValue = '') {
  const custom = customPrefixValue || translatorState.customPrefix;
  if (custom && custom.trim()) {
    return custom.trim();
  }
  return `[${PREFIX_BY_LANG.get(targetLang) || '譯'}]`;
}

function stripTranslationPrefix(text) {
  let result = text;
  for (const regex of PREFIX_STRIP_REGEXES) {
    result = result.replace(regex, '');
  }
  return result;
}

const SIMPLIFIED_CHARS = '这国时来对开关注说汉语简体么为与发后里进远运还过边达选样体点线经结给总当应头长门问间关团园圆图声听写实买卖读课谁谢认让讲许论设访证评识词试诚话询该详语误请诸读谁调谈谊谋谎谢谣谦谨谩谱谷豆丰艳艺节芭苍苏苹范茄茅茎茧荆荐荡荣荤荧荨荩荪荫荬荭荮药莱莲获莹莺莼莽莾';
const TRADITIONAL_CHARS = '這國時來對開關注說漢語簡體麼為與發後裡進遠運還過邊達選樣體點線經結給總當應頭長門問間關團園圓圖聲聽寫實買賣讀課誰謝認讓講許論設訪證評識詞試誠話詢該詳語誤請諸調談誼謀謊謠謙謹謾譜豐艷藝節蒼蘇蘋範莖繭荊薦盪榮葷熒蕁蓀蔭藥萊蓮獲瑩鶯蒓莽';
const LATIN_STOPWORDS = {
  en:['the','and','you','this','that','with','have','what','just','like','are','for','not','but','all','can','will','one','get','out','about','when','your','how','now','good','really','very','much','thanks','thank','please','yes','hello'],
  es:['que','los','del','una','por','con','para','esto','esta','como','pero','mas','muy','gracias','hola','bien','tambien','cuando','donde','porque','tiene','hacer','puede','todo','nada','siempre','nunca','quiero','vamos','feliz','bueno'],
  fr:['les','des','une','est','pour','que','dans','qui','sur','plus','pas','avec','vous','merci','bonjour','tres','bien','mais','comme','tout','fait','peut','veux','allez','oui','non','alors','aussi','faire','voir'],
  de:['die','das','und','ist','ich','nicht','ein','eine','mit','für','auf','den','von','zu','sich','auch','aber','wie','gut','danke','hallo','sehr','noch','schon','kann','will','haben','werden','machen','immer'],
  pt:['que','para','com','uma','por','mais','como','mas','muito','obrigado','obrigada','bom','bem','voce','tambem','quando','onde','porque','tudo','nada','sempre','nunca','quero','vamos','feliz','gente','isso','esse','esta'],
  it:['che','per','con','una','sono','come','ma','molto','grazie','ciao','bene','anche','quando','dove','perche','tutto','niente','sempre','mai','voglio','andiamo','felice','questo','questa','quello','della','delle','degli'],
  id:['yang','dan','ini','itu','dengan','untuk','tidak','ada','saya','kamu','terima','kasih','halo','baik','juga','ketika','dimana','karena','semua','selalu','tidak','ingin','ayo','senang','bisa','sudah','belum','lagi','saja'],
  nl:['het','een','van','ik','te','dat','die','in','een','hij','het','niet','zijn','is','op','aan','met','als','voor','had','er','maar','om','hem','door','over','ook','tot','je','mij','uit','der','daar','haar','naar','heb','hoe','heeft','kunnen','dit','hem','hebben','deze','aan','zal','meer','doen','toen','moet','ben','zonder','kan','hun','wie','hem','wordt','wezen','nu','onder','zelf','tegen','na','reeds','wil','kon','niets','uw','iemand','geweest','andere']
};
const LATIN_STOPWORD_SETS = Object.entries(LATIN_STOPWORDS).map(([lang, list]) => [lang, new Set(list)]);
function detectSourceLang(text) {
  const t = String(text || '');
  if (/[\u3040-\u30ff]/.test(t)) return 'ja';
  if (/[\uac00-\ud7af\u1100-\u11ff]/.test(t)) return 'ko';
  if (/[\u0e00-\u0e7f]/.test(t)) return 'th';
  if (/[\u0590-\u05ff]/.test(t)) return 'he';
  if (/[\u0600-\u06ff]/.test(t)) return /[\u067e\u0686\u0698\u06af]/.test(t) ? 'fa' : 'ar';
  if (/[\u0900-\u097f]/.test(t)) return 'hi';
  if (/[\u0980-\u09ff]/.test(t)) return 'bn';
  if (/[\u0b80-\u0bff]/.test(t)) return 'ta';
  if (/[\u0c00-\u0c7f]/.test(t)) return 'te';
  if (/[\u0c80-\u0cff]/.test(t)) return 'kn';
  if (/[\u0d00-\u0d7f]/.test(t)) return 'ml';
  if (/[\u0a80-\u0aff]/.test(t)) return 'gu';
  if (/[\u0a00-\u0a7f]/.test(t)) return 'pa';
  if (/[\u0d80-\u0dff]/.test(t)) return 'si';
  if (/[\u1000-\u109f]/.test(t)) return 'my';
  if (/[\u1780-\u17ff]/.test(t)) return 'km';
  if (/[\u0e80-\u0eff]/.test(t)) return 'lo';
  if (/[\u10a0-\u10ff]/.test(t)) return 'ka';
  if (/[\u0530-\u058f]/.test(t)) return 'hy';
  if (/[\u1200-\u137f]/.test(t)) return 'am';
  if (/[\u0370-\u03ff]/.test(t)) return 'el';
  if (/[\u0400-\u04ff]/.test(t)) {
    if (/[іїєґІЇЄҐ]/.test(t)) return 'uk';
    if (/[ўЎ]/.test(t)) return 'be';
    if (/[әғқңөұүһіӘҒҚҢӨҰҮҺІ]/.test(t)) return 'kk';
    if (/[ңүөҢҮӨ]/.test(t)) return 'ky';
    if (/[џђљњЏЂЉЊ]/.test(t)) return 'sr';
    if (/[ѓќЃЌ]/.test(t)) return 'mk';
    return 'ru';
  }
  if (/[\u4e00-\u9fff]/.test(t)) {
    let simp = 0, trad = 0;
    for (const ch of t) {
      if (SIMPLIFIED_CHARS.includes(ch)) simp++;
      else if (TRADITIONAL_CHARS.includes(ch)) trad++;
    }
    if (simp > trad) return 'zh-cn';
    if (trad > simp) return 'zh-tw';
    return 'zh';
  }
  if (/[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(t)) return 'vi';
  if (/[ğşıİĞŞ]/.test(t)) return 'tr';
  if (/[łżźćńśąęŁŻŹĆŃŚĄĘ]/.test(t)) return 'pl';
  if (/[čďěňřšťůžČĎĚŇŘŠŤŮŽ]/.test(t)) return 'cs';
  if (/[őűŐŰ]/.test(t)) return 'hu';
  if (/[ăîșțĂÎȘȚ]/.test(t)) return 'ro';
  if (/[äöüßÄÖÜ]/.test(t) && /\b(und|die|das|ist|ich|nicht|ein|eine|mit|für|auch|aber|danke|hallo|sehr)\b/i.test(t)) return 'de';
  if (/[ñ¡¿]/.test(t)) return 'es';
  if (/[ãõçÃÕÇ]/.test(t) && /\b(que|para|com|uma|por|mais|como|muito|obrigado|você|também|quando|onde)\b/i.test(t)) return 'pt';
  const words = t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]+/g) || [];
  if (words.length >= 2) {
    let best = null, bestScore = 0, second = 0;
    for (const [lang, set] of LATIN_STOPWORD_SETS) {
      let score = 0;
      for (const w of words) if (set.has(w)) score += 1;
      if (score > bestScore) { second = bestScore; bestScore = score; best = lang; }
      else if (score > second) second = score;
    }
    if (best && bestScore >= 2 && bestScore > second) return best;
    if (best && bestScore >= 1 && words.length <= 3 && bestScore > second) return best;
  }
  return null;
}
function isSameAsTarget(sourceLang, targetLang) {
  if (!sourceLang || !targetLang) return false;
  const s = sourceLang.toLowerCase(), t = targetLang.toLowerCase();
  if (s === t) return true;
  if (s === 'zh' && (t === 'zh-tw' || t === 'zh-cn')) return true;
  if (t === 'pt-br' && s === 'pt') return true;
  if (t === 'iw' && s === 'he') return true;
  return false;
}
const KNOWN_EMOTES = new Set(['Kappa','PogChamp','LUL','KEKW','OMEGALUL','monkaS','monkaW','PepeHands','PepeLaugh','Sadge','Copium','Aware','Clap','EZ','GG','POGGERS','Pog','Kreygasm','ResidentSleeper','BibleThump','NotLikeThis','FailFish','WutFace','DansGame','TriHard','CoolStoryBob','SwiftRage','PJSalt','OpieOP','BabyRage','RageFace','VoHiYo','HeyGuys','FrankerZ','KappaPride','KappaRoss','KappaClaus','Keepo','Kippa','MingLee','SMOrc','Jebaited','BloodTrail','CurseLit','TwitchUnity','TwitchRPG','GlitchCat','PartyHat','LULW','KEKLEO','xqcL','Aware','catJAM','pepeJAM','FeelsGoodMan','FeelsBadMan','FeelsOkayMan','FeelsStrongMan','FeelsDankMan','FeelsBirthdayMan','WeirdChamp','5Head','4Head','3Head','2Head','1Head','GachiBASS','GachiHYPER','HYPERS','HYPERDANSGAME','NaM','forsenCD','forsenE','AYAYA','Uwu','OwO','nya','NODDERS','NOPERS','BASED','CRINGE','DANKIES','widepeepoHappy','widepeepoSad','peepoHappy','peepoSad','peepoClap','peepoLove','peepoShy','peepoWave','AYAYAYA']);
const PROTECT_REGEX = /(https?:\/\/[^\s]+|www\.[^\s]+|@[A-Za-z0-9_]{1,30}|#[^\s#]+|:[A-Za-z0-9_+-]+:)/g;
function protectTokens(text) {
  const tokens = [];
  let out = String(text).replace(PROTECT_REGEX, (m) => {
    tokens.push(m);
    return ` __TSN${tokens.length - 1}__ `;
  });
  out = out.replace(/\b[A-Za-z][A-Za-z0-9_]*\b/g, (m) => {
    if (KNOWN_EMOTES.has(m) || (/[a-z]/.test(m) && /[A-Z]/.test(m.slice(1)) && m.length >= 4)) {
      tokens.push(m);
      return `__TSN${tokens.length - 1}__`;
    }
    return m;
  });
  return { text: out, tokens };
}
function restoreTokens(text, tokens) {
  if (!tokens.length) return text;
  return String(text).replace(/__\s*TSN\s*(\d+)\s*__/gi, (m, i) => tokens[Number(i)] ?? m);
}
const BOT_USERNAMES = new Set(['nightbot','streamelements','streamlabs','moobot','fossabot','wizebot','soundalerts','pretzelrocks','kofistreambot','stay_hydrated_bot','anotherttvviewer','commanderroot','electricallongboard','lurxx','ossabot','botisimo','deepbot','phantombot','vivbot','own3d','twitchbot','pokemoncommunitygame','streamstickers','cloudbot','sery_bot','coebot','hnlbot','xanbot','ohbot','tbot','slocool','dinu','frostytoolsdotcom','streamelementsbot']);
function getMessageUsername(element) {
  try {
    const line = element.closest('[data-a-target="chat-line-message"], .chat-line__message, [class*="chat-line"]');
    if (!line) return '';
    const btn = line.querySelector('button[data-a-target="chat-message-username"], .chat-author__display-name, .chat-line__username-container button');
    const name = (btn?.textContent || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    return name;
  } catch (_) { return ''; }
}
function isBotMessage(element) {
  const name = getMessageUsername(element);
  return !!name && BOT_USERNAMES.has(name);
}


 
function buildTranslatorInterface() {
  
  const hiddenContainer = document.createElement('div');
  hiddenContainer.style.display = 'none';
  hiddenContainer.id = 'chat-translator-hidden';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'chat-translation-toggle';
  
  const providerSelect = document.createElement('select');
  providerSelect.id = 'translationProvider';
  
  const microsoftOption = document.createElement('option');
  microsoftOption.value = 'microsoft';
  microsoftOption.selected = true;
  microsoftOption.textContent = 'Microsoft Translator';
  
  const googleOption = document.createElement('option');
  googleOption.value = 'google';
  googleOption.textContent = 'Google Translate';
  
  providerSelect.appendChild(microsoftOption);
  providerSelect.appendChild(googleOption);
  
  const languageSelect = document.createElement('select');
  languageSelect.id = 'chat-language-selector';
  
  supportedLanguages.forEach(lang => {
    const option = document.createElement('option');
    option.value = lang.code;
    option.textContent = lang.name;
    languageSelect.appendChild(option);
  });
  
  const customPrefixInput = document.createElement('input');
  customPrefixInput.type = 'text';
  customPrefixInput.id = 'customPrefix';
  customPrefixInput.placeholder = '[譯]';
  customPrefixInput.maxLength = 20;
  
  const statusDiv = document.createElement('div');
  statusDiv.id = 'chat-translator-status';
  
  hiddenContainer.appendChild(checkbox);
  hiddenContainer.appendChild(providerSelect);
  hiddenContainer.appendChild(languageSelect);
  hiddenContainer.appendChild(customPrefixInput);
  hiddenContainer.appendChild(statusDiv);

  document.body.appendChild(hiddenContainer);
  return hiddenContainer;
}

 
const textUtils = {
  hasEmoji(text) {
    return EMOJI_REGEX.test(text);
  },

  splitText(text, maxLength = 800) {
    if (text.length <= maxLength) return [text];
    
    const parts = [];
    const sentences = text.split(/([.!?]+\s*)/);
    let currentPart = '';
    
    for (const sentence of sentences) {
      if (currentPart.length + sentence.length > maxLength && currentPart.length > 0) {
        parts.push(currentPart.trim());
        currentPart = sentence;
      } else {
        currentPart += sentence;
      }
    }
    
    if (currentPart.trim()) {
      parts.push(currentPart.trim());
    }
    
    return parts;
  },

  processEmojiText(text) {
    const segments = [];
    let textBuffer = '';
    
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const isEmoji = EMOJI_REGEX.test(char);
      
      if (isEmoji) {
        if (textBuffer.trim()) {
          segments.push({ type: 'text', content: textBuffer });
          textBuffer = '';
        }
        segments.push({ type: 'emoji', content: char });
      } else {
        textBuffer += char;
      }
    }
    
    if (textBuffer.trim()) {
      segments.push({ type: 'text', content: textBuffer });
    }
    
    return segments;
  }
};

 
const translationService = {
  _cacheSaveTimer: null,
  _microsoftAuthBroken: false,
  _fallbackToastShown: false,

  cacheKey(text, targetLang, provider) {
    return `${provider}\0${targetLang}\0${text}`;
  },

  noteProvider(text, provider) {
    if (translatorState.providerByText.size >= 1000) {
      translatorState.providerByText.delete(translatorState.providerByText.keys().next().value);
    }
    translatorState.providerByText.set(text, provider);
  },

  getCached(text, targetLang, provider) {
    const key = this.cacheKey(text, targetLang, provider);
    const entry = translatorState.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts > translatorState.cacheTTL) {
      translatorState.cache.delete(key);
      return null;
    }
    translatorState.cache.delete(key);
    translatorState.cache.set(key, entry);
    if (entry.p) this.noteProvider(text, entry.p);
    return entry.v;
  },

  setCached(text, targetLang, provider, value) {
    const key = this.cacheKey(text, targetLang, provider);
    if (translatorState.cache.size >= translatorState.maxCacheSize) {
      const firstKey = translatorState.cache.keys().next().value;
      if (firstKey) translatorState.cache.delete(firstKey);
    }
    translatorState.cache.set(key, { v: value, ts: Date.now(), p: translatorState.providerByText.get(text) || provider });
    this.scheduleCachePersist();
  },

  loadCacheFromStorage() {
    if (translatorState.cacheLoaded) return;
    translatorState.cacheLoaded = true;
    try {
      chrome.storage.local.get([CACHE_STORAGE_KEY], (result) => {
        const entries = result[CACHE_STORAGE_KEY];
        if (!Array.isArray(entries)) return;
        const now = Date.now();
        for (const item of entries) {
          if (!item || item.length !== 2) continue;
          const [key, entry] = item;
          if (entry && now - (entry.ts || 0) <= translatorState.cacheTTL) {
            translatorState.cache.set(key, entry);
          }
        }
      });
    } catch (_) {}
  },

  scheduleCachePersist() {
    if (this._cacheSaveTimer) return;
    this._cacheSaveTimer = setTimeout(() => {
      this._cacheSaveTimer = null;
      try {
        const entries = Array.from(translatorState.cache.entries()).slice(-1500);
        chrome.storage.local.set({ [CACHE_STORAGE_KEY]: entries });
      } catch (_) {}
    }, 15000);
  },

  splitTextsIntoApiBatches(texts) {
    const batches = [];
    let current = [];
    let charCount = 0;

    for (const text of texts) {
      const nextLen = charCount + text.length + 1;
      if (current.length > 0 && (current.length >= API_BATCH_SIZE || nextLen > API_BATCH_MAX_CHARS)) {
        batches.push(current);
        current = [];
        charCount = 0;
      }
      current.push(text);
      charCount += text.length + 1;
    }

    if (current.length > 0) {
      batches.push(current);
    }

    return batches;
  },

  async translateTexts(texts, targetLang, provider = 'microsoft') {
    this.loadCacheFromStorage();
    const protectedByText = new Map();
    const protectedTexts = [];
    for (const text of texts) {
      if (!text || protectedByText.has(text)) continue;
      const p = protectTokens(text);
      protectedByText.set(text, p);
      protectedTexts.push(p.text);
    }
    const inner = await this._translateTextsInner(protectedTexts, targetLang, provider);
    const out = new Map();
    for (const [text, p] of protectedByText) {
      const value = inner.get(p.text);
      out.set(text, value == null ? text : restoreTokens(value, p.tokens));
    }
    return out;
  },

  async _translateTextsInner(texts, targetLang, provider = 'microsoft') {
    const results = new Map();
    const needNetwork = [];
    const needEmoji = [];

    for (const text of texts) {
      if (!text) continue;

      const cached = this.getCached(text, targetLang, provider);
      if (cached !== null) {
        results.set(text, cached);
        continue;
      }

      if (!messageProcessor.shouldTranslate(text)) {
        results.set(text, text);
        this.setCached(text, targetLang, provider, text);
        continue;
      }

      if (textUtils.hasEmoji(text)) {
        if (!needEmoji.includes(text)) needEmoji.push(text);
      } else if (!needNetwork.includes(text)) {
        needNetwork.push(text);
      }
    }

    const waitingOnInflight = [];
    const freshNetwork = [];
    for (const text of needNetwork) {
      const key = this.cacheKey(text, targetLang, provider);
      if (translatorState.inflight.has(key)) {
        waitingOnInflight.push(
          translatorState.inflight.get(key).then((value) => results.set(text, value ?? text)).catch(() => results.set(text, text))
        );
      } else {
        freshNetwork.push(text);
      }
    }
    const apiBatches = this.splitTextsIntoApiBatches(freshNetwork);
    const batchResolvers = new Map();
    for (const text of freshNetwork) {
      const key = this.cacheKey(text, targetLang, provider);
      translatorState.inflight.set(key, new Promise((resolve) => batchResolvers.set(text, resolve)));
    }
    await this.mapWithConcurrency(apiBatches, async (batch) => {
      const inflightKey = `batch:${provider}:${targetLang}:${batch.join(BATCH_TEXT_SEPARATOR)}`;
      let translated;

      if (translatorState.inflight.has(inflightKey)) {
        translated = await translatorState.inflight.get(inflightKey);
      } else {
        const request = this.translateBatchTextsSafe(batch, targetLang, provider).finally(() => {
          translatorState.inflight.delete(inflightKey);
        });
        translatorState.inflight.set(inflightKey, request);
        translated = await request;
      }

      batch.forEach((text, index) => {
        const value = translated[index] ?? text;
        this.setCached(text, targetLang, provider, value);
        results.set(text, value);
        batchResolvers.get(text)?.(value);
        translatorState.inflight.delete(this.cacheKey(text, targetLang, provider));
      });
    }, 2);
    await Promise.all(waitingOnInflight);

    await this.mapWithConcurrency(needEmoji, async (text) => {
      if (results.has(text)) return;
      const value = await this.translateText(text, targetLang, provider);
      results.set(text, value);
    }, 3);

    return results;
  },

  async translateBatchTexts(texts, targetLang, provider = 'microsoft') {
    if (texts.length === 0) return [];
    if (texts.length === 1) {
      return [await this.translateSimple(texts[0], targetLang, provider)];
    }

    if (provider === 'microsoft' && !this._microsoftAuthBroken) {
      try {
        return await this.translateBatchMicrosoft(texts, targetLang);
      } catch (error) {
        this.markMicrosoftUnavailable(error);
        return await this.translateBatchGoogleMessages(texts, targetLang);
      }
    }

    return await this.translateBatchGoogleMessages(texts, targetLang);
  },

  markMicrosoftUnavailable(error) {
    this._microsoftAuthBroken = true;
    if (!this._fallbackToastShown) {
      this._fallbackToastShown = true;
      showUserToast(getFallbackToastText());
    }
    if (error) console.warn('Microsoft Translator unavailable; using Google Translate:', error);
  },

  async mapWithConcurrency(items, worker, concurrency = 6) {
    const results = new Array(items.length);
    let nextIndex = 0;
    const run = async () => {
      while (true) {
        const index = nextIndex++;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
    return results;
  },

  async translateBatchTextsSafe(texts, targetLang, provider = 'microsoft') {
    try {
      return await this.translateBatchTexts(texts, targetLang, provider);
    } catch (error) {
      if (texts.length <= 1) {
        return [await this.translateText(texts[0], targetLang, provider)];
      }

      const mid = Math.ceil(texts.length / 2);
      const left = await this.translateBatchTextsSafe(
        texts.slice(0, mid),
        targetLang,
        provider
      );
      const right = await this.translateBatchTextsSafe(
        texts.slice(mid),
        targetLang,
        provider
      );
      return left.concat(right);
    }
  },

  async translateBatchGoogleMessages(texts, targetLang) {
    return await this.mapWithConcurrency(
      texts,
      (text) => this.translateChunkGoogle(text, targetLang),
      4
    );
  },

  async translateText(text, targetLang, provider = 'microsoft', options = {}) {
    if (text && !options._protected) {
      const p = protectTokens(text);
      if (p.tokens.length) {
        const value = await this.translateText(p.text, targetLang, provider, { ...options, _protected: true });
        return restoreTokens(value, p.tokens);
      }
    }
    const skipCache = options.skipCache === true;
    const cacheKey = this.cacheKey(text, targetLang, provider);
    const inflightKey = skipCache ? `nocache:${cacheKey}` : cacheKey;

    if (!skipCache) {
      const cached = this.getCached(text, targetLang, provider);
      if (cached !== null) {
        return cached;
      }
    }

    if (translatorState.inflight.has(inflightKey)) {
      return translatorState.inflight.get(inflightKey);
    }

    const p = (async () => {
      try {
      let result;
      
      if (textUtils.hasEmoji(text)) {
        result = await this.translateWithEmojis(text, targetLang, provider);
      } else {
        result = await this.translateSimple(text, targetLang, provider);
      }
      
        if (!skipCache) {
          this.setCached(text, targetLang, provider, result);
      }
      return result;
    } catch (error) {
      if (error.message.includes('Network error') || error.message.includes('fetch')) {
        return text;
      }
      if (error.message.includes('timeout')) {
        return text;
      }
      return text;
    } finally {
        translatorState.inflight.delete(inflightKey);
    }
    })();
    translatorState.inflight.set(inflightKey, p);
    return p;
  },

  async translateSimple(text, targetLang, provider = 'microsoft') {
    const chunks = textUtils.splitText(text);
    
    if (chunks.length === 1) {
      return await this.translateChunk(chunks[0], targetLang, provider);
    }
    
    if (provider === 'microsoft') {
      if (this._microsoftAuthBroken) {
        const arr = await this.translateBatchGoogle(chunks, targetLang);
        return arr.join('');
      }

      try {
        const arr = await this.translateBatchMicrosoft(chunks, targetLang);
        return arr.join('');
      } catch (e) {
        this._microsoftAuthBroken = true;
        if (!this._fallbackToastShown) {
          this._fallbackToastShown = true;
          showUserToast(getFallbackToastText());
        }
        const arr = await this.translateBatchGoogle(chunks, targetLang);
        return arr.join('');
      }
    }

    const arr = await this.translateBatchGoogle(chunks, targetLang);
    return arr.join('');
  },

  async translateWithEmojis(text, targetLang, provider = 'microsoft') {
    const segments = textUtils.processEmojiText(text);
    let result = '';
    
    for (const segment of segments) {
      if (segment.type === 'emoji') {
        result += segment.content;
      } else {
        const translated = await this.translateChunk(segment.content, targetLang, provider);
        result += translated;
      }
    }
    
    return result;
  },

  async translateChunk(chunk, targetLang, provider = 'microsoft') {
    if (provider !== 'microsoft' && provider !== 'google') provider = 'microsoft';
    if (provider === 'microsoft') {
      if (this._microsoftAuthBroken) {
        return await this.translateChunkGoogle(chunk, targetLang);
      }

      try {
        return await this.translateChunkMicrosoft(chunk, targetLang);
      } catch (e) {
        this._microsoftAuthBroken = true;
        if (!this._fallbackToastShown) {
          this._fallbackToastShown = true;
          showUserToast(getFallbackToastText());
        }
        return await this.translateChunkGoogle(chunk, targetLang);
      }
    }

    return await this.translateChunkGoogle(chunk, targetLang);
  },

  async translateBatchGoogle(chunks, targetLang) {
    return await this.mapWithConcurrency(
      chunks,
      (chunk) => this.translateChunkGoogle(chunk, targetLang),
      4
    );
  },

  async translateBatchMicrosoft(chunks, targetLang) {
    const params = new URLSearchParams({
      from: '',
      to: targetLang,
      isEnterpriseClient: 'false'
    });
    const url = `https://edge.microsoft.com/translate/translatetext?${params.toString()}`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chunks),
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Microsoft Translation API error: ${response.status} ${response.statusText}: ${errorText}`);
      }

      const data = await response.json();
      if (!Array.isArray(data) || data.length !== chunks.length) {
        throw new Error('Invalid Microsoft translation response format');
      }

      chunks.forEach((chunk) => this.noteProvider(chunk, 'microsoft'));
      return data.map((item) => item?.translations?.[0]?.text ?? '');
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Microsoft translation request timeout');
      }
      if (error.name === 'TypeError' && error.message.includes('fetch')) {
        throw new Error('Network error: Unable to connect to Microsoft translation service');
      }
      throw error;
    }
  },

  async translateChunkGoogle(chunk, targetLang) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(chunk)}`;
    
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
        
        signal: AbortSignal.timeout(10000)
      });
      
      if (!response.ok) {
        throw new Error(`Translation API error: ${response.status} ${response.statusText}`);
      }
      
      const data = await response.json();
      
      if (!data || !data[0] || !Array.isArray(data[0])) {
        throw new Error('Invalid translation response format');
      }
      
      this.noteProvider(chunk, 'google');
      return data[0].map(item => item[0]).join('');
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Translation request timeout');
      }
      if (error.name === 'TypeError' && error.message.includes('fetch')) {
        throw new Error('Network error: Unable to connect to translation service');
      }
      throw error;
    }
  },

  async translateChunkMicrosoft(chunk, targetLang) {
    const [translation] = await this.translateBatchMicrosoft([chunk], targetLang);
    return translation;
  },

  isSameLanguageCode(detectedLang, targetLang) {
    const languageMapping = {
      'zh': ['zh-cn', 'zh-tw', 'zh-hans', 'zh-hant'],
      'zh-cn': ['zh', 'zh-cn', 'zh-hans'],
      'zh-tw': ['zh', 'zh-tw', 'zh-hant'],
      'zh-hans': ['zh', 'zh-cn', 'zh-hans'],
      'zh-hant': ['zh', 'zh-tw', 'zh-hant'],
      'en': ['en', 'en-us', 'en-gb'],
      'ja': ['ja', 'ja-jp'],
      'ko': ['ko', 'ko-kr'],
      'es': ['es', 'es-es', 'es-mx'],
      'fr': ['fr', 'fr-fr', 'fr-ca'],
      'de': ['de', 'de-de'],
      'ru': ['ru', 'ru-ru'],
      'pt': ['pt', 'pt-br', 'pt-pt'],
      'it': ['it', 'it-it'],
      'ar': ['ar', 'ar-sa'],
      'hi': ['hi', 'hi-in'],
      'th': ['th', 'th-th'],
      'vi': ['vi', 'vi-vn'],
      'id': ['id', 'id-id'],
      'ms': ['ms', 'ms-my'],
      'tl': ['tl', 'fil'],
      'tr': ['tr', 'tr-tr'],
      'pl': ['pl', 'pl-pl'],
      'nl': ['nl', 'nl-nl'],
      'sv': ['sv', 'sv-se'],
      'da': ['da', 'da-dk'],
      'no': ['no', 'nb', 'nb-no'],
      'fi': ['fi', 'fi-fi'],
      'cs': ['cs', 'cs-cz'],
      'hu': ['hu', 'hu-hu'],
      'ro': ['ro', 'ro-ro'],
      'bg': ['bg', 'bg-bg'],
      'hr': ['hr', 'hr-hr'],
      'sk': ['sk', 'sk-sk'],
      'sl': ['sl', 'sl-si'],
      'et': ['et', 'et-ee'],
      'lv': ['lv', 'lv-lv'],
      'lt': ['lt', 'lt-lt'],
      'el': ['el', 'el-gr'],
      'he': ['he', 'he-il'],
      'fa': ['fa', 'fa-ir'],
      'ur': ['ur', 'ur-pk'],
      'bn': ['bn', 'bn-bd'],
      'ta': ['ta', 'ta-in'],
      'te': ['te', 'te-in'],
      'ml': ['ml', 'ml-in'],
      'kn': ['kn', 'kn-in'],
      'gu': ['gu', 'gu-in'],
      'pa': ['pa', 'pa-in'],
      'mr': ['mr', 'mr-in'],
      'ne': ['ne', 'ne-np'],
      'si': ['si', 'si-lk'],
      'my': ['my', 'my-mm'],
      'km': ['km', 'km-kh'],
      'lo': ['lo', 'lo-la'],
      'ka': ['ka', 'ka-ge'],
      'am': ['am', 'am-et'],
      'sw': ['sw', 'sw-ke'],
      'zu': ['zu', 'zu-za'],
      'af': ['af', 'af-za'],
      'sq': ['sq', 'sq-al'],
      'mk': ['mk', 'mk-mk'],
      'sr': ['sr', 'sr-rs'],
      'bs': ['bs', 'bs-ba'],
      'uk': ['uk', 'uk-ua'],
      'be': ['be', 'be-by'],
      'kk': ['kk', 'kk-kz'],
      'ky': ['ky', 'ky-kg'],
      'uz': ['uz', 'uz-uz'],
      'tg': ['tg', 'tg-tj'],
      'mn': ['mn', 'mn-mn'],
      'az': ['az', 'az-az'],
      'ku': ['ku', 'ku-tr'],
      'ps': ['ps', 'ps-af'],
      'sd': ['sd', 'sd-pk'],
      'so': ['so', 'so-so']
    };
    
    const detectedVariants = languageMapping[detectedLang] || [detectedLang];
    const targetVariants = languageMapping[targetLang] || [targetLang];
    
    return detectedVariants.some(detected => 
      targetVariants.some(target => 
        detected.toLowerCase() === target.toLowerCase()
      )
    );
  },

  generateTraceId() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }
};

 
const chatScrollState = {
  boundRoot: null,
  handler: null,
  pinned: true,
  lastScrollTop: 0,
  scrollRaf: 0,
  compensateRaf: 0,
  pendingPinnedRoot: null
};

function withSelfMutation(fn) {
  translatorState.selfMutating += 1;
  try {
    return fn();
  } finally {
    translatorState.watcher?.takeRecords?.();
    queueMicrotask(() => {
      translatorState.watcher?.takeRecords?.();
      translatorState.selfMutating = Math.max(0, translatorState.selfMutating - 1);
    });
  }
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

function findChatScrollRoot(element) {
  const cached = chatScrollState.boundRoot;
  if (cached?.isConnected && element && cached.contains(element)) return cached;
  let node = element?.parentElement || null;
  for (let depth = 0; node && depth < 12; depth += 1, node = node.parentElement) {
    if (node.clientHeight >= 80) {
      const overflowY = getComputedStyle(node).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
        return node;
      }
    }
  }
  return null;
}

function ensureChatScrollTracking(root) {
  if (!root || chatScrollState.boundRoot === root) return;
  if (chatScrollState.boundRoot && chatScrollState.handler) {
    chatScrollState.boundRoot.removeEventListener('scroll', chatScrollState.handler);
  }
  chatScrollState.boundRoot = root;
  chatScrollState.lastScrollTop = root.scrollTop;
  chatScrollState.pinned = root.scrollHeight - root.scrollTop - root.clientHeight <= 8;
  chatScrollState.handler = () => {
    if (chatScrollState.scrollRaf) return;
    chatScrollState.scrollRaf = requestAnimationFrame(() => {
      chatScrollState.scrollRaf = 0;
      const distance = root.scrollHeight - root.scrollTop - root.clientHeight;
      if (distance <= 8) {
        chatScrollState.pinned = true;
      } else if (root.scrollTop < chatScrollState.lastScrollTop - 2) {
        chatScrollState.pinned = false;
      }
      chatScrollState.lastScrollTop = root.scrollTop;
    });
  };
  root.addEventListener('scroll', chatScrollState.handler, { passive: true });
}

function chatMessageRow(element) {
  return element?.closest?.('.chat-line__message, [data-a-target="chat-line-message"], .chat-line__status, li') || element;
}

function captureChatScroll(elements) {
  const list = (Array.isArray(elements) ? elements : [elements]).filter((el) => el?.isConnected);
  if (!list.length) return null;
  const root = findChatScrollRoot(list[0]);
  if (!root) return null;
  ensureChatScrollTracking(root);
  if (chatScrollState.pinned && chatScrollState.boundRoot === root) {
    return { root, pinned: true, rows: [] };
  }
  const distance = root.scrollHeight - root.scrollTop - root.clientHeight;
  const pinned = chatScrollState.pinned || distance <= 8;
  if (pinned) return { root, pinned: true, rows: [] };
  const rootTop = root.getBoundingClientRect().top;
  return {
    root,
    rootTop,
    scrollHeight: root.scrollHeight,
    pinned: false,
    rows: list.map((el) => {
      const row = chatMessageRow(el);
      const rect = row.getBoundingClientRect();
      return { row, height: rect.height, bottom: rect.bottom };
    })
  };
}

function compensateChatScroll(capture) {
  if (!capture?.root?.isConnected) return;
  const root = capture.root;
  if (capture.pinned) {
    chatScrollState.pendingPinnedRoot = root;
    if (chatScrollState.compensateRaf) return;
    chatScrollState.compensateRaf = setTimeout(() => {
      chatScrollState.compensateRaf = 0;
      const target = chatScrollState.pendingPinnedRoot;
      chatScrollState.pendingPinnedRoot = null;
      if (!target?.isConnected || !chatScrollState.pinned) return;
      target.scrollTop = target.scrollHeight;
      chatScrollState.lastScrollTop = target.scrollTop;
    }, 120);
    return;
  }
  if (root.scrollHeight === capture.scrollHeight) return;
  let aboveDelta = 0;
  capture.rows.forEach(({ row, height, bottom }) => {
    if (row?.isConnected && bottom <= capture.rootTop + 1) {
      aboveDelta += row.getBoundingClientRect().height - height;
    }
  });
  if (aboveDelta !== 0) {
    root.scrollTop += aboveDelta;
    chatScrollState.lastScrollTop = root.scrollTop;
  }
}

const shouldTranslateMemo = new Map();
const messageProcessor = {
  shouldTranslate(text, targetLang = translatorState.targetLang) {
    const memoKey = `${targetLang}\0${text}`;
    const memoHit = shouldTranslateMemo.get(memoKey);
    if (memoHit !== undefined) return memoHit;
    const result = this.shouldTranslateUncached(text, targetLang);
    if (shouldTranslateMemo.size >= 500) {
      shouldTranslateMemo.delete(shouldTranslateMemo.keys().next().value);
    }
    shouldTranslateMemo.set(memoKey, result);
    return result;
  },

  shouldTranslateUncached(text, targetLang = translatorState.targetLang) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    const compact = trimmed.replace(/\s/g, '');
    const isOnlyAsciiLetters = /^[A-Za-z]+$/.test(compact);
    const isShortAsciiWord = isOnlyAsciiLetters && compact.length <= 3;
    if (/^\d+$/.test(trimmed) || /^!\S+$/.test(trimmed) || isShortAsciiWord) return false;
    const stripped = trimmed.replace(PROTECT_REGEX, ' ').replace(/__TSN\d+__/g, ' ');
    const letters = stripped.match(/[\p{L}]/gu) || [];
    if (letters.length < 2) return false;
    const source = detectSourceLang(stripped);
    if (source && isSameAsTarget(source, targetLang)) return false;
    return true;
  },

  applyTranslation(element, originalText, translation, targetLang, options = {}) {
    if (!element || !element.isConnected || !element.parentNode) {
      return;
    }

    if (this.shouldShowTranslation(originalText, translation, targetLang)) {
      this.createTranslatedMessage(element, originalText, translation, targetLang, options);
    } else {
      const scrollCapture = options.skipScrollCompensation ? null : captureChatScroll(element);
      withSelfMutation(() => {
        element.textContent = originalText;
        this.removeTooltip(element);
      });
      compensateChatScroll(scrollCapture);
    }
  },

  restoreTranslationIfCached(element, options = {}) {
    if (!element?.isConnected || element.classList.contains('translated-message')) {
      return false;
    }

    const cached = translatorState.translatedElements.get(element);
    const originalText = cached?.originalText || element.dataset.tsnOriginal;
    const translation = cached?.translation || element.dataset.tsnTranslation;
    const targetLang = element.dataset.tsnTargetLang || translatorState.targetLang;

    if (!originalText || !translation) return false;

    this.createTranslatedMessage(element, originalText, translation, targetLang, options);
    return true;
  },

  async processMessages(elements, targetLang, provider = 'microsoft') {
    const items = [];

    for (const element of elements) {
    const originalText = translatorState.originalTexts.get(element);
    if (!originalText || !element || !element.isConnected || !element.parentNode) {
        continue;
    }

    if ((!translatorState.translateBots && isBotMessage(element)) || !this.shouldTranslate(originalText, targetLang)) {
      if (element.textContent !== originalText) {
        withSelfMutation(() => { element.textContent = originalText; });
      }
        continue;
    }

      items.push({ element, originalText });
    }
      
    if (items.length === 0) {
        return;
      }
      
    try {
      const texts = items.map((item) => item.originalText);
      const translations = await translationService.translateTexts(texts, targetLang, provider);

      const scrollCapture = captureChatScroll(items.map((item) => item.element));
      for (let i = 0; i < items.length; i += DOM_APPLY_CHUNK) {
        const chunk = items.slice(i, i + DOM_APPLY_CHUNK);
        withSelfMutation(() => {
          for (const { element, originalText } of chunk) {
            const translation = translations.get(originalText) ?? originalText;
            this.applyTranslation(element, originalText, translation, targetLang, { skipScrollCompensation: true });
          }
        });
        if (i + DOM_APPLY_CHUNK < items.length) await nextFrame();
      }
      compensateChatScroll(scrollCapture);
    } catch (error) {
      console.warn('Batch message translation failed:', error);

      const scrollCapture = captureChatScroll(items.map((item) => item.element));
      for (let i = 0; i < items.length; i += DOM_APPLY_CHUNK) {
        const chunk = items.slice(i, i + DOM_APPLY_CHUNK);
        withSelfMutation(() => {
          for (const { element, originalText } of chunk) {
            if (element && element.parentNode) {
              element.textContent = originalText;
              this.removeTooltip(element);
            }
          }
        });
        if (i + DOM_APPLY_CHUNK < items.length) await nextFrame();
      }
      compensateChatScroll(scrollCapture);
    }
  },

  async processMessage(element, targetLang, provider = 'microsoft') {
    await this.processMessages([element], targetLang, provider);
  },

  shouldShowTranslation(originalText, translation, targetLang) {    
    if (!translation || translation.trim() === '') {
      return false;
    }
    
    if (originalText.toLowerCase().trim() === translation.toLowerCase().trim()) {
      return false;
    }
    
    if (this.isSameLanguage(originalText, translation, targetLang)) {
      return false;
    }
    
    return true;
  },

  isSameLanguage(originalText, translation, targetLang) {    
    const original = originalText.toLowerCase().trim();
    const translated = translation.toLowerCase().trim();
    
    if (original === translated) {
      return true;
    }
    
    const originalClean = original.replace(PUNCTUATION_REGEX, '').trim();
    const translatedClean = translated.replace(PUNCTUATION_REGEX, '').trim();
    
    if (originalClean === translatedClean) {
      return true;
    }
    
    const originalHasNonAscii = NON_ASCII_REGEX.test(original);
    const translatedHasNonAscii = NON_ASCII_REGEX.test(translated);
    if (!originalHasNonAscii && !translatedHasNonAscii && original.length > 0) {
      const lengthDiff = Math.abs(original.length - translated.length) / original.length;
      if (lengthDiff < 0.1) {
        return true;
      }
    }
    
    return false;
  },

  createTranslatedMessage(element, originalText, translation, targetLang, options = {}) {
    if (!element || !element.parentNode) {
      return;
    }

    const scrollCapture = options.skipScrollCompensation ? null : captureChatScroll(element);
    this.detachTranslationState(element);
    
    if (translatorState.translatedElements.size >= translatorState.maxTranslatedElements) {
      const oldestElement = translatorState.translatedElements.keys().next().value;
      if (oldestElement) {
        if (oldestElement.isConnected) {
          this.evictTranslationMaps(oldestElement);
        } else {
          this.removeTranslatedElement(oldestElement);
        }
      }
    }
    
    try {
      withSelfMutation(() => {
      const actualProvider = translatorState.providerByText.get(originalText) || translatorState.provider;
      const style = ['replace', 'inline'].includes(translatorState.displayStyle) ? translatorState.displayStyle : 'replace';
      element.dataset.tsnProvider = actualProvider;
      element.dataset.tsnOriginal = originalText;
      element.dataset.tsnTranslation = translation;
      element.dataset.tsnTargetLang = targetLang;
      element.dataset.tsnDisplayStyle = style;
      if (style === 'inline') {
        if (element.textContent !== originalText) element.textContent = originalText;
      } else {
        const replaced = `${getTranslationPrefix(targetLang)} ${translation}`;
        if (element.textContent !== replaced) element.textContent = replaced;
      }
      if (element.className !== 'translated-message text-fragment') {
        element.className = 'translated-message text-fragment';
      }
      
      translatorState.originalTexts.set(element, originalText);
      translatorState.translatedElements.set(element, {
        originalText,
        translation,
        timestamp: Date.now()
      });
      });
    } catch (error) {
      console.error('Error creating translated message:', error);
      withSelfMutation(() => { element.textContent = originalText; });
    }
    compensateChatScroll(scrollCapture);
  },

  cancelTooltipHide() {
    if (translatorState.tooltipHideTimer) {
      clearTimeout(translatorState.tooltipHideTimer);
      translatorState.tooltipHideTimer = null;
    }
  },

  scheduleTooltipHide() {
    this.cancelTooltipHide();
    translatorState.tooltipHideTimer = setTimeout(() => {
      translatorState.tooltipHideTimer = null;
      if (translatorState.tooltipOver) return;
      const anchor = translatorState.tooltipAnchor;
      if (anchor?.isConnected && anchor.matches(':hover')) return;
      this.hideTooltip();
    }, 400);
  },

  showTooltip(event, text, anchorElement) {
    this.cancelTooltipHide();
    this.hideTooltip(false);
    
    const fullOriginalText = text || '';
    const anchor = anchorElement || event?.currentTarget || event?.target;
    if (!anchor) return;
    
    const tooltip = document.createElement('div');
    tooltip.id = 'translation-tooltip';
    tooltip.className = 'original-text-tooltip';
    tooltip.textContent = fullOriginalText;
    
    const rect = anchor.getBoundingClientRect();
    tooltip.style.left = (rect.left + rect.width / 2) + 'px';
    tooltip.style.top = (rect.bottom + 6) + 'px';
    tooltip.style.transform = 'translateX(-50%)';
    
    document.body.appendChild(tooltip);
    translatorState.tooltipAnchor = anchor;
    translatorState.tooltipOver = false;
    
    tooltip.addEventListener('mouseenter', () => {
      translatorState.tooltipOver = true;
      this.cancelTooltipHide();
    });
    tooltip.addEventListener('mouseleave', () => {
      translatorState.tooltipOver = false;
      this.scheduleTooltipHide();
    });
  },

  hideTooltip(resetAnchor = true) {
    this.cancelTooltipHide();
    if (resetAnchor) {
      translatorState.tooltipOver = false;
      translatorState.tooltipAnchor = null;
    }

    const tooltip = document.getElementById('translation-tooltip');
    if (tooltip?.parentNode) {
      tooltip.parentNode.removeChild(tooltip);
    }
  },

  
  forceHideAllTooltips() {
    this.hideTooltip();
    
    const existingTooltips = document.querySelectorAll('.original-text-tooltip');
    existingTooltips.forEach(tooltip => {
      if (tooltip.parentNode) {
        tooltip.parentNode.removeChild(tooltip);
      }
    });
  },

  evictTranslationMaps(element) {
    if (!element) return;
    translatorState.originalTexts.delete(element);
    translatorState.translatedElements.delete(element);
  },

  removeTranslatedElement(element, options = {}) {
    if (!element) return;

    const scrollCapture = options.skipScrollCompensation ? null : captureChatScroll(element);
    translatorState.originalTexts.delete(element);
    translatorState.translatedElements.delete(element);
    
    const handler = element._translationHandler;
    if (handler) {
      element.removeEventListener('mouseenter', handler.mouseenter);
      element.removeEventListener('mouseleave', handler.mouseleave);
      delete element._translationHandler;
    }
    
    const original = element.dataset.tsnOriginal || translatorState.originalTexts.get(element) || stripTranslationPrefix(element.textContent);
    withSelfMutation(() => {
      if (element.textContent !== original) element.textContent = original;
      element.className = 'text-fragment';
      element.style.position = '';
      element.style.display = '';
      delete element.dataset.tsnOriginal;
      delete element.dataset.tsnTranslation;
      delete element.dataset.tsnTargetLang;
      delete element.dataset.tsnDisplayStyle;
    });
    compensateChatScroll(scrollCapture);
  },

  detachTranslationState(element) {
    const tooltip = document.getElementById('translation-tooltip');
    const shouldPreserve =
      tooltip &&
      translatorState.tooltipAnchor &&
      translatorState.tooltipAnchor !== element;
    if (!shouldPreserve) this.hideTooltip();
    translatorState.originalTexts.delete(element);
    translatorState.translatedElements.delete(element);
  },

  bindTooltipDelegation() {
    if (translatorState.tooltipDelegationBound) return;
    translatorState.tooltipDelegationBound = true;
    document.addEventListener('mouseover', (e) => {
      const el = e.target?.closest?.('.translated-message');
      if (!el || el.contains(e.relatedTarget)) return;
      if (el.dataset.tsnDisplayStyle && el.dataset.tsnDisplayStyle !== 'replace') return;
      const stored = translatorState.translatedElements.get(el);
      const original = stored?.originalText || el.dataset.tsnOriginal;
      if (original) this.showTooltip(e, original, el);
    }, { passive: true });
    document.addEventListener('mouseout', (e) => {
      const el = e.target?.closest?.('.translated-message');
      if (!el || el.contains(e.relatedTarget)) return;
      const tooltip = document.getElementById('translation-tooltip');
      if (e.relatedTarget && tooltip && (e.relatedTarget === tooltip || tooltip.contains(e.relatedTarget))) return;
      this.scheduleTooltipHide();
    }, { passive: true });
  },

  removeTooltip(element) {
    element.classList.remove('translated-message');

    const tooltip = document.getElementById('translation-tooltip');
    const shouldPreserve =
      tooltip &&
      translatorState.tooltipAnchor &&
      translatorState.tooltipAnchor !== element;

    if (!shouldPreserve) {
      this.hideTooltip();
    }
    
    const tooltipInElement = element.querySelector('.original-text-tooltip');
    if (tooltipInElement) {
      tooltipInElement.remove();
    }
    
    const handler = element._translationHandler;
    if (handler) {
      element.removeEventListener('mouseenter', handler.mouseenter);
      element.removeEventListener('mouseleave', handler.mouseleave);
      delete element._translationHandler;
    }
    
    translatorState.originalTexts.delete(element);
    translatorState.translatedElements.delete(element);
    
    const restoreText = element.dataset.tsnOriginal || stripTranslationPrefix(element.textContent);
    if (element.textContent !== restoreText) element.textContent = restoreText;
    element.className = 'text-fragment';
    element.style.position = '';
    element.style.display = '';
    delete element.dataset.tsnOriginal;
    delete element.dataset.tsnTranslation;
    delete element.dataset.tsnTargetLang;
    delete element.dataset.tsnDisplayStyle;
  },

  cleanup() {
    const scrollCapture = captureChatScroll([...translatorState.translatedElements.keys()]);
    withSelfMutation(() => {
      for (const [, element] of [...translatorState.translatedElements.entries()].map(([el, data]) => [data, el])) {
        this.removeTranslatedElement(element, { skipScrollCompensation: true });
      }
    });
    compensateChatScroll(scrollCapture);
    
    translatorState.inflight.clear();
    translatorState.originalTexts.clear();
    translatorState.translatedElements.clear();
    this.forceHideAllTooltips();
  }
};

 
const messageQueue = {
  enqueue(element) {
    if (!element || translatorState.queuedElements.has(element)) return;
    if (element.classList?.contains?.('translated-message')) return;

    const liveText = element.textContent;
    if (!liveText || hasTranslationPrefix(liveText)) return;
    if (element.dataset?.tsnTranslation && liveText.includes(element.dataset.tsnTranslation)) return;
    if (!translatorState.translateBots && isBotMessage(element)) return;

    const existingText = translatorState.originalTexts.get(element);
    if (existingText != null) {
      if (existingText === liveText) {
        if (element.classList.contains('translated-message')) return;
      } else if (translatorState.translatedElements.has(element)) {
        messageProcessor.removeTranslatedElement(element);
      }
    }

    translatorState.seenFragments.add(element);
    translatorState.originalTexts.set(element, liveText);
    translatorState.queuedElements.add(element);
    translatorState.messageQueue.push(element);

    if (translatorState.messageQueue.length > MAX_TRANSLATION_QUEUE_SIZE) {
      const overflow = translatorState.messageQueue.length - MAX_TRANSLATION_QUEUE_SIZE;
      const dropped = translatorState.messageQueue.splice(0, overflow);
      dropped.forEach((el) => translatorState.queuedElements.delete(el));
    }

    this.scheduleDrain();
  },

  scheduleDrain() {
    if (document.hidden) return;
    this.drain();
  },

  async drain() {
    if (translatorState.queueProcessing || !translatorState.enabled || document.hidden) {
      return;
    }

    translatorState.queueProcessing = true;

    while (translatorState.enabled && !document.hidden && translatorState.messageQueue.length > 0) {
      const batch = translatorState.messageQueue.splice(
        Math.max(0, translatorState.messageQueue.length - TRANSLATION_QUEUE_BATCH),
        TRANSLATION_QUEUE_BATCH
      );
      batch.forEach((el) => translatorState.queuedElements.delete(el));
      await messageProcessor.processMessages(
        batch,
        translatorState.targetLang,
        translatorState.provider
      );

      if (translatorState.messageQueue.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, TRANSLATION_QUEUE_DELAY_MS));
      }
    }

    translatorState.queueProcessing = false;

    if (translatorState.enabled && translatorState.messageQueue.length > 0 && !document.hidden) {
      this.scheduleDrain();
    }
  },

  clear() {
    translatorState.messageQueue.length = 0;
    translatorState.queuedElements.clear();
  }
};

function titleElementHasRichMarkup(el) {
  if (!el) return false;
  return !!el.querySelector('a, span, div');
}

function stripTitleTranslationMarkup(el) {
  if (!el) return;
  el.querySelectorAll('.tsn-bilingual-translation').forEach((node) => node.remove());
  el.querySelectorAll('br.tsn-bilingual-break').forEach((node) => node.remove());
}

function getLivePlainWithoutTranslation(el) {
  if (!el) return '';
  const clone = el.cloneNode(true);
  stripTitleTranslationMarkup(clone);
  return (clone.textContent || '').trim();
}

function getElementSourcePlain(el) {
  if (!el) return '';
  const stored = (el.dataset.tsnOriginal || '').trim();
  const stripped = getLivePlainWithoutTranslation(el);
  if (stored) {
    if (!stripped || stored === stripped || stripped.startsWith(stored)) {
      return stored;
    }
  }
  return stripped || stored;
}

function getLiveTitleState(el) {
  if (!el) return { plain: '', html: null };

  const clone = el.cloneNode(true);
  stripTitleTranslationMarkup(clone);
  const plain = (clone.textContent || '').trim();
  const html = titleElementHasRichMarkup(clone) ? clone.innerHTML : null;
  return { plain, html };
}

function isStreamTitleContentReady(plain) {
  const text = String(plain || '').trim();
  if (text.length < 2) return false;
  if (STREAM_TITLE_PLACEHOLDER_RE.test(text)) return false;
  return true;
}

function isTitleTranslationRendered(el) {
  return el?.dataset?.tsnTranslated === '1' && !!el.querySelector('.tsn-bilingual-translation');
}

function isTitleTranslationStale(el) {
  return el?.dataset?.tsnTranslated === '1' && !el.querySelector('.tsn-bilingual-translation');
}

function createBilingualTranslator(options) {
  const {
    findElement,
    readPlainText,
    watchElement,
    preserveMarkup = false,
    skipCache = false,
    isContentReady = null,
    retryMs = PAGE_TEXT_RETRY_MS,
    maxRetries = PAGE_TEXT_MAX_RETRIES,
    skipBodyObserver = false
  } = options;

  return {
    _attachedElement: null,
    _attachedChannel: null,
    _elementObserver: null,
    _bodyObserver: null,
    _bodyObserverDebounceTimer: null,
    _retryCount: 0,
    _translating: false,
    _contentWaitTimer: null,
    _contentWaitAttempts: 0,
    _elementRepairTimer: null,
    _waitTimer: null,
    _bodyObserverStartedAt: 0,
    _repairTimes: [],
    _selfMutating: false,

    withSelfMute(fn) {
      this._selfMutating = true;
      try { return fn(); } finally {
        this._elementObserver?.takeRecords?.();
        queueMicrotask(() => {
          this._elementObserver?.takeRecords?.();
          this._selfMutating = false;
        });
      }
    },

    repairBudgetOk() {
      const now = Date.now();
      this._repairTimes = this._repairTimes.filter((t) => now - t < 10000);
      if (this._repairTimes.length >= 10) return false;
      this._repairTimes.push(now);
      return true;
    },

    escapeHtml(text) {
      return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    },

    readPlain(el) {
      return readPlainText.call(this, el);
    },

    findElement() {
      return findElement();
    },

    hasReadyContent(plain) {
      return !isContentReady || isContentReady(plain);
    },

    clearContentWait() {
      if (this._contentWaitTimer) {
        clearTimeout(this._contentWaitTimer);
        this._contentWaitTimer = null;
      }
      this._contentWaitAttempts = 0;
    },

    scheduleContentWait(el) {
      if (!isContentReady || !el?.isConnected) return;
      if (this._contentWaitTimer) return;
      if (this._contentWaitAttempts >= STREAM_TITLE_CONTENT_MAX_ATTEMPTS) return;

      this._contentWaitAttempts += 1;
      this._contentWaitTimer = setTimeout(() => {
        this._contentWaitTimer = null;
        if (!translatorState.enabled || !routeDetector.isChatPage()) return;
        if (!el.isConnected) return;

        const live = preserveMarkup
          ? getLiveTitleState(el)
          : { plain: getLivePlainWithoutTranslation(el), html: null };
        if (this.hasReadyContent(live.plain)) {
          this._contentWaitAttempts = 0;
          this.attachToElement(el);
          return;
        }

        this.syncIfSourceChanged(el);
        this.scheduleContentWait(el);
      }, STREAM_TITLE_CONTENT_POLL_MS);
    },

    applyOriginalContent(el, plain, html) {
      if (!el || !plain) return;
      this.withSelfMute(() => {
        if (preserveMarkup && html) {
          el.innerHTML = html;
        } else {
          el.textContent = plain;
        }
        el.title = plain;
        el.dataset.tsnOriginal = plain;
        if (preserveMarkup && html) {
          el.dataset.tsnOriginalHtml = html;
        } else {
          delete el.dataset.tsnOriginalHtml;
        }
      });
    },

    resetElement(el, { restoreOriginal = true } = {}) {
      if (!el) return;

      const attrTitle = (el.getAttribute('title') || '').trim();
      const stored = el.dataset.tsnOriginal;
      const storedHtml = el.dataset.tsnOriginalHtml;
      const wasTranslated = el.dataset.tsnTranslated === '1';

      delete el.dataset.tsnTranslated;
      delete el.dataset.tsnOriginal;
      delete el.dataset.tsnOriginalHtml;
      delete el.dataset.tsnTranslation;

      if (restoreOriginal && stored != null) {
        this.applyOriginalContent(el, stored, storedHtml || null);
        return;
      }

      if (preserveMarkup) {
        const live = getLiveTitleState(el);
        if (live.plain) {
          this.applyOriginalContent(el, live.plain, live.html);
        }
        return;
      }

      let live = '';
      if (attrTitle && !attrTitle.includes('\n')) {
        live = attrTitle;
      } else if (wasTranslated && el.querySelector('.tsn-bilingual-translation')) {
        live = (el.childNodes[0]?.textContent || stored || '').trim();
      } else {
        live = (el.textContent || stored || '').trim();
      }

      if (live) {
        el.textContent = live;
        el.title = live;
      }
    },

    isTranslationRendered(el) {
      return isTitleTranslationRendered(el);
    },

    isTranslationStale(el) {
      return isTitleTranslationStale(el);
    },

    repairStaleTranslation(el) {
      if (!el?.isConnected || !this.isTranslationStale(el)) return false;
      if (!this.repairBudgetOk()) return false;

      const stored = (el.dataset.tsnOriginal || '').trim();
      const cachedTranslation = (el.dataset.tsnTranslation || '').trim();
      const live = preserveMarkup ? getLiveTitleState(el) : { plain: stored, html: null };

      if (live.plain && stored && live.plain !== stored) {
        delete el.dataset.tsnTranslated;
        delete el.dataset.tsnTranslation;
        return false;
      }

      if (preserveMarkup && live.html) {
        el.dataset.tsnOriginalHtml = live.html;
      }

      if (
        stored &&
        cachedTranslation &&
        messageProcessor.shouldShowTranslation(stored, cachedTranslation, translatorState.targetLang)
      ) {
        this.renderBilingual(el, stored, cachedTranslation);
        return true;
      }

      delete el.dataset.tsnTranslated;
      delete el.dataset.tsnTranslation;
      this._translating = false;
      if (stored && this.hasReadyContent(stored)) {
        this.translateElement(el);
      }
      return true;
    },

    scheduleElementRepair(el) {
      if (this._elementRepairTimer) {
        clearTimeout(this._elementRepairTimer);
      }
      this._elementRepairTimer = setTimeout(() => {
        this._elementRepairTimer = null;
        if (!el?.isConnected || !translatorState.enabled) return;
        if (this.repairStaleTranslation(el)) return;
        this.syncIfSourceChanged(el);
      }, 80);
    },

    syncIfSourceChanged(el) {
      if (!el?.isConnected || !translatorState.enabled) return false;
      if (this.repairStaleTranslation(el)) return true;

      const live = preserveMarkup
        ? getLiveTitleState(el)
        : { plain: getLivePlainWithoutTranslation(el), html: null };
      const source = live.plain;
      const stored = (el.dataset.tsnOriginal || '').trim();
      if (!source || source === stored) {
        if (this.isTranslationStale(el)) {
          this.repairStaleTranslation(el);
          return true;
        }
        if (isContentReady && source && !this.hasReadyContent(source)) {
          this.scheduleContentWait(el);
        }
        return false;
      }

      if (!this.hasReadyContent(source)) {
        this.scheduleContentWait(el);
        return false;
      }

      delete el.dataset.tsnTranslated;
      delete el.dataset.tsnTranslation;
      this.applyOriginalContent(el, source, live.html);
      this._translating = false;
      this.translateElement(el);
      return true;
    },

    renderBilingual(el, original, translation) {
      if (!messageProcessor.shouldShowTranslation(original, translation, translatorState.targetLang)) {
        const html = el.dataset.tsnOriginalHtml || null;
        this.applyOriginalContent(el, original, html);
        delete el.dataset.tsnTranslated;
        delete el.dataset.tsnTranslation;
        return;
      }

      if (this._elementObserver) {
        this._elementObserver.disconnect();
        this._elementObserver = null;
      }

      const originalHtml = el.dataset.tsnOriginalHtml;
      if (preserveMarkup && originalHtml) {
        el.innerHTML =
          `${originalHtml}<br class="tsn-bilingual-break">` +
          `<span class="tsn-bilingual-translation">${this.escapeHtml(translation)}</span>`;
      } else {
        el.innerHTML =
          `${this.escapeHtml(original)}<br class="tsn-bilingual-break">` +
          `<span class="tsn-bilingual-translation">${this.escapeHtml(translation)}</span>`;
      }
      el.title = `${original}\n${translation}`;
      el.dataset.tsnOriginal = original;
      el.dataset.tsnTranslation = translation;
      el.dataset.tsnTranslated = '1';

      if (watchElement) {
        watchElement.call(this, el);
      }

      if (preserveMarkup) {
        requestAnimationFrame(() => {
          if (el.isConnected && this.isTranslationStale(el)) {
            this.repairStaleTranslation(el);
          }
        });
      }
    },

    async translateElement(el) {
      if (!el?.isConnected || !translatorState.enabled) return;

      if (
        el.dataset.tsnTranslated === '1' &&
        this.isTranslationRendered(el) &&
        (el.dataset.tsnTranslation || '').trim()
      ) {
        const stored = (el.dataset.tsnOriginal || '').trim();
        const live = getLivePlainWithoutTranslation(el);
        if (!live || live === stored) {
          return;
        }
      }

      const original = getElementSourcePlain(el);
      if (!original) return;

      if (!messageProcessor.shouldTranslate(original)) {
        const html = el.dataset.tsnOriginalHtml || null;
        this.applyOriginalContent(el, original, html);
        delete el.dataset.tsnTranslated;
        return;
      }

      if (!el.dataset.tsnOriginal) {
        el.dataset.tsnOriginal = original;
      }

      if (this._translating) return;
      this._translating = true;

      try {
        const translation = await translationService.translateText(
          original,
          translatorState.targetLang,
          translatorState.provider,
          { skipCache }
        );

        if (!el.isConnected || getElementSourcePlain(el) !== original) {
          return;
        }

        if (!el.isConnected) return;

        if (messageProcessor.shouldShowTranslation(original, translation, translatorState.targetLang)) {
          if (preserveMarkup && el.dataset.tsnOriginalHtml) {
            const live = getLiveTitleState(el);
            if (live.html) el.dataset.tsnOriginalHtml = live.html;
          }
          this.renderBilingual(el, original, translation);
        } else {
          const html = el.dataset.tsnOriginalHtml || null;
          this.applyOriginalContent(el, original, html);
          delete el.dataset.tsnTranslated;
        }
      } catch (_) {
        const html = el.dataset.tsnOriginalHtml || null;
        this.applyOriginalContent(el, original, html);
      } finally {
        this._translating = false;
      }
    },

    stopBodyObserver() {
      if (this._bodyObserverDebounceTimer) {
        clearTimeout(this._bodyObserverDebounceTimer);
        this._bodyObserverDebounceTimer = null;
      }
      if (this._bodyObserver) {
        this._bodyObserver.disconnect();
        this._bodyObserver = null;
      }
    },

    stopObservers() {
      if (this._elementObserver) {
        this._elementObserver.disconnect();
        this._elementObserver = null;
      }
      this.stopBodyObserver();
    },

    attachToElement(el) {
      if (!el?.isConnected) return false;

      const extraTranslations = el.querySelectorAll('.tsn-bilingual-translation');
      if (extraTranslations.length > 1) {
        const stored = (el.dataset.tsnOriginal || getLivePlainWithoutTranslation(el)).trim();
        const cached = (el.dataset.tsnTranslation || '').trim();
        if (stored && cached) {
          if (messageProcessor.shouldShowTranslation(stored, cached, translatorState.targetLang)) {
            this.renderBilingual(el, stored, cached);
          } else {
            const html = el.dataset.tsnOriginalHtml || null;
            this.applyOriginalContent(el, stored, html);
            delete el.dataset.tsnTranslated;
            delete el.dataset.tsnTranslation;
          }
          this._attachedElement = el;
          this._attachedChannel = routeDetector.getChannelFromPath();
          return true;
        }
      }

      const channel = routeDetector.getChannelFromPath();
      const live = preserveMarkup
        ? getLiveTitleState(el)
        : { plain: getLivePlainWithoutTranslation(el), html: null };
      const livePlain = live.plain;
      const stored = (el.dataset.tsnOriginal || '').trim();
      const contentReady = this.hasReadyContent(livePlain);

      if (this._attachedElement && this._attachedElement !== el) {
        this.resetElement(this._attachedElement, { restoreOriginal: false });
      } else if (this._attachedElement === el && channel === this._attachedChannel) {
        if (livePlain === stored && this.isTranslationRendered(el)) {
          const cached = (el.dataset.tsnTranslation || '').trim();
          if (cached && !messageProcessor.shouldShowTranslation(stored, cached, translatorState.targetLang)) {
            const html = el.dataset.tsnOriginalHtml || null;
            this.applyOriginalContent(el, stored, html);
            delete el.dataset.tsnTranslated;
            delete el.dataset.tsnTranslation;
          }
          this.clearContentWait();
          this.stopBodyObserver();
          return true;
        }
        if (this.isTranslationStale(el) && this.repairStaleTranslation(el)) {
          this.clearContentWait();
          this.stopBodyObserver();
          return true;
        }
        if (livePlain === stored && !contentReady) {
          this.scheduleContentWait(el);
          return false;
        }
        if (livePlain === stored && contentReady) {
          if (!this.isTranslationRendered(el)) {
            delete el.dataset.tsnTranslated;
            delete el.dataset.tsnTranslation;
            this.translateElement(el);
          }
          this.clearContentWait();
          this.stopBodyObserver();
          return true;
        }
        this.resetElement(el, { restoreOriginal: false });
      }

      this._attachedElement = el;
      this._attachedChannel = channel;
      this._retryCount = 0;

      if (watchElement) {
        watchElement.call(this, el);
      }

      if (!contentReady) {
        this.scheduleContentWait(el);
        return false;
      }

      this.clearContentWait();
      el.dataset.tsnOriginal = livePlain;
      el.title = livePlain;
      if (preserveMarkup && live.html) {
        el.dataset.tsnOriginalHtml = live.html;
      }
      delete el.dataset.tsnTranslated;
      delete el.dataset.tsnTranslation;
      this.translateElement(el);
      this.stopBodyObserver();
      return true;
    },

    watchForElementInDom() {
      if (this._bodyObserver) return;
      if (this._attachedElement?.isConnected) return;
      this._bodyObserverStartedAt = Date.now();

      this._bodyObserver = new MutationObserver(() => {
        if (this._bodyObserverDebounceTimer) return;
        this._bodyObserverDebounceTimer = setTimeout(() => {
          this._bodyObserverDebounceTimer = null;
          if (!translatorState.enabled || !routeDetector.isChatPage()) { this.stopBodyObserver(); return; }
          if (this._attachedElement?.isConnected) { this.stopBodyObserver(); return; }
          if (Date.now() - this._bodyObserverStartedAt > 30000) { this.stopBodyObserver(); return; }

          const el = findElement();
          if (!el || el === this._attachedElement) return;

          if (this.attachToElement(el)) this.stopBodyObserver();
        }, BODY_OBSERVER_DEBOUNCE_MS);
      });

      this._bodyObserver.observe(document.body, { childList: true, subtree: true });
    },

    waitForElement() {
      if (!translatorState.enabled || !routeDetector.isChatPage()) return;
      if (this._attachedElement?.isConnected && this.isTranslationRendered(this._attachedElement)) return;

      const el = findElement();
      if (el && this.attachToElement(el)) {
        return;
      }

      if (!skipBodyObserver) {
        this.watchForElementInDom();
      }

      if (this._waitTimer || this._retryCount >= maxRetries) {
        return;
      }

      this._retryCount += 1;
      this._waitTimer = setTimeout(() => {
        this._waitTimer = null;
        this.waitForElement();
      }, retryMs);
    },

    start() {
      if (!translatorState.enabled || !routeDetector.isChatPage()) return;
      if (!skipBodyObserver) {
        this.watchForElementInDom();
      }
      this.waitForElement();
    },

    stop() {
      this.stopObservers();
      this.clearContentWait();
      if (this._waitTimer) { clearTimeout(this._waitTimer); this._waitTimer = null; }
      if (this._elementRepairTimer) {
        clearTimeout(this._elementRepairTimer);
        this._elementRepairTimer = null;
      }
      if (this._attachedElement) {
        this.resetElement(this._attachedElement, { restoreOriginal: false });
        this._attachedElement = null;
      }
      this._attachedChannel = null;
      this._retryCount = 0;
      this._translating = false;
    },

    restartForNavigation() {
      this.stop();
      this.start();
    }
  };
}

const streamTitleTranslator = createBilingualTranslator({
  preserveMarkup: true,
  skipCache: true,
  isContentReady: isStreamTitleContentReady,
  retryMs: STREAM_TITLE_RETRY_MS,
  maxRetries: STREAM_TITLE_MAX_RETRIES,

  findElement() {
    const nodes = document.querySelectorAll(STREAM_TITLE_SELECTOR);
    for (const node of nodes) {
      if (!node?.isConnected) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return node;
      }
    }
    return null;
  },

  readPlainText(el) {
    if (!el) return '';
    if (el.dataset.tsnTranslated === '1' && el.dataset.tsnOriginal) {
      return el.dataset.tsnOriginal.trim();
    }
    const live = getLiveTitleState(el).plain;
    if (live) return live;
    const attrTitle = (el.getAttribute('title') || '').trim();
    if (attrTitle && !attrTitle.includes('\n')) {
      return attrTitle;
    }
    return '';
  },

  watchElement(el) {
    if (this._elementObserver) {
      this._elementObserver.disconnect();
    }

    this._elementObserver = new MutationObserver(() => {
      if (!translatorState.enabled || this._selfMutating) return;
      this.scheduleElementRepair(el);
    });

    this._elementObserver.observe(el, {
      attributes: true,
      attributeFilter: ['title'],
      childList: true,
      characterData: true,
      subtree: true
    });
  }
});

const channelAboutTranslator = createBilingualTranslator({
  skipBodyObserver: true,
  findElement() {
    const panel = document.querySelector(ABOUT_PANEL_SELECTOR);
    if (!panel?.isConnected) return null;

    const content = panel.querySelector('.about-section__panel--content') || panel;
    const paragraphs = content.querySelectorAll('p[dir="auto"]');

    for (const p of paragraphs) {
      if (!p?.isConnected) continue;
      if (p.closest('a, .social-media-link')) continue;
      if (p.querySelector('a, svg')) continue;

      const text = getElementSourcePlain(p);
      if (text.length < 8) continue;
      if (/^\d[\d.,]*\s*(万|億|k|m)?\s*(名)?追隨者/i.test(text)) continue;
      if (/^[\d.,]+\s*(followers?|追隨者)/i.test(text)) continue;

      const rect = p.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return p;
      }
    }
    return null;
  },

  readPlainText(el) {
    return getElementSourcePlain(el);
  },

  watchElement(el) {
    if (this._elementObserver) {
      this._elementObserver.disconnect();
    }

    this._elementObserver = new MutationObserver(() => {
      if (!translatorState.enabled || this._selfMutating) return;
      this.scheduleElementRepair(el);
    });

    this._elementObserver.observe(el, {
      childList: true,
      characterData: true,
      subtree: true
    });
  }
});

const pageTextTranslators = {
  start() {
    streamTitleTranslator.start();
    channelAboutTranslator.start();
  },

  stop() {
    streamTitleTranslator.stop();
    channelAboutTranslator.stop();
  },

  restartForNavigation() {
    streamTitleTranslator.restartForNavigation();
    channelAboutTranslator.restartForNavigation();
  },

  waitForAll() {
    streamTitleTranslator.waitForElement();
    channelAboutTranslator.waitForElement();
  },

  findTitleElement() {
    return streamTitleTranslator.findElement();
  },

  findAboutElement() {
    const attached = channelAboutTranslator._attachedElement;
    if (attached?.isConnected && attached.closest(ABOUT_PANEL_SELECTOR)) {
      return attached;
    }
    return channelAboutTranslator.findElement();
  }
};
 
const chatMonitor = {
  _containerRetries: 0,
  _visibilityBound: false,
  _navObserver: null,
  _navObserverDebounceTimer: null,
  _attachedContainer: null,
  _scrollRoot: null,
  _scrollHandler: null,
  _scrollDebounceTimer: null,
  _started: false,
  _waitTimer: null,
  _lastVisibleScanAt: 0,

  findChatContainer() {
    if (this._attachedContainer?.isConnected) return this._attachedContainer;
    for (const selector of CHAT_CONTAINER_SELECTORS) {
      const nodes = document.querySelectorAll(selector);
      let fallbackNode = null;
      for (const node of nodes) {
        if (!node?.isConnected) continue;
        if (!fallbackNode) fallbackNode = node;
        if (nodes.length === 1) return node;
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return node;
        }
      }
      if (fallbackNode) return fallbackNode;
    }
    return null;
  },

  stopNavObserver() {
    if (this._navObserverDebounceTimer) {
      clearTimeout(this._navObserverDebounceTimer);
      this._navObserverDebounceTimer = null;
    }
    if (this._navObserver) {
      this._navObserver.disconnect();
      this._navObserver = null;
    }
  },

  unbindScrollHandler() {
    if (this._scrollDebounceTimer) {
      clearTimeout(this._scrollDebounceTimer);
      this._scrollDebounceTimer = null;
    }
    if (this._scrollRoot && this._scrollHandler) {
      this._scrollRoot.removeEventListener('scroll', this._scrollHandler);
    }
    this._scrollRoot = null;
    this._scrollHandler = null;
  },

  bindScrollHandler(chatContainer) {
    if (!chatContainer?.isConnected) return;

    const scrollRoot =
      chatContainer.closest('.scrollable-area') ||
      chatContainer.closest('[data-a-target="chat-scroller"]') ||
      chatContainer.parentElement;
    if (!scrollRoot) return;
    if (this._scrollRoot === scrollRoot && this._scrollHandler) return;
    this.unbindScrollHandler();

    this._scrollRoot = scrollRoot;
    this._scrollHandler = () => {
      if (!translatorState.enabled) return;
      if (this._scrollDebounceTimer) clearTimeout(this._scrollDebounceTimer);
      this._scrollDebounceTimer = setTimeout(() => {
        this._scrollDebounceTimer = null;
        if (!translatorState.enabled || document.hidden) return;
        this.processExistingMessages(true);
        messageQueue.scheduleDrain();
      }, 400);
    };
    scrollRoot.addEventListener('scroll', this._scrollHandler, { passive: true });
  },

  attachToContainer(chatContainer) {
    if (!chatContainer?.isConnected) return false;

    if (this._attachedContainer === chatContainer && translatorState.watcher) {
      this.bindScrollHandler(chatContainer);
      return true;
    }

    if (translatorState.watcher) {
      translatorState.watcher.disconnect();
      translatorState.watcher = null;
    }

    this._attachedContainer = chatContainer;
    this.stopNavObserver();
    this.setupChatObserver(chatContainer);
    this.bindScrollHandler(chatContainer);
    this.processExistingMessages();
    messageQueue.scheduleDrain();
    return true;
  },

  resetForNavigation() {
    this.stopNavObserver();
    this.unbindScrollHandler();
    if (this._waitTimer) { clearTimeout(this._waitTimer); this._waitTimer = null; }
    this._attachedContainer = null;
    this._containerRetries = 0;

    if (translatorState.mutationDebounceTimer) {
      clearTimeout(translatorState.mutationDebounceTimer);
      translatorState.mutationDebounceTimer = null;
    }
    translatorState.pendingMutations = [];

    if (translatorState.watcher) {
      translatorState.watcher.disconnect();
      translatorState.watcher = null;
    }

    messageQueue.clear();
    messageProcessor.cleanup();
  },

  start() {
    this.startMaintenanceTimers();
    this.bindVisibilityHandler();
    if (this._started && translatorState.watcher && this._attachedContainer?.isConnected) return;
    this._started = true;
    this.waitForChatContainer();
    pageTextTranslators.start();
  },

  restartForNavigation() {
    if (!translatorState.enabled) return;
    this.resetForNavigation();
    this.waitForChatContainer();
    pageTextTranslators.restartForNavigation();
  },

  bindVisibilityHandler() {
    if (this._visibilityBound) return;
    this._visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && translatorState.enabled) {
        const container = this.findChatContainer();
        if (
          container &&
          (
            !translatorState.watcher ||
            !this._attachedContainer?.isConnected ||
            this._attachedContainer !== container
          )
        ) {
          this.attachToContainer(container);
        } else if (!container && !translatorState.watcher) {
          this.waitForChatContainer();
        }

        messageQueue.scheduleDrain();
        pageTextTranslators.waitForAll();
      }
    });
  },
  
  waitForChatContainer() {
    if (!translatorState.enabled || !routeDetector.isChatPage()) return;
    if (this._attachedContainer?.isConnected && translatorState.watcher) return;

    const chatContainer = this.findChatContainer();
    if (chatContainer && this.attachToContainer(chatContainer)) {
      return;
    }

    this.watchForChatContainer();

    if (this._waitTimer || this._containerRetries >= CHAT_CONTAINER_MAX_RETRIES) {
      return;
    }

    this._containerRetries += 1;
    this._waitTimer = setTimeout(() => {
      this._waitTimer = null;
      this.waitForChatContainer();
    }, CHAT_CONTAINER_RETRY_MS);
  },

  watchForChatContainer() {
    if (this._navObserver || !translatorState.enabled || !routeDetector.isChatPage()) return;

    const startedAt = Date.now();
    this._navObserver = new MutationObserver(() => {
      if (this._navObserverDebounceTimer) return;
      this._navObserverDebounceTimer = setTimeout(() => {
        this._navObserverDebounceTimer = null;
        if (!translatorState.enabled) {
          this.stopNavObserver();
          return;
        }

        const container = this.findChatContainer();
        if (container && this.attachToContainer(container)) {
          return;
        }

        if (Date.now() - startedAt > CHAT_NAV_OBSERVER_MAX_MS) {
          this.stopNavObserver();
        }
      }, BODY_OBSERVER_DEBOUNCE_MS);
    });

    this._navObserver.observe(document.body, { childList: true, subtree: true });
  },
  
  setupChatObserver(chatContainer) {
    messageProcessor.bindTooltipDelegation();
    translatorState.watcher = new MutationObserver((mutations) => {
      if (translatorState.selfMutating > 0) return;
      translatorState.pendingMutations.push(...mutations);
      if (translatorState.pendingMutations.length > 150) {
        translatorState.pendingMutations.splice(0, translatorState.pendingMutations.length - 150);
      }
      if (translatorState.mutationDebounceTimer) return;
      translatorState.mutationDebounceTimer = setTimeout(() => {
        translatorState.mutationDebounceTimer = null;
        const batch = translatorState.pendingMutations;
        translatorState.pendingMutations = [];
        this.handleMutations(batch);
      }, MUTATION_DEBOUNCE_MS);
    });

    translatorState.watcher.observe(chatContainer, {
      childList: true,
      subtree: true,
      characterData: true
    });
  },

  handleMutations(mutations, attempt = 0) {
      if (translatorState.selfMutating > 0) {
        if (attempt < 3) setTimeout(() => this.handleMutations(mutations, attempt + 1), 50);
        return;
      }
      const deadline = performance.now() + 8;
      const seenHosts = new Set();
      const removedFragments = [];
      let index = 0;
      for (; index < mutations.length; index++) {
        if (index > 0 && performance.now() > deadline) break;
        const mutation = mutations[index];
        if (mutation.type === 'characterData') {
          const host = mutation.target?.parentElement?.closest?.(CHAT_FRAGMENT_SELECTOR);
          if (!host || seenHosts.has(host)) continue;
          seenHosts.add(host);
          if (host.classList.contains('translated-message')) continue;
          if (host.dataset?.tsnTranslation && host.textContent.includes(host.dataset.tsnTranslation)) continue;
          if (translatorState.originalTexts.get(host) === host.textContent) continue;
          translatorState.seenFragments.delete(host);
          if (!messageProcessor.restoreTranslationIfCached(host)) {
            this.processNewMessage(host);
          }
          continue;
        }
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.classList?.contains('tsn-source-badge')) return;
            if (node.classList?.contains('tsn-chat-translation-inline')) return;
            if (node.classList?.contains('translated-message')) return;
            this.processNewMessage(node);
            return;
          }
          if (node.nodeType === Node.TEXT_NODE) {
            const host = node.parentElement?.closest?.(CHAT_FRAGMENT_SELECTOR);
            if (!host || seenHosts.has(host)) return;
            seenHosts.add(host);
            if (!messageProcessor.restoreTranslationIfCached(host)) {
              this.processNewMessage(host);
            }
          }
        });

        mutation.removedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (node.classList?.contains('tsn-source-badge')) return;
          if (node.matches?.(`${CHAT_FRAGMENT_SELECTOR}, .translated-message`)) {
            removedFragments.push(node);
          }
          node.querySelectorAll?.(`${CHAT_FRAGMENT_SELECTOR}, .translated-message`)?.forEach((el) => {
            removedFragments.push(el);
          });
        });
      }
      if (removedFragments.length) {
        const fragments = [...new Set(removedFragments)];
        requestAnimationFrame(() => {
          for (const el of fragments) {
            if (!el.isConnected) {
              messageProcessor.evictTranslationMaps(el);
              translatorState.queuedElements.delete(el);
              continue;
            }
            if (messageProcessor.restoreTranslationIfCached(el)) continue;
            if (el.classList.contains('translated-message')) continue;
            if (!hasTranslationPrefix(el.textContent || '')) {
              messageQueue.enqueue(el);
            }
          }
        });
      }
      if (index < mutations.length) {
        const rest = mutations.slice(index);
        setTimeout(() => this.handleMutations(rest, attempt), 0);
      }
  },
  stop() {
    this._started = false;
    this.resetForNavigation();
    this.stopMaintenanceTimers();
    pageTextTranslators.stop();
  },

  startMaintenanceTimers() {
    if (!translatorState.cleanupInterval) {
      translatorState.cleanupInterval = setInterval(() => {
        if (!translatorState.enabled) return;

        const now = Date.now();
        const expired = [];
        translatorState.cache.forEach((entry, key) => {
          if (!entry || now - (entry.ts || 0) > translatorState.cacheTTL) {
            expired.push(key);
          }
        });
        expired.forEach((k) => translatorState.cache.delete(k));

        const disconnectedElements = [];
        translatorState.originalTexts.forEach((_, el) => {
          if (!el || !el.isConnected) {
            disconnectedElements.push(el);
          }
        });
        disconnectedElements.forEach((el) => {
          translatorState.originalTexts.delete(el);
          translatorState.translatedElements.delete(el);
        });

        while (translatorState.originalTexts.size > translatorState.maxOriginalTexts) {
          const oldest = translatorState.originalTexts.keys().next().value;
          if (!oldest) break;
          if (oldest.isConnected) {
            messageProcessor.evictTranslationMaps(oldest);
          } else {
            messageProcessor.removeTranslatedElement(oldest);
          }
        }
      }, 30000);
    }

    if (!translatorState.reinitInterval) {
      translatorState.reinitInterval = setInterval(() => {
        if (!document.hidden && translatorState.enabled && routeDetector.isChatPage()) {
          const container = chatMonitor.findChatContainer();
          if (!container) {
            if (!translatorState.watcher) {
              chatMonitor.waitForChatContainer();
            }
          } else if (chatMonitor._attachedContainer !== container || !translatorState.watcher) {
            chatMonitor.attachToContainer(container);
          }
          chatMonitor.reconcileVisibleTranslations();

          const channel = routeDetector.getChannelFromPath();
          const titleEl = pageTextTranslators.findTitleElement();
          if (titleEl) {
            if (
              titleEl !== streamTitleTranslator._attachedElement ||
              channel !== streamTitleTranslator._attachedChannel
            ) {
              streamTitleTranslator.attachToElement(titleEl);
            } else if (titleEl.dataset.tsnTranslated !== '1') {
              streamTitleTranslator.syncIfSourceChanged(titleEl);
              if (!isStreamTitleContentReady(streamTitleTranslator.readPlain(titleEl))) {
                streamTitleTranslator.scheduleContentWait(titleEl);
              } else {
                streamTitleTranslator.attachToElement(titleEl);
              }
            } else if (streamTitleTranslator.isTranslationStale(titleEl)) {
              streamTitleTranslator.repairStaleTranslation(titleEl);
            }
          } else {
            streamTitleTranslator.waitForElement();
          }
          const aboutEl = pageTextTranslators.findAboutElement();
          if (aboutEl) {
            if (
              aboutEl !== channelAboutTranslator._attachedElement ||
              channel !== channelAboutTranslator._attachedChannel
            ) {
              channelAboutTranslator.attachToElement(aboutEl);
            } else if (channelAboutTranslator.isTranslationStale(aboutEl)) {
              channelAboutTranslator.repairStaleTranslation(aboutEl);
            } else if (aboutEl.dataset.tsnTranslated !== '1') {
              channelAboutTranslator.syncIfSourceChanged(aboutEl);
            }
          }
          if (!titleEl) {
            streamTitleTranslator.waitForElement();
          } else if (!aboutEl) {
            channelAboutTranslator.waitForElement();
          }
        }
      }, TRANSLATOR_REINIT_MS);
    }
  },

  stopMaintenanceTimers() {
    if (translatorState.cleanupInterval) {
      clearInterval(translatorState.cleanupInterval);
      translatorState.cleanupInterval = null;
    }

    if (translatorState.reinitInterval) {
      clearInterval(translatorState.reinitInterval);
      translatorState.reinitInterval = null;
    }
  },

  processExistingMessages(visibleOnly = false) {
    if (visibleOnly) {
      const now = Date.now();
      if (now - this._lastVisibleScanAt < 1500) return;
      if (translatorState.messageQueue.length > 60) return;
      this._lastVisibleScanAt = now;
    }
    const container = this._attachedContainer?.isConnected ? this._attachedContainer : this.findChatContainer();
    if (!container) return;
    const messages = container.querySelectorAll(CHAT_FRAGMENT_SELECTOR);
    let candidates = [];
    if (visibleOnly) {
      const root = findChatScrollRoot(container) || container;
      const rootRect = root.getBoundingClientRect();
      let scanned = 0;
      for (let i = messages.length - 1; i >= 0 && scanned < 240; i--) {
        if (candidates.length >= CHAT_BACKLOG_TRANSLATE_MAX) break;
        const el = messages[i];
        if (el.classList.contains('translated-message') || translatorState.seenFragments.has(el)) continue;
        scanned += 1;
        const rect = el.getBoundingClientRect();
        if (rect.bottom >= rootRect.top && rect.top <= rootRect.bottom) candidates.push(el);
        else if (rect.bottom < rootRect.top) break;
      }
      candidates.reverse();
    } else {
      for (let i = Math.max(0, messages.length - CHAT_BACKLOG_TRANSLATE_MAX); i < messages.length; i++) {
        candidates.push(messages[i]);
      }
    }
    const restores = [];
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (!el || el.classList.contains('translated-message')) continue;
      if (el.dataset?.tsnTranslation) {
        restores.push(el);
        continue;
      }
      if (translatorState.seenFragments.has(el)) continue;
      messageQueue.enqueue(el);
    }
    if (restores.length) {
      const scrollCapture = captureChatScroll(restores);
      withSelfMutation(() => {
        restores.forEach((el) => messageProcessor.restoreTranslationIfCached(el, { skipScrollCompensation: true }));
      });
      compensateChatScroll(scrollCapture);
    }
  },

  reconcileVisibleTranslations() {
    const lost = [];
    translatorState.translatedElements.forEach((data, el) => {
      if (el?.isConnected && !el.classList.contains('translated-message') && data?.originalText && data?.translation) {
        lost.push([el, data]);
      }
    });
    if (!lost.length) return;
    const scrollCapture = captureChatScroll(lost.map(([el]) => el));
    withSelfMutation(() => {
      lost.forEach(([el, data]) => {
        messageProcessor.createTranslatedMessage(
          el,
          data.originalText,
          data.translation,
          el.dataset.tsnTargetLang || translatorState.targetLang,
          { skipScrollCompensation: true }
        );
      });
    });
    compensateChatScroll(scrollCapture);
  },

  processNewMessage(node) {
    if (node.matches?.(CHAT_FRAGMENT_SELECTOR)) {
      if (!messageProcessor.restoreTranslationIfCached(node)) {
        messageQueue.enqueue(node);
      }
      return;
    }

    const fragments = node.querySelectorAll?.(CHAT_FRAGMENT_SELECTOR);
    if (!fragments?.length) return;
    fragments.forEach((msg) => {
      if (!messageProcessor.restoreTranslationIfCached(msg)) {
        messageQueue.enqueue(msg);
      }
    });
  }
};

 
const controlSystem = {
  init() {
    appBootstrap.ensureBootstrapped();
    const hiddenContainer = document.getElementById('chat-translator-hidden');
    if (hiddenContainer) {
    this.setupEventListeners(hiddenContainer);
    }
    this.loadSettings();
  },

  setupEventListeners(hiddenContainer) {
    const toggleSwitch = hiddenContainer.querySelector('#chat-translation-toggle');
    const languageSelector = hiddenContainer.querySelector('#chat-language-selector');
    const providerSelector = hiddenContainer.querySelector('#translationProvider');
    const statusElement = hiddenContainer.querySelector('#chat-translator-status');

    toggleSwitch.addEventListener('change', (e) => {
      translatorState.enabled = e.target.checked === true;
      this.updateTranslationState();
      this.updateStatus(statusElement);
    });

    languageSelector.addEventListener('change', (e) => {
      translatorState.targetLangSetting = e.target.value;
      translatorState.targetLang = e.target.value;
      if (translatorState.enabled) {
        pageTextTranslators.restartForNavigation();
        this.updateTranslationState();
      }
      this.saveSettings();
    });

    if (providerSelector) {
      providerSelector.addEventListener('change', (e) => {
        translatorState.provider = e.target.value;
        if (translatorState.enabled) {
          pageTextTranslators.restartForNavigation();
          this.updateTranslationState();
        }
        this.saveSettings();
      });
    }
    
    const customPrefixInput = hiddenContainer.querySelector('#customPrefix');
    if (customPrefixInput) {
      customPrefixInput.addEventListener('input', () => {
        this.saveSettings();
      });
      
      customPrefixInput.addEventListener('blur', () => {
        this.saveSettings();
      });
    }

    
  },

  updateTranslationState() {
    if (translatorState.enabled) {
      routeDetector.init();
      routeDetector.currentPath = window.location.pathname;
      routeDetector.currentChannel = routeDetector.getChannelFromPath();
      chatMonitor.start();
      routeDetector.scheduleDelayedTitleSetup();
      routeDetector.scheduleRouteCheck();
    } else {
      chatMonitor.stop();
      routeDetector.teardown();
    }
  },

  updateStatus(statusElement) {
    if (translatorState.enabled) {
      const langName = supportedLanguages.find(l => l.code === translatorState.targetLang)?.name || translatorState.targetLang;
      statusElement.textContent = `Translating to ${langName}`;
      statusElement.className = 'translator-status active';
    } else {
      statusElement.textContent = 'Translation is inactive';
      statusElement.className = 'translator-status inactive';
    }
  },

  saveSettings() {
    const customPrefixInput = document.querySelector('#customPrefix');
    const providerSelector = document.querySelector('#translationProvider');
    let customPrefix = customPrefixInput ? customPrefixInput.value : '';
    let provider = providerSelector ? providerSelector.value : 'microsoft';
    
    

    translatorState.customPrefix = customPrefix;
    
    tsnSafe(()=>chrome.storage.local.set({
      chatTranslationSettings: {
        enabled: translatorState.enabled,
        provider: provider,
        language: translatorState.targetLangSetting || 'auto',
        customPrefix: customPrefix,
        customPrefixRaw: true,
        displayStyle: translatorState.displayStyle,
        translateBots: translatorState.translateBotsPreference === true,
        inputPreview: translatorState.inputPreviewManualOff !== true,
        inputPreviewManualOff: translatorState.inputPreviewManualOff === true
      }
    }));
  },

  loadSettings() {
    tsnSafe(()=>chrome.storage.local.get(['chatTranslationSettings', 'tsn_pro_unlocked'], (result) => {
      result = result || {};
      const settings = result.chatTranslationSettings || {};
      translatorState.proUnlocked = result.tsn_pro_unlocked === true;
      
      
      translatorState.enabled = settings.enabled === true;
      translatorState.targetLangSetting = settings.language || 'auto';
      translatorState.targetLang = resolveTargetLang(settings.language);
      translatorState.provider = settings.provider || 'microsoft';
      translatorState.customPrefix = migrateLegacyCustomPrefix(settings.customPrefix, settings.customPrefixRaw);
      translatorState.displayStyle = ['replace', 'inline'].includes(settings.displayStyle) ? settings.displayStyle : 'replace';
      translatorState.translateBotsPreference = settings.translateBots === true;
      translatorState.translateBots = translatorState.translateBotsPreference || !translatorState.proUnlocked;
      translatorState.inputPreviewManualOff = settings.inputPreviewManualOff === true;
      translatorState.inputPreview = !translatorState.inputPreviewManualOff;
      
      
      const toggleSwitch = document.querySelector('#chat-translation-toggle');
      const languageSelector = document.querySelector('#chat-language-selector');
      const providerSelector = document.querySelector('#translationProvider');
      const statusElement = document.querySelector('#chat-translator-status');
      const customPrefixInput = document.querySelector('#customPrefix');

      if (toggleSwitch && languageSelector) {
        toggleSwitch.checked = translatorState.enabled === true;
        languageSelector.value = translatorState.targetLang;
        
        if (providerSelector) {
          providerSelector.value = translatorState.provider;
        }
        
        if (customPrefixInput) {
          customPrefixInput.value = translatorState.customPrefix;
        }
        
        this.updateTranslationState();
        this.updateStatus(statusElement);
      }
    }));
  }
};

 
const routeDetector = {
  currentPath: window.location.pathname,
  currentChannel: null,
  routeChangeTimer: null,
  pathnamePollInterval: null,
  active: false,

  getChannelFromPath(path = window.location.pathname) {
    const segment = path.split('/').filter(Boolean)[0];
    if (!segment) return null;
    const blocked = new Set([
      'directory', 'browse', 'following', 'search', 'videos', 'settings',
      'subscriptions', 'inventory', 'wallet', 'p', 'downloads', 'turbo'
    ]);
    if (blocked.has(segment.toLowerCase())) return null;
    return segment.toLowerCase();
  },
  
  init() {
    if (this.active) return;
    this.active = true;
    this.currentPath = window.location.pathname;
    this.currentChannel = this.getChannelFromPath(this.currentPath);
    this.setupPathWatcher();
    this.setupVisibilityChangeListener();
    this.setupPathnamePolling();
  },

  teardown() {
    if (!this.active) return;
    this.active = false;
    if (this.routeChangeTimer) {
      clearTimeout(this.routeChangeTimer);
      this.routeChangeTimer = null;
    }
    if (this.pathnamePollInterval) {
      clearInterval(this.pathnamePollInterval);
      this.pathnamePollInterval = null;
    }
  },

  setupPathnamePolling() {
    if (this.pathnamePollInterval) return;
    this.pathnamePollInterval = setInterval(() => {
      this.scheduleRouteCheck();
    }, ROUTE_POLL_MS);
  },
  
  setupPathWatcher() {
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;
    
    history.pushState = function(...args) {
      originalPushState.apply(history, args);
      routeDetector.scheduleRouteCheck();
    };
    
    history.replaceState = function(...args) {
      originalReplaceState.apply(history, args);
      routeDetector.scheduleRouteCheck();
    };
    
    window.addEventListener('popstate', () => {
      routeDetector.scheduleRouteCheck();
    });
  },
  
  setupVisibilityChangeListener() {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        this.scheduleRouteCheck();
      }
    });
  },

  scheduleRouteCheck() {
    if (!this.active) return;

    if (this.routeChangeTimer) {
      clearTimeout(this.routeChangeTimer);
    }
    this.routeChangeTimer = setTimeout(() => {
      this.routeChangeTimer = null;
      this.handleRouteChange();
    }, ROUTE_CHANGE_DEBOUNCE_MS);
  },
  
  handleRouteChange() {
    if (!this.active) return;

    const newPath = window.location.pathname;
    const newChannel = this.getChannelFromPath(newPath);
    const pathChanged = newPath !== this.currentPath;
    const channelChanged = newChannel !== this.currentChannel;

    if (pathChanged || channelChanged) {
      this.currentPath = newPath;
      this.currentChannel = newChannel;
      this.reinitializeTranslator();
    }
  },
  
  scheduleDelayedTitleSetup() {
    if (!translatorState.enabled || !this.isChatPage()) return;

    streamTitleTranslator._attachedChannel = null;
    channelAboutTranslator._attachedChannel = null;

    [500, 2000, 5000].forEach((delay) => {
      setTimeout(() => {
        if (!translatorState.enabled || !this.isChatPage()) return;
        pageTextTranslators.waitForAll();
      }, delay);
    });
  },

  reinitializeTranslator() {
    if (!translatorState.enabled) return;

    streamTitleTranslator._attachedChannel = null;
    channelAboutTranslator._attachedChannel = null;
    chatMonitor.restartForNavigation();

    if (!this.isChatPage()) {
      chatMonitor.stop();
      return;
    }

    setTimeout(() => {
      if (translatorState.enabled && this.isChatPage()) {
        chatMonitor.waitForChatContainer();
      }
    }, 300);

    this.scheduleDelayedTitleSetup();
  },
  
  isChatPage() {
    const path = window.location.pathname;
    return path.length > 1 &&
           !path.startsWith('/directory') &&
           !path.startsWith('/browse') &&
           !path.startsWith('/following') &&
           !path.startsWith('/search');
  }
};


const inputPreview = {
  bar: null, input: null, timer: null, seq: 0, translated: '', channelLang: '', selectedLang: '', sourceText: '', dismissedText: '', lastSeenText: '', apiLang: '', apiLangLogin: '', apiLangAt: 0, apiLangPromise: null, apiLangAttemptLogin: '', delegatedBound: false, composing: false,
  langByChannel: {}, prefsLoaded: false, btn: null, loading: false, copying: false, roomObserver: null, observedRoom: null, uiLangSetting: 'auto', toast: null, toastTimer: null, annotation: 'none',
  eligible() { return translatorState.enabled && translatorState.proUnlocked && translatorState.inputPreview; },
  uiLang() {
    const map = { zh_TW: 'zh-tw', zh_CN: 'zh-cn', en: 'en', ja: 'ja', ko: 'ko' };
    if (map[this.uiLangSetting]) return map[this.uiLangSetting];
    const browser = detectBrowserTargetLang();
    return ['zh-tw', 'zh-cn', 'ja', 'ko'].includes(browser) ? browser : 'en';
  },
  strings() {
    const lang = this.uiLang();
    const table = {
      'zh-tw': { translate: '翻譯', title: '複製譯文', original: '原文', translation: '譯文', translateTo: '翻譯成', translating: '翻譯中…', none: '不註名', broadcaster: '實況主', more: '更多', confirm: '複製', copied: '已複製，請自行貼上', copiedShort: '已複製', copyFailed: '複製失敗，再試一次', cancel: '取消' },
      'zh-cn': { translate: '翻译', title: '复制译文', original: '原文', translation: '译文', translateTo: '翻译成', translating: '翻译中…', none: '不注名', broadcaster: '主播', more: '更多', confirm: '复制', copied: '已复制，请自行粘贴', copiedShort: '已复制', copyFailed: '复制失败，再试一次', cancel: '取消' },
      ja: { translate: '翻訳', title: '訳文をコピー', original: '原文', translation: '訳文', translateTo: '翻訳先', translating: '翻訳中…', none: '注記なし', broadcaster: '配信者', more: 'その他', confirm: 'コピー', copied: 'コピーしました、自分で貼り付けてください', copiedShort: 'コピーしました', copyFailed: 'コピー失敗、再試行', cancel: 'キャンセル' },
      ko: { translate: '번역', title: '번역문 복사', original: '원문', translation: '번역문', translateTo: '번역 언어', translating: '번역 중…', none: '표기 없음', broadcaster: '스트리머', more: '더보기', confirm: '복사', copied: '복사됨, 직접 붙여넣으세요', copiedShort: '복사됨', copyFailed: '복사 실패, 다시 시도', cancel: '취소' },
      en: { translate: 'Trans', title: 'Copy translation', original: 'Original', translation: 'Translation', translateTo: 'Translate to', translating: 'Translating…', none: 'None', broadcaster: 'streamer', more: 'More', confirm: 'Copy', copied: 'Copied — paste it yourself', copiedShort: 'Copied', copyFailed: 'Copy failed, try again', cancel: 'Cancel' }
    };
    return table[lang] || table.en;
  },
  annotationLabels(langCode) {
    const target = langCode || this.selectedLang || this.channelLang || 'en';
    const machine = {
      'zh-tw': '(機器翻譯)', 'zh-cn': '(机器翻译)', en: '(machine translation)',
      ja: '(機械翻訳)', ko: '(기계 번역)', es: '(traducción automática)',
      fr: '(traduction automatique)', de: '(maschinelle Übersetzung)',
      pt: '(tradução automática)', it: '(traduzione automatica)',
      ru: '(машинный перевод)', uk: '(машинний переклад)', ar: '(ترجمة آلية)',
      hi: '(मशीनी अनुवाद)', th: '(แปลโดยเครื่อง)', vi: '(dịch máy)',
      id: '(terjemahan mesin)', ms: '(terjemahan mesin)', tl: '(pagsasaling makina)',
      tr: '(makine çevirisi)', pl: '(tłumaczenie maszynowe)', nl: '(machinevertaling)',
      sv: '(maskinöversättning)', da: '(maskinoversættelse)', no: '(maskinoversettelse)',
      fi: '(konekäännös)', cs: '(strojový překlad)', hu: '(gépi fordítás)',
      ro: '(traducere automată)', bg: '(машинен превод)', hr: '(strojni prijevod)',
      sk: '(strojový preklad)', sl: '(strojno prevajanje)', el: '(αυτόματη μετάφραση)',
      he: '(תרגום מכונה)', fa: '(ترجمه ماشینی)', ur: '(مشینی ترجمہ)',
      bn: '(মেশিন অনুবাদ)', ta: '(இயந்திர மொழிபெயர்ப்பு)', te: '(యంత్ర అనువాదం)',
      my: '(စက်ဘာသာပြန်)', km: '(ការបកប្រែដោយម៉ាស៊ីន)', ka: '(მანქანური თარგმანი)',
      sr: '(машински превод)', mk: '(машински превод)', sq: '(përkthim automatik)',
      af: '(masjienvertaling)', sw: '(tafsiri ya mashine)', kk: '(машиналық аударма)',
      uz: '(mashina tarjimasi)', mn: '(машины орчуулга)', az: '(maşın tərcüməsi)'
    }[target] || '(machine translation)';
    return { machine };
  },
  annotationSuffix() {
    const labels = this.annotationLabels();
    return { none: '', machine: ' ' + labels.machine }[this.annotation] || '';
  },
  finalText() { return this.translated ? this.translated + this.annotationSuffix() : ''; },
  loadPrefs() {
    if (this.prefsLoaded) return;
    this.prefsLoaded = true;
    try {
      chrome.storage.local.get(['tsn_input_preview_annotation_v2', 'tsn_input_preview_lang_by_channel', 'tsn_settings'], (result) => {
        if (result?.tsn_settings?.language) this.uiLangSetting = result.tsn_settings.language;
        try{void chrome.runtime.lastError;}catch(_){}
        if (['none', 'machine'].includes(result?.tsn_input_preview_annotation_v2)) this.annotation = result.tsn_input_preview_annotation_v2;
        if (result?.tsn_input_preview_lang_by_channel && typeof result.tsn_input_preview_lang_by_channel === 'object') this.langByChannel = result.tsn_input_preview_lang_by_channel;
        if (this.bar?.style.display === 'block') this.renderAnnotation();
      });
    } catch (_) {}
  },
  savePrefs() {
    try {
      chrome.storage.local.set({
        tsn_input_preview_annotation_v2: this.annotation,
        tsn_input_preview_lang_by_channel: this.langByChannel
      });
    } catch (_) {}
  },
  languageName(code) {
    try {
      const name = new Intl.DisplayNames([this.uiLang()], { type: 'language' }).of(code);
      if (name && name !== code) return name;
    } catch (_) {}
    return supportedLanguages.find((l) => l.code === code)?.name || code;
  },
  findInput() {
    return document.querySelector('div[data-a-target="chat-input"][contenteditable="true"], [data-slate-editor="true"][data-a-target="chat-input"], .chat-wysiwyg-input__editor[contenteditable="true"], textarea[data-a-target="chat-input"], [data-test-selector="chat-input"] textarea, .chat-input textarea, .chat-input [contenteditable="true"]');
  },
  login() {
    const seg = window.location.pathname.split('/').filter(Boolean)[0] || '';
    const blocked = new Set(['directory','browse','following','search','videos','settings','subscriptions','inventory','wallet','p','downloads','turbo','moderator','popout','embed']);
    return seg && !blocked.has(seg.toLowerCase()) ? seg.toLowerCase() : '';
  },
  ensureBar() {
    if (this.bar?.isConnected) return this.bar;
    const bar = document.createElement('div');
    bar.id = 'tsn-input-preview';
    bar.style.cssText = 'position:fixed;z-index:99999;display:none;box-sizing:border-box;padding:14px 18px 18px;border:1px solid #2f2f35;border-radius:16px;background:#18181b;color:#efeff1;font-size:13px;line-height:1.45;box-shadow:0 8px 28px rgba(0,0,0,.55);word-break:break-word;';
    const handle = document.createElement('div');
    handle.style.cssText = 'width:44px;height:5px;border-radius:999px;background:#3a3a3d;margin:0 auto 14px;';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;';
    const title = document.createElement('div');
    title.className = 'tsn-preview-title';
    title.style.cssText = 'font-size:17px;font-weight:700;white-space:nowrap;';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close');
    close.style.cssText = 'border:0;background:transparent;color:#adadb8;font-size:22px;line-height:1;cursor:pointer;padding:0 2px;';
    close.addEventListener('click', () => this.dismiss());
    head.append(title, close);
    const langRow = document.createElement('div');
    langRow.className = 'tsn-preview-langs';
    langRow.style.cssText = 'position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:16px;';
    const card = document.createElement('div');
    card.style.cssText = 'background:#26262c;border-radius:12px;padding:16px 18px;margin-bottom:16px;';
    const origRow = document.createElement('div');
    origRow.style.cssText = 'display:flex;gap:12px;align-items:baseline;margin-bottom:12px;';
    const origLabel = document.createElement('span');
    origLabel.className = 'tsn-preview-original-label';
    origLabel.style.cssText = 'color:#adadb8;font-size:12.5px;white-space:nowrap;';
    const original = document.createElement('div');
    original.className = 'tsn-preview-original';
    original.style.cssText = 'color:#efeff1;font-size:14px;';
    origRow.append(origLabel, original);
    const transRow = document.createElement('div');
    transRow.style.cssText = 'display:flex;gap:12px;align-items:baseline;';
    const transLabel = document.createElement('span');
    transLabel.className = 'tsn-preview-translation-label';
    transLabel.style.cssText = 'color:#adadb8;font-size:12.5px;white-space:nowrap;';
    const text = document.createElement('div');
    text.className = 'tsn-preview-text';
    text.style.cssText = 'color:#efeff1;font-size:15px;font-weight:700;min-height:22px;';
    transRow.append(transLabel, text);
    card.append(origRow, transRow);
    const annoRow = document.createElement('div');
    annoRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;row-gap:12px;';
    const pills = document.createElement('span');
    pills.className = 'tsn-preview-annotations';
    pills.style.cssText = 'display:inline-flex;flex-wrap:wrap;gap:8px;';
    for (const value of ['none', 'machine']) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.dataset.annotation = value;
      pill.style.cssText = 'padding:6px 13px;border:1px solid #3a3a3d;border-radius:999px;background:transparent;color:#efeff1;font-size:12px;cursor:pointer;white-space:nowrap;';
      pill.addEventListener('click', () => {
        this.annotation = value;
        this.savePrefs();
        this.renderAnnotation();
      });
      pills.appendChild(pill);
    }
    annoRow.appendChild(pills);
    const btnGroup = document.createElement('span');
    btnGroup.style.cssText = 'display:inline-flex;gap:10px;margin-left:auto;';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'tsn-preview-cancel';
    cancel.style.cssText = 'padding:9px 18px;border:1px solid #3a3a3d;border-radius:9px;background:#26262c;color:#efeff1;font-size:13px;cursor:pointer;white-space:nowrap;';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'tsn-preview-confirm';
    confirm.style.cssText = 'padding:9px 20px;border:0;border-radius:9px;background:#9147ff;color:#fff;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap;';
    bar.addEventListener('mousedown', (e) => { e.preventDefault(); });
    cancel.addEventListener('click', () => this.dismiss());
    confirm.addEventListener('click', () => this.copyTranslation());
    btnGroup.append(cancel, confirm);
    annoRow.appendChild(btnGroup);
    bar.append(handle, head, langRow, card, annoRow);
    document.body.appendChild(bar);
    this.bar = bar;
    return bar;
  },
  renderBox(loading) {
    const strings = this.strings();
    const bar = this.ensureBar();
    this.loading = !!loading;
    bar.querySelector('.tsn-preview-title').textContent = strings.title;
    bar.querySelector('.tsn-preview-original-label').textContent = strings.original;
    bar.querySelector('.tsn-preview-original').textContent = this.sourceText;
    bar.querySelector('.tsn-preview-translation-label').textContent = strings.translation;
    const textEl = bar.querySelector('.tsn-preview-text');
    textEl.textContent = loading ? strings.translating : this.finalText();
    textEl.style.color = loading ? '#adadb8' : '#efeff1';
    const confirm = bar.querySelector('.tsn-preview-confirm');
    confirm.textContent = strings.confirm;
    confirm.disabled = !!loading || !this.finalText();
    confirm.style.opacity = (loading || !this.finalText()) ? '.55' : '1';
    confirm.style.cursor = (loading || !this.finalText()) ? 'default' : 'pointer';
    bar.querySelector('.tsn-preview-cancel').textContent = strings.cancel;
    this.renderLanguageOptions();
    this.renderAnnotation();
    bar.style.display = 'block';
    this.position();
    this.positionButton();
  },
  ensureButton() {
    if (this.btn?.isConnected) return this.btn;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'tsn-input-translate-btn';
    btn.textContent = this.strings().translate;
    btn.title = this.strings().title;
    btn.setAttribute('aria-label', this.strings().title);
    btn.style.cssText = 'position:fixed;z-index:99998;display:none;height:28px;padding:0 14px;border:0;border-radius:999px;background:#9147ff;color:#fff;font-size:12.5px;font-weight:700;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.45);line-height:28px;text-align:center;white-space:nowrap;';
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => { this.dismissedText = ''; this.update(true); });
    document.body.appendChild(btn);
    this.btn = btn;
    return btn;
  },
  positionButton() {
    const btn = this.ensureButton();
    const text = this.eligible() && this.input?.isConnected ? this.readInput() : '';
    const show = !!text && !text.startsWith('/') && this.bar?.style.display !== 'block';
    btn.style.display = show ? 'block' : 'none';
    if (!show) return;
    const strings = this.strings();
    if (btn.textContent !== strings.translate) btn.textContent = strings.translate;
    if (btn.title !== strings.title) { btn.title = strings.title; btn.setAttribute('aria-label', strings.title); }
    const box = this.input.closest?.('.chat-wysiwyg-input-box, .chat-input__textarea') || this.input;
    const r = box.getBoundingClientRect();
    const rightGap = box === this.input ? 8 : 44;
    const left = r.right - rightGap - btn.offsetWidth;
    btn.style.left = `${Math.max(r.left + 8, Math.min(left, window.innerWidth - btn.offsetWidth - 8))}px`;
    btn.style.top = `${r.top + Math.max(4, (Math.min(r.height, 44) - 28) / 2)}px`;
  },
  renderAnnotation() {
    if (!this.bar) return;
    const strings = this.strings();
    const anno = this.annotationLabels(this.uiLang());
    const labels = { none: strings.none, machine: anno.machine };
    this.bar.querySelectorAll('.tsn-preview-annotations button').forEach((pill) => {
      const active = pill.dataset.annotation === this.annotation;
      pill.textContent = labels[pill.dataset.annotation] || pill.dataset.annotation;
      pill.style.background = active ? '#9147ff' : 'transparent';
      pill.style.color = active ? '#fff' : '#efeff1';
      pill.style.borderColor = active ? '#9147ff' : '#3a3a3d';
      pill.style.fontWeight = active ? '700' : '400';
      pill.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const textEl = this.bar.querySelector('.tsn-preview-text');
    if (textEl) textEl.textContent = this.loading ? this.strings().translating : this.finalText();
  },
  renderLanguageOptions() {
    const row = this.bar?.querySelector('.tsn-preview-langs');
    if (!row) return;
    const strings = this.strings();
    const codes = [];
    for (const code of [this.channelLang, this.selectedLang]) {
      if (code && !codes.includes(code)) codes.push(code);
    }
    const label = document.createElement('span');
    label.textContent = strings.translateTo;
    label.style.cssText = 'color:#adadb8;font-size:12.5px;white-space:nowrap;';
    const pills = codes.map((code) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      const active = code === this.selectedLang;
      pill.textContent = this.languageName(code);
      pill.style.cssText = `padding:7px 15px;border:1px solid ${active ? '#9147ff' : '#3a3a3d'};border-radius:999px;background:${active ? '#9147ff' : 'transparent'};color:${active ? '#fff' : '#efeff1'};font-size:13px;font-weight:${active ? '700' : '400'};cursor:pointer;white-space:nowrap;`;
      pill.setAttribute('aria-pressed', active ? 'true' : 'false');
      pill.addEventListener('click', () => this.changeLanguage(code));
      return pill;
    });
    const moreWrap = document.createElement('span');
    moreWrap.style.cssText = 'position:relative;display:inline-flex;';
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'tsn-preview-lang-more';
    more.setAttribute('aria-haspopup', 'listbox');
    more.setAttribute('aria-expanded', 'false');
    more.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border:1px solid #3a3a3d;border-radius:999px;background:#26262c;color:#efeff1;font-size:13px;cursor:pointer;white-space:nowrap;';
    const moreText = document.createElement('span');
    moreText.textContent = strings.more;
    const chevron = document.createElement('span');
    chevron.style.cssText = 'display:inline-flex;transition:transform .15s ease;';
    chevron.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    more.append(moreText, chevron);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'listbox');
    menu.style.cssText = 'position:absolute;bottom:calc(100% + 8px);right:0;z-index:3;display:none;width:min(360px,calc(100vw - 24px));box-sizing:border-box;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px;max-height:320px;overflow-y:auto;overscroll-behavior:contain;padding:8px;border:1px solid #3a3a3d;border-radius:14px;background:#1f1f23;box-shadow:0 12px 32px rgba(0,0,0,.6);';
    for (const lang of supportedLanguages) {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'option');
      const active = lang.code === this.selectedLang;
      item.setAttribute('aria-selected', active ? 'true' : 'false');
      const nativeName = lang.name || lang.code;
      const localName = this.languageName(lang.code);
      const native = document.createElement('span');
      native.textContent = nativeName;
      native.style.cssText = 'display:block;font-size:13px;line-height:1.35;overflow-wrap:anywhere;';
      item.appendChild(native);
      if (localName && localName !== nativeName) {
        const local = document.createElement('span');
        local.textContent = localName;
        local.style.cssText = 'display:block;font-size:11.5px;line-height:1.35;opacity:.72;overflow-wrap:anywhere;';
        item.appendChild(local);
      }
      item.title = localName && localName !== nativeName ? `${nativeName} · ${localName}` : nativeName;
      item.style.cssText = `padding:8px 12px;border:0;border-radius:9px;background:${active ? '#9147ff' : 'transparent'};color:${active ? '#fff' : '#efeff1'};font-weight:${active ? '700' : '400'};text-align:left;cursor:pointer;white-space:normal;min-width:0;`;
      item.addEventListener('mouseenter', () => { if (!active) item.style.background = '#2f2f35'; });
      item.addEventListener('mouseleave', () => { if (!active) item.style.background = 'transparent'; });
      item.addEventListener('click', () => this.changeLanguage(lang.code));
      menu.appendChild(item);
    }
    const closeMenu = () => {
      menu.style.display = 'none';
      chevron.style.transform = '';
      more.setAttribute('aria-expanded', 'false');
      document.removeEventListener('mousedown', onOutside, true);
    };
    const onOutside = (e) => { if (!moreWrap.contains(e.target)) closeMenu(); };
    more.addEventListener('click', () => {
      const open = menu.style.display !== 'grid';
      if (!open) { closeMenu(); return; }
      const moreRect = more.getBoundingClientRect();
      const barWidth = this.bar?.clientWidth || window.innerWidth;
      menu.style.width = `${Math.max(220, Math.min(360, barWidth, window.innerWidth - 24))}px`;
      menu.style.maxHeight = `${Math.max(160, Math.min(360, moreRect.top - 16))}px`;
      menu.style.display = 'grid';
      const activeItem = menu.querySelector('[aria-selected="true"]');
      if (activeItem) menu.scrollTop = Math.max(0, activeItem.offsetTop - menu.clientHeight / 2);
      chevron.style.transform = 'rotate(180deg)';
      more.setAttribute('aria-expanded', 'true');
      document.addEventListener('mousedown', onOutside, true);
    });
    moreWrap.append(more, menu);
    row.replaceChildren(label, ...pills, moreWrap);
  },
  async changeLanguage(lang) {
    if (!lang || lang === this.selectedLang || !this.sourceText) return;
    const seq = ++this.seq;
    const text = this.sourceText;
    this.selectedLang = lang;
    const login = this.login();
    if (login) {
      if (lang === this.channelLang) delete this.langByChannel[login];
      else this.langByChannel[login] = lang;
      this.savePrefs();
    }
    this.translated = '';
    this.renderBox(true);
    const result = isSameAsTarget(detectSourceLang(text), lang)
      ? text
      : await translationService.translateText(text, lang, translatorState.provider);
    if (seq !== this.seq || this.readInput() !== text || text === this.dismissedText) return;
    const translated = String(result || '').trim();
    this.translated = translated;
    this.renderBox(false);
  },
  hide() { if (this.bar) this.bar.style.display = 'none'; this.translated = ''; this.sourceText = ''; this.loading = false; this.copying = false; if (this.btn) this.positionButton(); },
  dismiss() { this.dismissedText = this.sourceText; this.hide(); this.input?.focus(); },
  heuristicLanguage() {
    const counts = new Map();
    const add = (text, weight) => {
      const lang = detectSourceLang(text || '');
      if (lang) counts.set(lang, (counts.get(lang) || 0) + weight);
    };
    const title = document.querySelector('p[data-a-target="stream-title"]');
    add(title?.dataset?.tsnOriginal || title?.textContent || '', 8);
    const about = document.querySelector('[data-a-target="about-panel"] p, #live-channel-about-panel p');
    add(about?.dataset?.tsnOriginal || about?.textContent || '', 4);
    for (const data of translatorState.translatedElements.values()) add(data?.originalText || '', 1);
    let best = '', bestCount = 0;
    for (const [lang, n] of counts) if (n > bestCount) { best = lang; bestCount = n; }
    if (best === 'zh') best = translatorState.targetLang === 'zh-cn' ? 'zh-cn' : 'zh-tw';
    return best;
  },
  async channelLanguage() {
    const login = this.login();
    if (login && this.apiLang && this.apiLangLogin === login) return this.apiLang;
    if (login && (this.apiLangAttemptLogin !== login || Date.now() - this.apiLangAt > 300000)) {
      if (!this.apiLangPromise) {
        this.apiLangAt = Date.now(); this.apiLangAttemptLogin = login;
        this.apiLangPromise = new Promise((resolve) => {
          try {
            chrome.runtime.sendMessage({ type: 'channel:language', login }, (res) => {
              try{void chrome.runtime.lastError;}catch(_){}
              resolve(res?.ok && res.language ? String(res.language).toLowerCase() : '');
            });
          } catch (_) { resolve(''); }
        }).then((lang) => {
          this.apiLangPromise = null;
          if (lang && this.login() === login) { this.apiLang = ({ zh: 'zh-tw', 'zh-hk': 'zh-tw', 'pt-br': 'pt', iw: 'he', fil: 'tl' })[lang] || lang; this.apiLangLogin = login; }
          return this.apiLangLogin === login ? this.apiLang : '';
        });
      }
      const apiLang = await this.apiLangPromise;
      if (apiLang) return apiLang;
    }
    return this.heuristicLanguage() || (isSameAsTarget('en', translatorState.targetLang) ? 'ja' : 'en');
  },
  readInput() {
    if (!this.input) return '';
    const raw = 'value' in this.input ? this.input.value : (this.input.innerText || this.input.textContent || '');
    return String(raw || '').replace(/[\uFEFF\u200B\u200C\u200D]/g, '').replace(/\u00A0/g, ' ').trim();
  },
  chatRoom() {
    return this.input?.closest?.('section.chat-room, section[data-test-selector="chat-room-component-layout"]')
      || document.querySelector('section.chat-room, section[data-test-selector="chat-room-component-layout"]');
  },
  watchRoom() {
    if (typeof ResizeObserver === 'undefined') return;
    const room = this.chatRoom();
    if (!room || room === this.observedRoom) return;
    this.roomObserver?.disconnect();
    this.observedRoom = room;
    this.roomObserver = new ResizeObserver(() => {
      if (this.bar?.style.display === 'block') this.position();
      this.positionButton();
    });
    this.roomObserver.observe(room);
  },
  position() {
    if (!this.bar || !this.input?.isConnected) return;
    const column = this.chatRoom() || this.input.closest('.chat-input') || this.input;
    const r = column.getBoundingClientRect();
    const inputRect = this.input.getBoundingClientRect();
    const fullWidth = r.left <= 8 && r.right >= window.innerWidth - 8;
    this.bar.style.width = `${fullWidth ? Math.max(0, window.innerWidth - 16) : r.width}px`;
    this.bar.style.left = `${fullWidth ? 8 : r.left}px`;
    this.bar.style.bottom = `${Math.max(8, window.innerHeight - inputRect.top + 8)}px`;
  },
  async update(force = false) {
    const seq = ++this.seq;
    if (!this.eligible() || !this.input?.isConnected) { this.hide(); return; }
    if (this.composing && !force) return;
    this.loadPrefs();
    const text = this.readInput();
    if ((!text || (text.length < 2 && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text))) || text.startsWith('/') || (!force && text === this.dismissedText)) { this.hide(); return; }
    const login = this.login();
    const cachedChannel = (login && this.apiLangLogin === login && this.apiLang) || '';
    const provisionalChannel = cachedChannel || this.heuristicLanguage() || (isSameAsTarget('en', translatorState.targetLang) ? 'ja' : 'en');
    const provisionalLang = (login && this.langByChannel[login]) || provisionalChannel;
    if (!force && cachedChannel && isSameAsTarget(detectSourceLang(text), provisionalLang)) { this.hide(); return; }
    this.sourceText = text;
    this.translated = '';
    this.channelLang = provisionalChannel;
    this.selectedLang = provisionalLang;
    this.renderBox(true);
    const channelLang = await this.channelLanguage();
    if (seq !== this.seq || this.readInput() !== text) return;
    const lang = (login && this.langByChannel[login]) || channelLang;
    if (!force && isSameAsTarget(detectSourceLang(text), lang)) { this.hide(); return; }
    if (lang !== this.selectedLang || channelLang !== this.channelLang) {
      this.channelLang = channelLang;
      this.selectedLang = lang;
      this.renderBox(true);
    }
    const result = isSameAsTarget(detectSourceLang(text), lang)
      ? text
      : await translationService.translateText(text, lang, translatorState.provider);
    if (seq !== this.seq || !this.eligible() || this.readInput() !== text || (!force && text === this.dismissedText)) return;
    const translated = String(result || '').trim();
    if (!translated) { this.translated = ''; this.renderBox(false); return; }
    if (!force && translated === text) { this.hide(); return; }
    this.translated = translated;
    this.renderBox(false);
  },
  ensureToast() {
    if (this.toast?.isConnected) return this.toast;
    const toast = document.createElement('div');
    toast.id = 'tsn-input-preview-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.style.cssText = 'position:fixed;z-index:100001;display:none;box-sizing:border-box;max-width:calc(100vw - 24px);padding:11px 18px;border:1px solid #9147ff;border-radius:999px;background:#1f1f23;color:#fff;font-size:14px;font-weight:700;line-height:1.35;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 10px 30px rgba(0,0,0,.6);pointer-events:none;opacity:0;transition:opacity .15s ease;';
    document.body.appendChild(toast);
    this.toast = toast;
    return toast;
  },
  showToast(message, ok = true) {
    const toast = this.ensureToast();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    toast.textContent = message;
    toast.style.borderColor = ok ? '#9147ff' : '#e9193c';
    toast.style.display = 'block';
    const room = this.chatRoom();
    const anchor = (this.bar?.style.display === 'block' && this.bar.isConnected) ? this.bar.getBoundingClientRect() : (room?.getBoundingClientRect() || this.input?.getBoundingClientRect());
    const toastWidth = toast.offsetWidth;
    const toastHeight = toast.offsetHeight;
    if (anchor) {
      const centerX = anchor.left + anchor.width / 2;
      toast.style.left = `${Math.max(12, Math.min(centerX - toastWidth / 2, window.innerWidth - toastWidth - 12))}px`;
      const aboveBar = this.bar?.style.display === 'block' ? anchor.top - toastHeight - 10 : window.innerHeight - (this.input?.getBoundingClientRect().top || window.innerHeight) + 10;
      toast.style.top = this.bar?.style.display === 'block' ? `${Math.max(12, aboveBar)}px` : '';
      toast.style.bottom = this.bar?.style.display === 'block' ? '' : `${Math.max(12, aboveBar)}px`;
    } else {
      toast.style.left = `${Math.max(12, (window.innerWidth - toastWidth) / 2)}px`;
      toast.style.top = '';
      toast.style.bottom = '24px';
    }
    requestAnimationFrame(() => { toast.style.opacity = '1'; });
    this.toastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      this.toastTimer = setTimeout(() => { toast.style.display = 'none'; this.toastTimer = null; }, 180);
    }, 2400);
  },
  async copyTranslation() {
    if (this.copying || this.loading || !this.translated) return;
    const text = this.finalText();
    if (!text) return;
    this.copying = true;
    const strings = this.strings();
    const confirm = this.bar?.querySelector('.tsn-preview-confirm');
    if (confirm) { confirm.disabled = true; confirm.style.opacity = '.55'; confirm.style.cursor = 'default'; }
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';
      document.body.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        ok = document.execCommand('copy');
      } catch (_) { ok = false; }
      ta.remove();
    }
    if (ok) {
      if (confirm) { confirm.textContent = strings.copiedShort || strings.copied; confirm.style.opacity = '1'; }
      this.showToast(strings.copied, true);
      const copiedSource = this.sourceText;
      setTimeout(() => {
        this.copying = false;
        if (this.sourceText !== copiedSource || this.bar?.style.display !== 'block') return;
        this.dismissedText = copiedSource;
        this.hide();
        this.input?.focus();
      }, 1600);
    } else {
      this.copying = false;
      this.showToast(strings.copyFailed, false);
      if (confirm) {
        confirm.textContent = strings.copyFailed;
        confirm.disabled = false;
        confirm.style.opacity = '1';
        confirm.style.cursor = 'pointer';
      }
    }
  },
  bindDelegated() {
    if (this.delegatedBound) return;
    this.delegatedBound = true;
    const onEvent = (e) => {
      if (!this.eligible()) return;
      const el = e.target?.closest?.('div[data-a-target="chat-input"][contenteditable="true"], .chat-wysiwyg-input__editor[contenteditable="true"], textarea[data-a-target="chat-input"]');
      if (!el) return;
      this.input = el;
      const text = this.readInput();
      if (text === this.lastSeenText) return;
      this.lastSeenText = text;
      if (this.bar?.style.display === 'block' && text !== this.sourceText) { this.seq++; this.hide(); }
      else if (!text) this.hide();
      this.positionButton();
    };
    document.addEventListener('input', onEvent, true);
    document.addEventListener('keyup', onEvent, true);
    document.addEventListener('compositionstart', () => { this.composing = true; }, true);
    document.addEventListener('compositionend', (e) => { this.composing = false; onEvent(e); }, true);
    document.addEventListener('paste', () => setTimeout(() => onEvent({ target: document.activeElement }), 0), true);
  },
  refresh() {
    this.bindDelegated();
    this.loadPrefs();
    if (!this.eligible()) { this.hide(); return; }
    const input = this.findInput();
    if (!input) { this.hide(); return; }
    this.input = input;
    this.watchRoom();
    const text = this.readInput();
    if (text !== this.lastSeenText) {
      this.lastSeenText = text;
      if (!text || (this.bar?.style.display === 'block' && text !== this.sourceText)) { this.seq++; this.hide(); }
    }
    if (this.bar?.style.display === 'block') this.position();
    this.positionButton();
  }
};

setInterval(() => inputPreview.refresh(), 300);
window.addEventListener('resize', () => { inputPreview.position(); inputPreview.positionButton(); }, { passive: true });

const appBootstrap = {
  _appliedSig: null,
  _startupDone: false,
  _startupTimer: null,

  ensureBootstrapped() {
    if (translatorState.bootstrapped) return;
    translatorState.bootstrapped = true;

    if (!document.getElementById('chat-translator-styles')) {
      document.head.appendChild(styleSheet);
    }

    if (!document.getElementById('chat-translator-hidden')) {
      buildTranslatorInterface();
      controlSystem.setupEventListeners(document.getElementById('chat-translator-hidden'));
    }

    translationService.loadCacheFromStorage();
  },

  syncControlUi() {
    const toggleSwitch = document.querySelector('#chat-translation-toggle');
    const languageSelector = document.querySelector('#chat-language-selector');
    const providerSelector = document.querySelector('#translationProvider');
    const customPrefixInput = document.querySelector('#customPrefix');
    const statusElement = document.querySelector('#chat-translator-status');

    if (toggleSwitch) toggleSwitch.checked = translatorState.enabled === true;
    if (languageSelector) languageSelector.value = translatorState.targetLang;
    if (providerSelector) providerSelector.value = translatorState.provider;
    if (customPrefixInput) customPrefixInput.value = translatorState.customPrefix || '';
    if (statusElement) controlSystem.updateStatus(statusElement);
  },

  applySettings(settings) {
    this._lastSettings = settings;
    const next = {
      enabled: settings.enabled === true,
      language: settings.language || 'auto',
      provider: settings.provider || 'microsoft',
      customPrefix: migrateLegacyCustomPrefix(settings.customPrefix, settings.customPrefixRaw),
      displayStyle: ['replace', 'inline'].includes(settings.displayStyle) ? settings.displayStyle : 'replace',
      translateBotsPreference: settings.translateBots === true,
      translateBots: settings.translateBots === true || !translatorState.proUnlocked,
      inputPreview: settings.inputPreviewManualOff !== true,
      inputPreviewManualOff: settings.inputPreviewManualOff === true
    };
    const sig = JSON.stringify(next);
    if (sig === this._appliedSig) return;
    const prevStyle = translatorState.displayStyle;
    const prevPrefix = translatorState.customPrefix;
    const prevLang = translatorState.targetLangSetting;
    const prevProvider = translatorState.provider;
    const prevEnabled = translatorState.enabled;
    this._appliedSig = sig;
    translatorState.enabled = next.enabled;
    translatorState.targetLangSetting = next.language;
    translatorState.targetLang = resolveTargetLang(next.language);
    translatorState.provider = next.provider;
    translatorState.customPrefix = next.customPrefix;
    translatorState.displayStyle = next.displayStyle;
    translatorState.translateBotsPreference = next.translateBotsPreference;
    translatorState.translateBots = next.translateBots;
    translatorState.inputPreview = next.inputPreview;
    translatorState.inputPreviewManualOff = next.inputPreviewManualOff;
    if (translatorState.enabled && (prevStyle !== translatorState.displayStyle || prevPrefix !== translatorState.customPrefix)) {
      const entries = [...translatorState.translatedElements.entries()];
      const scrollCapture = captureChatScroll(entries.map(([el]) => el));
      let index = 0;
      const renderChunk = () => {
        const end = Math.min(index + DOM_APPLY_CHUNK, entries.length);
        withSelfMutation(() => {
          for (; index < end; index++) {
            const [el, data] = entries[index];
            if (el?.isConnected && data?.originalText && data?.translation) {
              messageProcessor.createTranslatedMessage(el, data.originalText, data.translation, el.dataset.tsnTargetLang || translatorState.targetLang, { skipScrollCompensation: true });
            }
          }
        });
        if (index < entries.length) requestAnimationFrame(renderChunk);
        else compensateChatScroll(scrollCapture);
      };
      if (entries.length) renderChunk();
    }

    if (!translatorState.enabled) {
      if (this._startupTimer) { clearTimeout(this._startupTimer); this._startupTimer = null; }
      controlSystem.updateTranslationState();
      inputPreview.refresh();
      return;
    }

    this.ensureBootstrapped();
    this.syncControlUi();

    if (!this._startupDone && document.readyState !== 'complete') {
      if (!this._startupTimer) {
        const begin = () => {
          if (this._startupDone) return;
          if (this._startupTimer) { clearTimeout(this._startupTimer); this._startupTimer = null; }
          this._startupDone = true;
          if (translatorState.enabled) controlSystem.updateTranslationState();
        };
        const idle = () => {
          if (window.requestIdleCallback) window.requestIdleCallback(begin, { timeout: 1500 });
          else this._startupTimer = setTimeout(begin, 300);
        };
        if (document.readyState === 'complete') idle();
        else {
          window.addEventListener('load', idle, { once: true });
          this._startupTimer = setTimeout(begin, 4000);
        }
      }
      return;
    }
    this._startupDone = true;
    if (prevEnabled && (prevLang !== next.language || prevProvider !== next.provider)) {
      pageTextTranslators.restartForNavigation();
    }
    controlSystem.updateTranslationState();
    inputPreview.refresh();
  },

  init() {
    tsnSafe(()=>chrome.storage.local.get(['chatTranslationSettings', 'tsn_pro_unlocked'], (result) => {
      result = result || {};
      translatorState.proUnlocked = result.tsn_pro_unlocked === true;
      this.applySettings(result.chatTranslationSettings || {});
    }));
  }
};

tsnSafe(()=>{
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (!tsnAlive() || namespace !== 'local') return;
    if (changes.tsn_pro_unlocked) {
      translatorState.proUnlocked = changes.tsn_pro_unlocked.newValue === true;
      if (appBootstrap._lastSettings) appBootstrap.applySettings(appBootstrap._lastSettings);
    }
    if (changes.tsn_settings) {
      const lang = changes.tsn_settings.newValue?.language;
      if (lang && lang !== inputPreview.uiLangSetting) {
        inputPreview.uiLangSetting = lang;
        if (inputPreview.bar?.style.display === 'block') inputPreview.renderBox(inputPreview.loading);
        if (inputPreview.btn) { inputPreview.btn.textContent = inputPreview.strings().translate; inputPreview.btn.title = inputPreview.strings().title; inputPreview.btn.setAttribute('aria-label', inputPreview.strings().title); inputPreview.positionButton(); }
      }
    }
    if (!changes.chatTranslationSettings) return;
    const next = changes.chatTranslationSettings.newValue || {};
    appBootstrap.applySettings(next);
  });
});

function onPageFullyLoaded() {
  if (!translatorState.enabled) return;
  routeDetector.scheduleDelayedTitleSetup();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    appBootstrap.init();
    sharedChatSource.init();
  });
} else {
  appBootstrap.init();
  sharedChatSource.init();
}

if (document.readyState === 'complete') {
  onPageFullyLoaded();
} else {
  window.addEventListener('load', onPageFullyLoaded, { once: true });
}

tsnSafe(()=>chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!tsnAlive()) return;
  if (message.type === 'updateTranslationSettings') {
    const settings = message.settings || {};
    appBootstrap.applySettings(settings);
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'updateSharedChatSourceSettings') {
    const settings = message.settings || {};
    sharedChatSource.applySettings(settings);
    sendResponse({ ok: true });
  }
}));

(() => {
  const RESERVED = new Set(['directory', 'videos', 'settings', 'subscriptions', 'following', 'search', 'p', 'popout', 'embed', 'login', 'signup', 'turbo', 'prime', 'wallet', 'drops', 'bits', 'friends', 'messages', 'notifications', 'clips', 'clip', 'event', 'team', 'teams', 'store', 'jobs', 'press', 'legal', 'privacy', 'terms', 'cookies', 'about', 'partners', 'creators', 'developer', 'extensions', 'community', 'watch', 'moderator', 'u', 'collections', 'dashboard', 'broadcast', 'whisper', 'inventory', 'achievements']);
  function currentLogin() {
    const seg = location.pathname.split('/').filter(Boolean)[0] || '';
    const login = seg.toLowerCase();
    if (!/^[a-z0-9_]{1,30}$/.test(login) || RESERVED.has(login)) return '';
    return login;
  }
  function sendTick() {
    if (!tsnAlive()) return;
    try {
      const login = currentLogin();
      if (!login) return;
      const video = document.querySelector('video');
      if (!video) return;
      const playing = !video.paused && !video.ended && video.readyState > 2;
      chrome.runtime.sendMessage({ type: 'watch:tick', login, playing }, () => {
        try{void chrome.runtime.lastError;}catch(_){}
      });
    } catch (_) {}
  }
  const tickTimer=setInterval(()=>{if(!tsnAlive()){clearInterval(tickTimer);return;}sendTick();}, 10000);
  setTimeout(sendTick, 2000);
  document.addEventListener('visibilitychange', sendTick);
  window.addEventListener('focus', sendTick);
})();

// Custom font (Pro) for the whole Twitch page: override Twitch --font-base/
// --font-display variables, plus universal fallback for non-variable elements.
(function(){
  // 少數字體沒有 400 字重，裸 family 會被 css2 回 text/html 錯誤頁（MIME 錯誤）；依字重組參數，失敗記住不再重試刷屏。
  const NO400={Buda:'300',Molle:'400i',Sunflower:'300 500 700',UnifrakturCook:'700'};
  let failedFontHref='';
  function googleFontCssHref(family,weights){
    const fam=encodeURIComponent(family).replace(/%20/g,'+');
    const tokens=String(weights||NO400[family]||'').split(/\s+/).filter(Boolean);
    if(!tokens.length)return 'https://fonts.googleapis.com/css2?family='+fam+'&display=swap';
    const normals=tokens.filter(x=>/^\d+$/.test(x)).map(Number).sort((a,b)=>a-b);
    const italics=tokens.filter(x=>/^\d+i$/.test(x)).map(x=>parseInt(x,10)).sort((a,b)=>a-b);
    const closest=(arr,target)=>arr.reduce((best,x)=>Math.abs(x-target)<Math.abs(best-target)||(Math.abs(x-target)===Math.abs(best-target)&&x>best)?x:best,arr[0]);
    if(normals.length){
      const picks=[...new Set([closest(normals,400),closest(normals,700)])].sort((a,b)=>a-b);
      return 'https://fonts.googleapis.com/css2?family='+fam+':wght@'+picks.join(';')+'&display=swap';
    }
    if(italics.length)return 'https://fonts.googleapis.com/css2?family='+fam+':ital,wght@1,'+closest(italics,400)+'&display=swap';
    return 'https://fonts.googleapis.com/css2?family='+fam+'&display=swap';
  }
  function applyFont(settings,unlocked){
    let style=document.getElementById('tsn-custom-font-style');
    let link=document.getElementById('tsn-google-font');
    if(!unlocked||!settings||settings.applyChat===false){if(style)style.remove();if(link)link.remove();return;}
    const isDefault=!settings.source||settings.source==='default';
    const lsVariant=['tw','jp','kr','en'].includes(settings.family)?settings.family:'en';
    const family=settings.source==='lineseed'?`'LINESeed${lsVariant.toUpperCase()}Local',sans-serif`:(settings.source==='local'?"'GenJyuuGothicX',sans-serif":(isDefault?'inherit':`'${String(settings.family||'').replace(/'/g,'')}',sans-serif`));
    if(settings.source==='google'&&settings.family){
      const href=googleFontCssHref(settings.family,settings.weights||'');
      if(href!==failedFontHref){
        if(!link){link=document.createElement('link');link.id='tsn-google-font';link.rel='stylesheet';document.head.appendChild(link);}
        if(link.href!==href){link.onerror=()=>{failedFontHref=href;link.remove();};link.href=href;}
      }
    }else if(link)link.remove();
    if(!style){style=document.createElement('style');style.id='tsn-custom-font-style';document.head.appendChild(style);}
    const size=Math.min(18,Math.max(12,Number(settings.size)||14));
    const scale=(size/14).toFixed(4);
    const weight=settings.bold?'700':'400';
    const famRule=isDefault?'':`font-family:${family} !important;`;
    const boldRule=settings.bold?'font-weight:700 !important;':'';
    const roots=[
      'section.chat-room',
      'section[data-test-selector="chat-room-component-layout"]',
      'section[data-test-selector="chat-room-component"]',
      '.chat-room',
      '.video-chat',
      '.emote-picker',
      '[data-a-target="emote-picker"]',
      '.chat-settings',
      '[data-a-target="chat-settings-menu"]'
    ];
    const scoped=(list)=>roots.flatMap((r)=>list.map((sel)=>`${r} ${sel}`)).join(',');
    const varRule=isDefault?'':`--font-base:${family} !important;--font-display:${family} !important;`;
    const wholePage=(famRule||boldRule)?`:root,html,body{${varRule}}html,body,body *,body *::before,body *::after,body *::placeholder{${famRule}${boldRule}}`:'';
    const mainText=scoped([
      '.chat-line__message','[data-a-target="chat-line-message"]','.chat-line__message-body',
      '.chat-line__status','.chat-line__user-notice','.user-notice-line','.chat-line__announcement',
      '.pinned-chat__message','[data-a-target="pinned-message"]',
      '.chat-author__display-name','button[data-a-target="chat-message-username"]','.chat-line__username-container',
      'span.text-fragment','[data-a-target="chat-message-text"]',
      '[data-a-target="chat-input"]','.chat-wysiwyg-input__editor','.chat-input textarea','.chat-input [contenteditable="true"]','[data-slate-placeholder]'
    ]);
    const headerText=scoped(['.stream-chat-header','[data-a-target="chat-room-header-label"]','.chat-room__header','[data-a-target="chat-header"]']);
    const uiText=scoped(['button','input','textarea','select','label']);
    const metaText=scoped(['.chat-line__timestamp','[data-a-target="chat-message-timestamp"]']);
    const placeholderText=scoped(['[data-a-target="chat-input"]::placeholder','.chat-input textarea::placeholder']);
    style.textContent=`@font-face{font-family:'GenJyuuGothicX';src:url('${TSN_FONT_URL_400}') format('woff2');font-weight:400}@font-face{font-family:'GenJyuuGothicX';src:url('${TSN_FONT_URL_700}') format('woff2');font-weight:700}@font-face{font-family:'LINESeed${lsVariant.toUpperCase()}Local';src:url('${TSN_LINESEED_URLS[lsVariant+400]||''}') format('woff2');font-weight:400}@font-face{font-family:'LINESeed${lsVariant.toUpperCase()}Local';src:url('${TSN_LINESEED_URLS[lsVariant+700]||''}') format('woff2');font-weight:700}@font-face{font-family:'LINESeedTWLocal';src:url('${TSN_LINESEED_URLS['tw-punct400']||''}') format('woff2');font-weight:400;unicode-range:U+2000-206F,U+3000-303F,U+FF00-FFEF}@font-face{font-family:'LINESeedTWLocal';src:url('${TSN_LINESEED_URLS['tw-punct700']||''}') format('woff2');font-weight:700;unicode-range:U+2000-206F,U+3000-303F,U+FF00-FFEF}`
      +wholePage
      +`${mainText}{font-size:${size}px !important;line-height:1.45 !important}`
      +`${placeholderText}{${famRule}font-size:${size}px !important}`
      +`${headerText}{font-size:calc(15px * ${scale}) !important}`
      +`${uiText}{font-size:calc(13px * ${scale}) !important}`
      +`${metaText}{font-size:calc(12px * ${scale}) !important}`
      +`.translated-message,.tsn-bilingual-translation,.original-text-tooltip,#tsn-input-preview-toast{${famRule}font-size:${size}px !important;font-weight:${weight} !important}`
      +`#tsn-input-preview{${famRule}font-size:calc(13px * ${scale}) !important}`
      +`#tsn-input-preview *{${famRule}${boldRule}}`
      +`#tsn-input-preview .tsn-preview-title{font-size:calc(17px * ${scale}) !important}`
      +`#tsn-input-preview .tsn-preview-original{font-size:calc(14px * ${scale}) !important}`
      +`#tsn-input-preview .tsn-preview-text{font-size:calc(15px * ${scale}) !important}`
      +`#tsn-input-preview .tsn-preview-original-label,#tsn-input-preview .tsn-preview-translation-label{font-size:calc(12.5px * ${scale}) !important}`
      +`#tsn-input-preview .tsn-preview-annotations button{font-size:calc(12px * ${scale}) !important}`
      +`#tsn-input-preview .tsn-preview-cancel{font-size:calc(13px * ${scale}) !important}`
      +`#tsn-input-preview .tsn-preview-confirm{font-size:calc(13.5px * ${scale}) !important}`
      +`#tsn-input-preview .tsn-preview-langs button,#tsn-input-preview .tsn-preview-lang-more{font-size:calc(13px * ${scale}) !important}`;
  }
  function load(){tsnSafe(()=>chrome.storage.local.get(['customFontSettings','tsn_pro_unlocked'],(r)=>{r=r||{};applyFont(r.customFontSettings,r.tsn_pro_unlocked===true);}));}
  load();
  tsnSafe(()=>chrome.storage.onChanged.addListener((changes,area)=>{if(tsnAlive()&&area==='local'&&(changes.customFontSettings||changes.tsn_pro_unlocked))load();}));
  let lastPath=location.pathname;
  const fontTimer=setInterval(()=>{if(!tsnAlive()){clearInterval(fontTimer);return;}if(location.pathname!==lastPath){lastPath=location.pathname;load();}},1000);
})();
