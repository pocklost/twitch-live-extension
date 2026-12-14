importScripts('cloud-drive.js');
const TSN_DEBUG = false;
const debugLog = (...args) => { if (TSN_DEBUG) debugLog(...args); };

const TWITCH_API_BASE = 'https://api.twitch.tv/helix';
const TWITCH_OAUTH_BASE = 'https://id.twitch.tv/oauth2/authorize';
const TWITCH_TOKEN_BASE = 'https://id.twitch.tv/oauth2/token';

const TWITCH_CLIENT_ID = 'pujtelt7e3go829amtruwhoeido1rx';
const TWITCH_GQL_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const REDIRECT_URI = chrome.identity ? chrome.identity.getRedirectURL() : 'https://www.twitch.tv';

// Kick (client-credentials public polling)
const KICK_PUBLIC_CHANNEL_API = 'https://api.kick.com/public/v1/channels?slug=';
const KICK_OAUTH_TOKEN_BASE = 'https://id.kick.com/oauth/token';
const KICK_CLIENT_ID = '01K36JDZPC2X6DM9YN8NBJDMCH';
const KICK_CLIENT_SECRET = '1772e9969e4a9f42853975c66cb5b3c54f2aba8e2b6de2ba34179f83ff53ced5';
const AUTO_AUTH_BLOCK_MS = 12 * 60 * 60 * 1000;

const STORAGE = {
  channels: 'tsn_channels',
  kickChannels: 'tsn_kick_channels',
  onlineIndex: 'tsn_online_index',
  lastNotifiedAt: 'tsn_last_notified_at',
  settings: 'tsn_settings',
  accessToken: 'tsn_access_token',
  tokenExpiry: 'tsn_token_expiry',
  notificationSettings: 'tsn_notification_settings',
  followDates: 'tsn_follow_dates',
  lastStreamTimes: 'tsn_last_stream_times',
  cachedStreams: 'tsn_cached_streams',
  cachedAt: 'tsn_cached_at',
  kickAppAccessToken: 'tsn_kick_app_access_token',
  kickAppTokenExpiry: 'tsn_kick_app_token_expiry',
  countdownStartTime: 'tsn_countdown_start_time',
  pollInterval: 'tsn_poll_interval',
  authAutoBlockedUntil: 'tsn_auth_auto_blocked_until',
  authBlockReason: 'tsn_auth_block_reason',
  audioPlayback: 'tsn_audio_playback',
  audioVolume: 'tsn_audio_volume'
};

async function fetchWithRetry(url, init = {}, label = 'request', options = {}) {
  const maxAttempts = options.maxAttempts || 5;
  const baseDelayMs = options.baseDelayMs || 500;
  const timeoutMs = options.timeoutMs || 15000;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);
      if ((response.status === 429 || response.status >= 500) && attempt < maxAttempts) {
        const retryAfter = Number(response.headers.get('Retry-After'));
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 5000)
          : baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 250;
        console.warn(`[Twitch API] ${label} HTTP ${response.status}, retry in ${Math.round(waitMs)}ms`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }
      return response;
    } catch (err) {
      clearTimeout(timeoutId);
      lastError = err;
      const retriable = err instanceof TypeError || err?.name === 'AbortError';
      if (!retriable || attempt === maxAttempts) break;
      const waitMs = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 250;
      console.warn(`[Twitch API] ${label} failed (attempt ${attempt}/${maxAttempts}), retry in ${waitMs}ms:`, err?.message || err);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  const error = new Error(`${label} network request failed: ${String(lastError?.message || lastError)}`);
  error.cause = lastError;
  error.retriable = true;
  throw error;
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetch(url, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timeoutId); }
}
function clampPollMinutes(value, fallback = 1) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1440, Math.max(1, Math.round(n))) : fallback;
}
function normalizeChannelName(value) {
  const raw = typeof value === 'string' ? value : (value?.username || value?.login || '');
  return String(raw).trim().toLowerCase().replace(/^@/, '');
}
function normalizeFavorites(value) {
  const out = {};
  if (Array.isArray(value)) {
    value.forEach((item) => {
      const login = normalizeChannelName(item);
      if (login) out[login] = true;
    });
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, enabled]) => {
      const login = normalizeChannelName(key);
      if (login && enabled) out[login] = true;
    });
  }
  return out;
}

function normalizeFollowedChannelEntry(entry) {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const username = entry.toLowerCase();
    return username ? { username, followedAt: null, displayName: entry } : null;
  }
  const username = String(entry.username || entry.login || '').toLowerCase();
  if (!username) return null;
  return {
    username,
    followedAt: entry.followedAt || entry.followed_at || null,
    displayName: entry.displayName || entry.display_name || username
  };
}

class StreamStateManager {
  async read(keys) {
    return new Promise((resolve, reject) => chrome.storage.local.get(keys, (result) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message)); else resolve(result || {});
    }));
  }

  async write(values) {
    return new Promise((resolve, reject) => chrome.storage.local.set(values, () => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message)); else resolve();
    }));
  }

  async getChannels() {
    const data = await this.read([STORAGE.channels]);
    const raw = Array.isArray(data[STORAGE.channels]) ? data[STORAGE.channels] : [];
    return Array.from(new Set(raw.map(normalizeChannelName).filter(Boolean)));
  }

  async setChannels(channels) {
    const list = Array.from(new Set((channels || []).map(normalizeChannelName).filter(Boolean)));
    await this.write({ [STORAGE.channels]: list });
    return list;
  }

  async getKickChannels() {
    const data = await this.read([STORAGE.kickChannels]);
    const raw = Array.isArray(data[STORAGE.kickChannels]) ? data[STORAGE.kickChannels] : [];
    return Array.from(new Set(raw.map(normalizeChannelName).filter(Boolean)));
  }

  async setKickChannels(channels) {
    const list = Array.from(new Set((channels || []).map(normalizeChannelName).filter(Boolean)));
    await this.write({ [STORAGE.kickChannels]: list });
    return list;
  }

  async setChannelsWithData(channelsData) {
    await this.write({ [STORAGE.channels]: channelsData });
    return channelsData;
  }

  async getChannelsWithData() {
    const data = await this.read([STORAGE.channels]);
    return Array.isArray(data[STORAGE.channels]) ? data[STORAGE.channels] : [];
  }

  async getFollowDates() {
    const data = await this.read([STORAGE.followDates]);
    return data[STORAGE.followDates] || {};
  }

  async setFollowDates(followDates) {
    await this.write({ [STORAGE.followDates]: followDates });
  }

  async updateFollowDate(username, date) {
    const followDates = await this.getFollowDates();
    if (!followDates[username]) {
      followDates[username] = date;
      await this.setFollowDates(followDates);
    }
  }

  async getLastStreamTimes() {
    const data = await this.read([STORAGE.lastStreamTimes]);
    return data[STORAGE.lastStreamTimes] || {};
  }

  async setLastStreamTimes(lastStreamTimes) {
    await this.write({ [STORAGE.lastStreamTimes]: lastStreamTimes });
  }

  async updateLastStreamTime(username, streamTime) {
    const lastStreamTimes = await this.getLastStreamTimes();
    lastStreamTimes[username] = streamTime;
    await this.setLastStreamTimes(lastStreamTimes);
  }

  async getAccessToken() {
    const data = await this.read([STORAGE.accessToken, STORAGE.tokenExpiry]);
    const token = data[STORAGE.accessToken];
    const expiry = data[STORAGE.tokenExpiry];
    
    if (token && expiry && Date.now() < expiry) {
      return token;
    }
    return null;
  }

  async setAutoAuthBlocked(reason = 'unknown', blockMs = AUTO_AUTH_BLOCK_MS) {
    const blockedUntil = Date.now() + blockMs;
    await this.write({
      [STORAGE.authAutoBlockedUntil]: blockedUntil,
      [STORAGE.authBlockReason]: reason
    });
  }

  async clearAutoAuthBlocked() {
    await this.write({
      [STORAGE.authAutoBlockedUntil]: null,
      [STORAGE.authBlockReason]: null
    });
  }

  async handleUnauthorizedToken(reason = 'token_invalid') {
    await this.write({
      [STORAGE.accessToken]: null,
      [STORAGE.tokenExpiry]: null
    });
    await this.setAutoAuthBlocked(reason);
  }

  async validateAccessToken(accessToken) {
    if (!accessToken) return { valid: false, reason: 'missing_token' };
    try {
      const response = await fetchWithTimeout(`${TWITCH_API_BASE}/users`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': TWITCH_CLIENT_ID
        }
      });
      if (response.ok) {
        return { valid: true };
      }
      if (response.status === 401 || response.status === 403) {
        return { valid: false, reason: 'token_invalid' };
      }
      return { valid: false, reason: `http_${response.status}`, retriable: true };
    } catch (error) {
      debugLog('validateAccessToken network error:', error?.message || error);
      return { valid: false, reason: 'network_error', retriable: true };
    }
  }

  async ensureAccessToken(options = {}) {
    const { interactive = false, source = 'auto' } = options;
    const existing = await this.getAccessToken();
    if (existing) return existing;

    if (!interactive) return null;

    if (source !== 'manual') {
      const authState = await this.read([STORAGE.authAutoBlockedUntil, STORAGE.authBlockReason]);
      const blockedUntil = Number(authState[STORAGE.authAutoBlockedUntil] || 0);
      if (blockedUntil > Date.now()) {
        const reason = authState[STORAGE.authBlockReason] || 'unknown';
        debugLog(`Auto auth blocked until ${new Date(blockedUntil).toISOString()} (reason: ${reason})`);
        return null;
      }
    }

    try {
      const fresh = await this.authorizeUser({ source });
      return fresh;
    } catch (error) {
      if (source !== 'manual') {
        await this.setAutoAuthBlocked('authorize_failed');
        return null;
      }
      throw error;
    }
  }

  async authorizeUser(options = {}) {
    const { source = 'manual' } = options;
    debugLog('Starting OAuth authorization...');
    
    if (TWITCH_CLIENT_ID === 'YOUR_CLIENT_ID_HERE') {
      throw new Error('Please configure your Twitch Client ID in background.js');
    }
    
    const oauthState = crypto.randomUUID();
    const authUrl = `${TWITCH_OAUTH_BASE}?` + new URLSearchParams({
      client_id: TWITCH_CLIENT_ID,
      redirect_uri: 'https://twitch.tv',
      response_type: 'token',
      scope: 'user:read:email user:read:follows',
      state: oauthState
    });
    
    try {
      const win = await chrome.windows.create({ url: authUrl, type: 'popup', width: 600, height: 800, focused: true });
      const windowId = win.id;
      let tabs = await chrome.tabs.query({ windowId });
      const tabId = tabs && tabs[0] ? tabs[0].id : null;
      if (!tabId) throw new Error('Authorization popup tab not found');

      return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          chrome.windows.onRemoved.removeListener(onWindowRemoved);
          fn(value);
        };
        const onWindowRemoved = (removedId) => {
          if (removedId === windowId) finish(reject, new Error('Authorization window was closed'));
        };
        const deadline = setTimeout(() => {
          chrome.windows.remove(windowId).catch(() => {});
          finish(reject, new Error('Authorization timed out'));
        }, 5 * 60 * 1000);
        chrome.windows.onRemoved.addListener(onWindowRemoved);
        const checkTab = async () => {
          if (settled) return;
          try {
            const currentTab = await chrome.tabs.get(tabId);
            if (!currentTab || !currentTab.url) {
              setTimeout(checkTab, 1000);
              return;
            }
            if (currentTab.url.includes('access_token=')) {
              const url = new URL(currentTab.url);
              const fragment = url.hash.substring(1);
              const params = new URLSearchParams(fragment);
              const accessToken = params.get('access_token');
              if (params.get('state') !== oauthState) {
                await chrome.windows.remove(windowId).catch(() => {});
                finish(reject, new Error('Authorization state mismatch'));
                return;
              }
              if (accessToken) {
                await this.write({
                  [STORAGE.accessToken]: accessToken,
                  [STORAGE.tokenExpiry]: Date.now() + (Math.max(60, Number(params.get('expires_in')) || 60 * 60 * 24 * 30) * 1000),
                  [STORAGE.authAutoBlockedUntil]: null,
                  [STORAGE.authBlockReason]: null
                });
                await chrome.tabs.update(tabId, { url: chrome.runtime.getURL('authorization-success.html') });
                debugLog('User authorized successfully');
                finish(resolve, accessToken);
                return;
              } else {
                await chrome.windows.remove(windowId);
                finish(reject, new Error('No access token received'));
                return;
              }
            } else if (currentTab.url.includes('error=')) {
              await chrome.windows.remove(windowId);
              finish(reject, new Error('Authorization was denied or failed'));
              return;
            } else {
              setTimeout(checkTab, 1000);
            }
          } catch (e) {
            finish(reject, new Error('Authorization window was closed or not accessible'));
          }
        };
        setTimeout(checkTab, 2000);
      });
    } catch (error) {
      console.error('Authorization failed:', error);
      if (source !== 'manual') {
        await this.setAutoAuthBlocked('authorize_failed');
      }
      throw error;
    }
  }

  async fetchStatuses(usernames) {
    if (!usernames || usernames.length === 0) return {};
    
    if (TWITCH_CLIENT_ID === 'YOUR_CLIENT_ID_HERE') {
      console.error('Twitch Client ID not configured! Please set your Client ID in background.js');
      throw new Error('Twitch Client ID not configured');
    }
    
    try {
      const accessToken = await this.ensureAccessToken({ interactive: true, source: 'auto' });
      if (!accessToken) {
        const err = new Error('No Twitch access token');
        err.code = 'TSN_NO_TOKEN';
        throw err;
      }
      const lower = Array.from(new Set(usernames.map((u) => u.toLowerCase())));
      
      const userIds = await this.getUserIds(lower, accessToken);
      if (Object.keys(userIds).length === 0) {
        console.warn('No valid user IDs found for the requested usernames');
        const result = {};
        for (const login of lower) {
          result[login] = undefined;
        }
        return result;
      }
      
      const userIdArray = Object.values(userIds).map(user => user.id);
      const batchSize = 100;
      const result = {};
      
      for (const login of lower) {
        result[login] = undefined;
      }
      
      for (let i = 0; i < userIdArray.length; i += batchSize) {
        const batch = userIdArray.slice(i, i + batchSize);
        debugLog(`Fetching streams for batch ${Math.floor(i / batchSize) + 1}, user IDs: ${batch.join(', ')}`);
        
        const url = new URL(`${TWITCH_API_BASE}/streams`);
        batch.forEach(userId => {
          url.searchParams.append('user_id', userId);
        });
        
        const response = await fetchWithTimeout(url.toString(), {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Client-Id': TWITCH_CLIENT_ID
          }
        });
        
        if (!response.ok) {
          const errorText = await response.text();
          if (response.status === 401) {
            await this.handleUnauthorizedToken('token_invalid');
          }
          console.error(`Twitch API failed for batch ${Math.floor(i / batchSize) + 1}: ${response.status} ${response.statusText}`, errorText);
          throw new Error(`Twitch API failed for batch ${Math.floor(i / batchSize) + 1}: ${response.status} - ${errorText}`);
        }
        
        const data = await response.json();
        const streams = data.data || [];
        
        for (const stream of streams) {
          const login = stream.user_login.toLowerCase();
          if (lower.includes(login)) {
            const userInfo = userIds[login];
            result[login] = {
              username: login,
              channel: {
                display_name: stream.user_name,
                status: stream.title,
                profile_image_url: userInfo ? userInfo.profile_image_url : null
              },
              game: stream.game_name,
              viewers: stream.viewer_count,
              created_at: stream.started_at
            };
            
            await this.updateLastStreamTime(login, stream.started_at);
          }
        }
        
        if (i + batchSize < userIdArray.length) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      
      debugLog('Twitch API success:', result);
      return result;
      
    } catch (error) {
      console.error('Twitch API error:', error);
      throw error;
    }
  }

  async getUserIds(usernames, accessToken) {
    const batchSize = 100;
    const result = {};
    
    for (let i = 0; i < usernames.length; i += batchSize) {
      const batch = usernames.slice(i, i + batchSize);
      const url = new URL(`${TWITCH_API_BASE}/users`);
      
      batch.forEach(login => {
        url.searchParams.append('login', login);
      });
      
      debugLog(`Fetching user IDs for batch: ${batch.join(', ')}`);
      
      const response = await fetchWithTimeout(url.toString(), {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': TWITCH_CLIENT_ID
        }
      });
      
      if (!response.ok) {
        if (response.status === 401) {
          await this.handleUnauthorizedToken('token_invalid');
        }
        console.error(`User lookup failed for batch: ${response.status} ${response.statusText}`);
        throw new Error(`User lookup failed: ${response.status}`);
      }
      
      const data = await response.json();
      const users = data.data || [];
      
      for (const user of users) {
        result[user.login.toLowerCase()] = {
          id: user.id,
          profile_image_url: user.profile_image_url
        };
      }
    }
    
    debugLog(`Found user IDs for: ${Object.keys(result).join(', ')}`);
    return result;
  }

  async getFollowedChannels(accessToken, options = {}) {
    const { fallbackOnNetworkError = true } = options;
    try {
      if (!accessToken) {
        throw new Error('Missing Twitch access token');
      }

      debugLog('Getting followed channels with token:', accessToken ? 'present' : 'missing');
      
      let userId = null;
      try {
        const cachedId = await chrome.storage.local.get(['tsn_twitch_user_id']);
        userId = cachedId.tsn_twitch_user_id || null;
      } catch (_) {}
      const userResponse = userId ? null : await fetchWithRetry(`${TWITCH_API_BASE}/users`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': TWITCH_CLIENT_ID
        }
      }, 'get user info', { maxAttempts: 2, timeoutMs: 8000 });
      
      if (userResponse) debugLog('User info response status:', userResponse.status);

      if (userResponse && !userResponse.ok) {
        const errorText = await userResponse.text();
        if (userResponse.status === 401) {
          await this.handleUnauthorizedToken('token_invalid');
        }
        console.error('User info error:', errorText);
        throw new Error(`Failed to get user info: ${userResponse.status} - ${errorText}`);
      }
      
      if (!userId) {
        const userData = await userResponse.json();
        if (!userData.data || userData.data.length === 0) {
          throw new Error('No user data found in response');
        }
        userId = userData.data[0].id;
        try { await chrome.storage.local.set({ tsn_twitch_user_id: userId }); } catch (_) {}
      }
      debugLog('Current user ID:', userId);
      
      let allFollowedChannels = [];
      let cursor = null;
      let page = 1;
      const maxPages = 20;
      
      do {
        const followUrl = `${TWITCH_API_BASE}/channels/followed?user_id=${userId}&first=100${cursor ? `&after=${cursor}` : ''}`;
        debugLog(`Fetching followed channels page ${page} from:`, followUrl);
        
        const followResponse = await fetchWithRetry(followUrl, {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Client-Id': TWITCH_CLIENT_ID
          }
        }, `get followed channels page ${page}`, { maxAttempts: 2, timeoutMs: 8000 });
        
        debugLog(`Followed channels page ${page} response status:`, followResponse.status);
        
        if (!followResponse.ok) {
          const errorText = await followResponse.text();
          console.error(`Failed to get followed channels page ${page}: ${followResponse.status} ${followResponse.statusText}`, errorText);
          throw new Error(`Failed to get followed channels page ${page}: ${followResponse.status} - ${errorText}`);
        }
        
        const followData = await followResponse.json();
        debugLog(`Follow data page ${page} response:`, followData);
        
        const pageChannels = followData.data || [];
        allFollowedChannels = allFollowedChannels.concat(pageChannels);
        
        debugLog(`Page ${page}: Found ${pageChannels.length} channels, total so far: ${allFollowedChannels.length}`);
        
        cursor = followData.pagination?.cursor;
        page++;
        
        if (cursor && page <= maxPages) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        
      } while (cursor && page <= maxPages);
      
      debugLog(`Found total ${allFollowedChannels.length} followed channels across ${page - 1} pages`);
      debugLog('All followed channels data:', allFollowedChannels);
      
      const result = allFollowedChannels.map(channel => {
        const login = channel.broadcaster_login || channel.login;
        const followedAt = channel.followed_at;
        const displayName = channel.broadcaster_name || channel.display_name || login;
        
        debugLog('Processing channel:', {
          login: login,
          followedAt: followedAt,
          displayName: displayName,
          fullChannel: channel
        });
        
        if (!login) {
          console.warn('Channel missing login:', channel);
        }
        return login ? {
          username: login.toLowerCase(),
          followedAt: followedAt,
          displayName: displayName
        } : null;
      }).filter(Boolean);
      
      debugLog('Processed followed channels with dates:', result);
      return result;
      
    } catch (error) {
      const isNetworkError = error?.retriable || /network request failed/i.test(String(error?.message || ''));
      if (fallbackOnNetworkError && isNetworkError) {
        const cached = await this.getChannelsWithData();
        const normalized = cached.map(normalizeFollowedChannelEntry).filter(Boolean);
        if (normalized.length > 0) {
          console.warn(`[Twitch API] getFollowedChannels failed (${error.message}), using ${normalized.length} cached channels`);
          return normalized;
        }
      }
      console.error('Error getting followed channels:', error.message || error);
      throw error;
    }
  }

  async getChannelVods(username, accessToken, limit = 20, after = null) {
    try {
      debugLog(`Getting VODs for channel: ${username}`);
      
      const userResponse = await fetchWithTimeout(`${TWITCH_API_BASE}/users?login=${username}`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': TWITCH_CLIENT_ID
        }
      });
      
      if (!userResponse.ok) {
        if (userResponse.status === 401) {
          await this.handleUnauthorizedToken('token_invalid');
        }
        throw new Error(`Failed to get user info: ${userResponse.status}`);
      }
      
      const userData = await userResponse.json();
      if (!userData.data || userData.data.length === 0) {
        throw new Error('User not found');
      }
      
      const userId = userData.data[0].id;
      debugLog(`User ID for ${username}: ${userId}`);
      
      const vodsUrl = `${TWITCH_API_BASE}/videos?user_id=${userId}&type=archive&first=${limit}${after ? `&after=${after}` : ''}`;
      debugLog(`Fetching VODs from: ${vodsUrl}`);
      
      const vodsResponse = await fetchWithTimeout(vodsUrl, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': TWITCH_CLIENT_ID
        }
      });
      
      if (!vodsResponse.ok) {
        const errorText = await vodsResponse.text();
        console.error(`Failed to get VODs: ${vodsResponse.status} ${vodsResponse.statusText}`, errorText);
        throw new Error(`Failed to get VODs: ${vodsResponse.status} - ${errorText}`);
      }
      
      const vodsData = await vodsResponse.json();
      debugLog(`Found ${vodsData.data?.length || 0} VODs for ${username}`);
      const items = vodsData.data || [];
      const parseTokenRestricted = (val) => {
        try {
          const tok = JSON.parse(val || '{}');
          const chansub = tok?.chansub || {};
          const list = Array.isArray(chansub?.restricted_bitrates) ? chansub.restricted_bitrates : [];
          const hasHi = list.some(q => ['chunked','1080p60','1080p','900p60','720p60','720p'].includes(String(q).toLowerCase()));
          const untilZero = typeof chansub?.view_until === 'number' && chansub.view_until === 0;
          return !!(hasHi || untilZero);
        } catch (_) { return false; }
      };
      const batchedFetch = async (vodIds) => {
        const makePersistedEntry = (id) => ({
          operationName: 'PlaybackAccessToken',
          variables: { vodID: String(id), playerType: 'site' },
          extensions: { persistedQuery: { version: 1, sha256Hash: '0828119ded1c146d1b26445102f0d6c2e94c32ad9d19d9a16c76b0ae6d2a5c6d' } }
        });
        const makeQueryEntry = (id) => ({
          operationName: 'PlaybackAccessToken',
          variables: { vodID: String(id), playerType: 'site' },
          query: 'query PlaybackAccessToken($vodID: ID!, $playerType: String!) {\n  videoPlaybackAccessToken(id: $vodID, params: {platform: "web", playerBackend: "mediaplayback", playerType: $playerType}) {\n    value\n    signature\n    __typename\n  }\n}'
        });
        const headers = { 'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko', 'Content-Type': 'application/json' };
        const persistedBody = JSON.stringify(vodIds.map(makePersistedEntry));
        const r1 = await fetchWithTimeout('https://gql.twitch.tv/gql', { method: 'POST', headers, body: persistedBody });
        let results = [];
        let needFallback = [];
        if (r1.ok) {
          const arr = await r1.json();
          results = Array.isArray(arr) ? arr : [];
          results.forEach((res, idx) => {
            if (Array.isArray(res?.errors) && res.errors.some(e => String(e?.message).includes('PersistedQueryNotFound'))) {
              needFallback.push(vodIds[idx]);
            }
          });
        } else {
          needFallback = vodIds.slice();
        }
        if (needFallback.length > 0) {
          const fallbackBody = JSON.stringify(needFallback.map(makeQueryEntry));
          const r2 = await fetchWithTimeout('https://gql.twitch.tv/gql', { method: 'POST', headers, body: fallbackBody });
          if (r2.ok) {
            const arr2 = await r2.json();
            const mapIndex = new Map(needFallback.map((id, i) => [id, i]));
            vodIds.forEach((id, idx) => {
              if (needFallback.includes(id)) {
                const i2 = mapIndex.get(id);
                results[idx] = Array.isArray(arr2) ? arr2[i2] : undefined;
              }
            });
          }
        }
        const idToFlag = new Map();
        vodIds.forEach((id, idx) => {
          const res = results[idx];
          if (!res || Array.isArray(res?.errors)) {
            idToFlag.set(id, false);
          } else {
            const val = res?.data?.videoPlaybackAccessToken?.value;
            idToFlag.set(id, parseTokenRestricted(val));
          }
        });
        return idToFlag;
      };
      const batchSize = 30;
      const vodIds = items.map(v => v.id);
      const flagsMap = new Map();
      for (let i = 0; i < vodIds.length; i += batchSize) {
        const slice = vodIds.slice(i, i + batchSize);
        try {
          const part = await Promise.race([
            batchedFetch(slice),
            new Promise((resolve) => setTimeout(() => resolve(new Map(slice.map(id => [id, false]))), 2000))
          ]);
          part.forEach((val, key) => flagsMap.set(key, !!val));
        } catch (_) {
          slice.forEach(id => flagsMap.set(id, false));
        }
      }
      const enriched = items.map(v => ({
        ...v,
        isSubscriberOnly: !!flagsMap.get(v.id),
        user_login: v.user_login || username
      }));
      return { items: enriched, cursor: vodsData.pagination?.cursor || null };
      
    } catch (error) {
      console.error(`Error getting VODs for ${username}:`, error);
      throw error;
    }
  }


  async updateBadge(onlineCount) {
    try {
      debugLog('Updating badge with count:', onlineCount);
      chrome.action.setBadgeText({ text: onlineCount > 0 ? String(onlineCount) : '' });
      chrome.action.setBadgeBackgroundColor({ color: '#5cb85c' });
      debugLog('Badge updated successfully');
    } catch (error) {
      console.error('Error updating badge:', error);
    }
  }

  async startCountdown(pollIntervalMinutes) {
    const pollIntervalSeconds = pollIntervalMinutes * 60;
    const startTime = Date.now();
    
    await this.write({
      [STORAGE.countdownStartTime]: startTime,
      [STORAGE.pollInterval]: pollIntervalSeconds
    });
    
    debugLog(`Countdown started: ${pollIntervalSeconds} seconds from now`);
  }

  async getCountdownRemaining() {
    const data = await this.read([STORAGE.countdownStartTime, STORAGE.pollInterval]);
    const startTime = data[STORAGE.countdownStartTime];
    const pollInterval = data[STORAGE.pollInterval];
    
    if (!startTime || !pollInterval) {
      return 0;
    }
    
    const elapsed = Math.floor((Date.now() - startTime) / 1000);
    const remaining = Math.max(0, pollInterval - elapsed);
    
    return remaining;
  }

  async notifyNewLives(liveMap) {
    const settingsObj = await this.read([STORAGE.settings, STORAGE.notificationSettings, STORAGE.channels]);
    const settings = settingsObj[STORAGE.settings] || {};
    const notificationSettings = settingsObj[STORAGE.notificationSettings] || {};
    const channels = settingsObj[STORAGE.channels] || [];
    
    if (settings.muteNotifications) {
      const currentlyLiveIds = Object.keys(liveMap).filter((id) => liveMap[id] && liveMap[id].channel);
      const newIndex = {};
      currentlyLiveIds.forEach((l) => (newIndex[l] = true));
      const { [STORAGE.lastNotifiedAt]: lastNotifiedAt } = await this.read([STORAGE.lastNotifiedAt]);
      await this.write({ [STORAGE.onlineIndex]: newIndex, [STORAGE.lastNotifiedAt]: lastNotifiedAt || {} });
      return;
    }
    
    const { [STORAGE.onlineIndex]: prevIndex, [STORAGE.lastNotifiedAt]: lastNotifiedAt } = await this.read([
      STORAGE.onlineIndex,
      STORAGE.lastNotifiedAt
    ]);
    const previous = prevIndex || {};
    const lastTimes = lastNotifiedAt || {};
    
    const currentlyLive = Object.keys(liveMap).filter(login => liveMap[login] && liveMap[login].channel);
    debugLog('Currently live users:', currentlyLive);
    debugLog('Previous live users:', Object.keys(previous));
    debugLog('Auto-follow enabled:', settings.autoFollow);
    debugLog('Notification settings:', notificationSettings);
    
    const trackedChannels = new Set([
      ...(channels || []),
      ...Object.keys(notificationSettings)
    ]);
    debugLog('Tracked channels:', Array.from(trackedChannels));
    
    for (const login of currentlyLive) {
      if (!trackedChannels.has(login)) {
        debugLog(`Skipping ${login} - not in tracked channels`);
        continue;
      }
      if (!previous[login]) {
        const s = liveMap[login];
        const last = lastTimes[login] || 0;
        
        let shouldNotify = false;
        
        debugLog(`Checking notification for ${login}:`, {
          notificationSettings: notificationSettings[login],
          allNotificationSettings: notificationSettings
        });
        
        if (notificationSettings[login] === true) {
          shouldNotify = true;
          debugLog(`Notification enabled for ${login} (explicitly enabled)`);
        } else if (notificationSettings[login] === false) {
          shouldNotify = false;
          debugLog(`Notification disabled for ${login} (explicitly disabled)`);
        } else {
          shouldNotify = false;
          debugLog(`Notification disabled for ${login} (default - no setting)`);
        }
        
        if (Date.now() - last > 15 * 60 * 1000) {
          if (shouldNotify) {
            debugLog(`Sending notification for ${login}: ${s.channel.display_name}`);
            chrome.notifications.create(`live_${login}_${Date.now()}`, {
              type: 'basic',
              iconUrl: 'icons/icon128.png',
              requireInteraction: true,
              title: tsnI18n('streamStartedNotification', [s.channel.display_name]),
              message: `${s.channel.status} — ${s.game}`
            });
            lastTimes[login] = Date.now();
          } else {
            debugLog(`Skipping notification for ${login} (notification disabled)`);
          }
        } else {
          debugLog(`Rate limited for ${login}, last notification: ${new Date(last).toLocaleString()}`);
        }
      }
    }

    const newIndex = {};
    currentlyLive.forEach((l) => (newIndex[l] = true));
    await this.write({ [STORAGE.onlineIndex]: newIndex, [STORAGE.lastNotifiedAt]: lastTimes });
  }

  async notifyNewLivesCombined(liveMap) {
    const settingsObj = await this.read([STORAGE.settings, STORAGE.notificationSettings]);
    const settings = settingsObj[STORAGE.settings] || {};
    const notificationSettings = settingsObj[STORAGE.notificationSettings] || {};

    if (settings.muteNotifications) {
      debugLog('Notifications are muted');
      return;
    }

    const { [STORAGE.onlineIndex]: prevIndex, [STORAGE.lastNotifiedAt]: lastNotifiedAt } = await this.read([
      STORAGE.onlineIndex,
      STORAGE.lastNotifiedAt
    ]);
    const previous = prevIndex || {};
    const lastTimes = lastNotifiedAt || {};

    const currentlyLiveIds = Object.keys(liveMap).filter((id) => liveMap[id] && liveMap[id].channel);
    const twitchLiveBySlugLower = new Set();
    currentlyLiveIds.forEach((id) => {
      if (!id || id.startsWith('kick:')) return;
      if (liveMap[id]?.channel) twitchLiveBySlugLower.add(String(id).toLowerCase());
    });

    for (const id of currentlyLiveIds) {
      if (previous[id]) continue;

      const s = liveMap[id];
      if (!s?.channel) continue;

      const isKick = id.startsWith('kick:');

      if (isKick) {
        const slugLower = id.slice('kick:'.length).toLowerCase();
        const kickKey = `kick:${slugLower}`;
        // 同名 Twitch 也正直播：只發 Twitch 通知，不發 Kick
        if (twitchLiveBySlugLower.has(slugLower)) continue;

        if (notificationSettings[kickKey] !== true) continue;

        const last = lastTimes[id] || 0;
        if (Date.now() - last <= 15 * 60 * 1000) {
          debugLog(`Rate limited for ${id}, last notification: ${new Date(last).toLocaleString()}`);
          continue;
        }

        const gamePart = s.game ? ` — ${s.game}` : '';
        const message = `${s.channel.status}${gamePart}`;
        chrome.notifications.create(`kick_live_${slugLower}_${Date.now()}`, {
          type: 'basic',
          iconUrl: 'icons/icon128.png',
              requireInteraction: true,
          title: tsnI18n('streamStartedNotification', [s.channel.display_name]),
          message
        });
        lastTimes[id] = Date.now();
        continue;
      }

      // Twitch 通知
      const login = id;
      const shouldNotify = notificationSettings[login] === true;
      if (!shouldNotify) continue;

      const last = lastTimes[id] || 0;
      if (Date.now() - last <= 15 * 60 * 1000) {
        debugLog(`Rate limited for ${id}, last notification: ${new Date(last).toLocaleString()}`);
        continue;
      }

      const gamePart = s.game ? ` — ${s.game}` : '';
      const message = `${s.channel.status}${gamePart}`;
      chrome.notifications.create(`live_${id}_${Date.now()}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
              requireInteraction: true,
        title: tsnI18n('streamStartedNotification', [s.channel.display_name]),
        message
      });
      lastTimes[id] = Date.now();
    }

    const newIndex = {};
    currentlyLiveIds.forEach((l) => (newIndex[l] = true));
    await this.write({ [STORAGE.onlineIndex]: newIndex, [STORAGE.lastNotifiedAt]: lastTimes });
  }
}

const tracker = new StreamStateManager();

async function handleVodRequest(msg, sendResponse) {
  debugLog('VOD request received:', msg);
  try {
    const accessToken = await tracker.ensureAccessToken({ interactive: false });
    if (!accessToken) {
      throw new Error('Not authorized');
    }
    
    debugLog('Getting VODs for username:', msg.username);
    const { items, cursor } = await tracker.getChannelVods(msg.username, accessToken, msg.limit || 20, msg.after || null);
    debugLog('VODs retrieved successfully:', items.length, 'cursor:', cursor);
    sendResponse({ ok: true, items, cursor });
  } catch (e) {
    console.error('Error getting VODs:', e);
    sendResponse({ error: String(e?.message || e) });
  }
}

let kickTokenInFlight = null;
async function getKickAppAccessToken() {
  if (kickTokenInFlight) return kickTokenInFlight;
  kickTokenInFlight = getKickAppAccessTokenOnce().finally(() => { kickTokenInFlight = null; });
  return kickTokenInFlight;
}
async function getKickAppAccessTokenOnce() {
  const { [STORAGE.kickAppAccessToken]: accessToken, [STORAGE.kickAppTokenExpiry]: expiresAt } = await chrome.storage.local.get([
    STORAGE.kickAppAccessToken,
    STORAGE.kickAppTokenExpiry
  ]);

  if (accessToken && expiresAt && Date.now() < expiresAt - 60000) {
    return accessToken;
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: KICK_CLIENT_ID,
    client_secret: KICK_CLIENT_SECRET
  });

  const response = await fetchWithTimeout(KICK_OAUTH_TOKEN_BASE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json'
    },
    body
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Kick app token failed: ${response.status} - ${errorText}`);
  }

  const json = await response.json();
  const newExpiresAt = Date.now() + (Math.max(300, Number(json.expires_in) || 3600) * 1000);

  await chrome.storage.local.set({
    [STORAGE.kickAppAccessToken]: json.access_token,
    [STORAGE.kickAppTokenExpiry]: newExpiresAt
  });

  return json.access_token;
}

function getKickStartedAt(channelInfo) {
  const stream = channelInfo?.stream || {};
  // Kick's payload naming can vary; keep a few fallbacks.
  const val =
    stream.started_at ||
    stream.startedAt ||
    stream.created_at ||
    stream.started_time ||
    channelInfo?.started_at ||
    channelInfo?.startedAt ||
    null;

  if (typeof val === 'number' && Number.isFinite(val)) {
    // Heuristic: treat small values as seconds.
    const ms = val < 1e12 ? val * 1000 : val;
    return new Date(ms).toISOString();
  }

  return val;
}

async function fetchKickPublicChannelInfo(slug) {
  const appToken = await getKickAppAccessToken();
  const apiUrl = `${KICK_PUBLIC_CHANNEL_API}${encodeURIComponent(slug)}`;

  const response = await fetchWithTimeout(apiUrl, {
    headers: {
      Authorization: `Bearer ${appToken}`,
      Accept: 'application/json'
    }
  });

  if (!response.ok) {
    if (response.status === 401) {
      await chrome.storage.local.remove([STORAGE.kickAppAccessToken, STORAGE.kickAppTokenExpiry]).catch(() => {});
    }
    const errorText = await response.text().catch(() => '');
    throw new Error(`Kick public channel failed: ${response.status} - ${errorText}`);
  }

  const data = await response.json();
  return data?.data?.[0] || null;
}

/** 角標 / 統計用：同名（不分大小寫）同時開台只算 Twitch 直播一格 */
function countDedupedLiveOnline(twitchLiveMap, kickLiveMap) {
  const twitchLiveLogins = new Set();
  let n = 0;
  for (const login of Object.keys(twitchLiveMap || {})) {
    if (twitchLiveMap[login]?.channel) {
      twitchLiveLogins.add(String(login).toLowerCase());
      n += 1;
    }
  }
  for (const key of Object.keys(kickLiveMap || {})) {
    if (!key.startsWith('kick:')) continue;
    if (!kickLiveMap[key]?.channel) continue;
    const slug = key.slice('kick:'.length).toLowerCase();
    if (twitchLiveLogins.has(slug)) continue;
    n += 1;
  }
  return n;
}

async function fetchKickStatuses(slugs, { concurrency = 8 } = {}) {
  const unique = Array.from(new Set((slugs || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean)));
  const result = {};
  unique.forEach((slug) => {
    result[`kick:${slug}`] = undefined;
  });

  for (let i = 0; i < unique.length; i += concurrency) {
    const batch = unique.slice(i, i + concurrency);
    const infos = await Promise.all(
      batch.map((slug) =>
        fetchKickPublicChannelInfo(slug)
          .then((info) => ({ slug, info }))
          .catch(() => ({ slug, info: null }))
      )
    );

    infos.forEach(({ slug, info }) => {
      const isLive = info?.stream?.is_live === true || info?.stream?.isLive === true;
      if (!info || !isLive) return;

      const stream = info.stream || {};
      const channel = {
        display_name: info.slug || slug,
        status: info.stream_title || stream.title || info.title || '',
        profile_image_url:
          info.profile_image_url ||
          stream.profile_image_url ||
          info?.user?.profile_image_url ||
          stream?.user?.profile_image_url ||
          null,
        // Kick 直播封面/縮圖：Kick 的欄位命名可能會變動，盡量用多種常見欄位嘗試。
        thumbnail_url:
          info.thumbnail_url ||
          info.thumbnailUrl ||
          stream.thumbnail_url ||
          stream.thumbnailUrl ||
          stream.thumbnail ||
          stream.cover_url ||
          stream.coverUrl ||
          stream.preview_url ||
          stream.previewUrl ||
          stream.image_url ||
          stream.imageUrl ||
          null
      };

      result[`kick:${slug}`] = {
        platform: 'kick',
        username: slug,
        channel,
        game: info.category?.name || info.category_name || '',
        viewers: stream.viewer_count || stream.viewers || 0,
        created_at: getKickStartedAt(info) || new Date().toISOString()
      };
    });
  }

  return result;
}

let pollInFlight = null;
let pollPending = false;
function performPollAndBroadcast() {
  if (pollInFlight) { pollPending = true; return pollInFlight; }
  pollInFlight = (async () => {
    try { await performPollOnce(); }
    finally {
      pollInFlight = null;
      if (pollPending) { pollPending = false; performPollAndBroadcast(); }
    }
  })();
  return pollInFlight;
}
async function performPollOnce() {
  const settingsObj = await tracker.read([STORAGE.settings]);
  const settings = settingsObj[STORAGE.settings] || {};
  
  const pollInterval = clampPollMinutes(settings.pollMinutes);
  await tracker.startCountdown(pollInterval);
  
  let channelsData = await tracker.getChannelsWithData();
  let channels = channelsData.map(c => typeof c === 'string' ? c : c.username);
  debugLog('Background poll: checking channels:', channels);
  
  if (settings.autoFollow) {
    try {
      debugLog('Starting auto-follow process...');
      debugLog('Current settings:', settings);
      
      const accessToken = await tracker.getAccessToken();
      if (!accessToken) {
        debugLog('No access token available, skipping auto-follow. User needs to authorize manually.');
      } else {
        debugLog('Access token obtained, fetching followed channels...');
        
        const followedChannels = await tracker.getFollowedChannels(accessToken);
        debugLog('Followed channels:', followedChannels);
        
        const followedUsernames = followedChannels.map(channel => channel.username);
        
        const allChannels = [...new Set([...channels, ...followedUsernames])];
        debugLog(`Auto-follow: Found ${followedChannels.length} followed channels, total: ${allChannels.length}`);
        debugLog('All channels after merge:', allChannels);
        
        const newChannels = followedUsernames.filter(channel => !channels.includes(channel));
        const removedChannels = channels.filter(channel => !followedUsernames.includes(channel));
        debugLog('New channels to add:', newChannels);
        debugLog('Channels to remove (unfollowed):', removedChannels);
        
        if (newChannels.length > 0 || removedChannels.length > 0) {
          const existingChannelsData = await tracker.getChannelsWithData();
          const existingChannels = existingChannelsData.map(c => typeof c === 'string' ? c : c.username);
          
          const notificationData = await tracker.read([STORAGE.notificationSettings]);
          const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
          
          const updatedNotificationSettings = { ...existingNotificationSettings };
          newChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] === undefined) {
              updatedNotificationSettings[channel] = false;
              debugLog(`Setting default notification disabled for new channel: ${channel}`);
            }
          });
          
          removedChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] !== undefined) {
              delete updatedNotificationSettings[channel];
              debugLog(`Removed notification settings for unfollowed channel: ${channel}`);
            }
          });
          
          await tracker.setChannelsWithData(followedChannels);
          
          await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
          
          channelsData = followedChannels;
          channels = followedUsernames;
          debugLog(`Updated channels list: added ${newChannels.length} channels, removed ${removedChannels.length} channels`);
        } else {
          debugLog('No changes in followed channels');
        }
      }
    } catch (error) {
      console.error('Auto-follow error:', error);
      console.error('Error details:', error.message, error.stack);
    }
  } else {
    debugLog('Auto-follow is disabled');
  }
  
  // Kick channels are stored separately from Twitch.
  const kickStored = await chrome.storage.local.get([STORAGE.kickChannels]);
  const kickChannelsAll = Array.isArray(kickStored[STORAGE.kickChannels]) ? kickStored[STORAGE.kickChannels] : [];

  // 兼容舊版 Kick 設定：若 notificationSettings 中缺少 kick:${slug}，預設補上 true
  // 以避免升級後 Kick 通知完全失效。
  try {
    const notificationData = await tracker.read([STORAGE.notificationSettings]);
    const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
    let updated = false;
    const nextNotificationSettings = { ...existingNotificationSettings };
    (kickChannelsAll || []).forEach((slug) => {
      const s = String(slug).toLowerCase();
      if (!s) return;
      const key = `kick:${s}`;
      if (nextNotificationSettings[key] === undefined) {
        nextNotificationSettings[key] = true;
        updated = true;
      }
    });
    if (updated) {
      await tracker.write({ [STORAGE.notificationSettings]: nextNotificationSettings });
    }
  } catch (_) {}
  // 實況列表：popup 會依同名（不分大小寫）去重，有 Twitch 只顯示 Twitch。
  // 通知：同名同時開台只走 Twitch，見 notifyNewLivesCombined。
  const kickChannelsForUI = kickChannelsAll;
  const kickChannelsForNotifications = kickChannelsAll;

  const [twitchResult, kickResult] = await Promise.allSettled([
    tracker.fetchStatuses(channels),
    kickChannelsForUI.length > 0 ? fetchKickStatuses(kickChannelsForUI) : Promise.resolve({})
  ]);
  let twitchLiveMap = {};
  if (twitchResult.status === 'fulfilled') {
    twitchLiveMap = twitchResult.value;
  } else {
    console.error('poll_error', twitchResult.reason?.message || twitchResult.reason);
    twitchLiveMap = null;
  }
  let kickLiveMapForUI = {};
  if (kickResult.status === 'fulfilled') {
    kickLiveMapForUI = kickResult.value;
  } else {
    console.error('kick_poll_error', kickResult.reason?.message || kickResult.reason);
  }

  const kickLiveMapForNotifications = kickLiveMapForUI;

  const liveMapCombinedForUI = { ...(twitchLiveMap || {}), ...kickLiveMapForUI };
  const liveMapCombinedForNotifications = { ...(twitchLiveMap || {}), ...kickLiveMapForNotifications };

  const onlineCount = countDedupedLiveOnline(twitchLiveMap || {}, kickLiveMapForUI);
  debugLog('Background poll: combined online count:', onlineCount);
  debugLog('Total channels being checked (twitch + kick(UI)):', (channels || []).length + (kickChannelsForUI || []).length);
  
  await tracker.updateBadge(onlineCount);
  if (twitchLiveMap !== null || channels.length === 0) {
    await tracker.notifyNewLivesCombined(liveMapCombinedForNotifications);
  }

  const lastStreamTimes = await tracker.getLastStreamTimes();
  const twitchPayloadBase = (channelsData.length ? channelsData : channels.map((u) => ({ username: u })));
  const twitchPayload = twitchPayloadBase.map((channelData) => {
    const username = typeof channelData === 'string' ? channelData : channelData.username;
    const liveData = (twitchLiveMap && twitchLiveMap[username]) || { username };
    return {
      ...liveData,
      platform: 'twitch',
      followedAt: typeof channelData === 'object' ? channelData.followedAt : null,
      displayName: typeof channelData === 'object' ? channelData.displayName : username,
      lastStreamTime: lastStreamTimes[username] || null
    };
  });

  const kickPayload = kickChannelsForUI.map((slug) => {
    const key = `kick:${slug}`;
    const liveData = kickLiveMapForUI[key] || { username: slug };
    return {
      ...liveData,
      platform: 'kick',
      followedAt: null,
      displayName: slug,
      lastStreamTime: null
    };
  });

  const payload = [...twitchPayload, ...kickPayload];
  
  await tracker.write({
    [STORAGE.cachedStreams]: payload,
    [STORAGE.cachedAt]: Date.now()
  });

  try {
    chrome.runtime.sendMessage({ type: 'streams:update', payload }).catch((error) => {
      debugLog('No popup open to receive message:', error.message);
    });
  } catch (error) {
    debugLog('Error sending message:', error.message);
  }

  try {
    if (twitchLiveMap) await checkBackgroundAudioOffline(twitchLiveMap);
  } catch (e) {
    console.error('Background audio offline check failed:', e?.message || e);
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'tsn_poll_v1') performPollAndBroadcast();
});

async function refreshLocaleOverride() {
  try {
    const obj = await tracker.read([STORAGE.settings]);
    await tsnLoadLocaleOverride(obj[STORAGE.settings]?.language);
  } catch (_) { /* keep native locale */ }
}
refreshLocaleOverride();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE.settings]) refreshLocaleOverride();
});

chrome.runtime.onInstalled.addListener(async () => {
  debugLog('Extension installed, setting up background polling...');
  const settingsObj = await tracker.read([STORAGE.settings]);
  const settings = settingsObj[STORAGE.settings] || {};
  const period = clampPollMinutes(settings.pollMinutes);
  debugLog('Poll period set to:', period, 'minutes');
  
  await chrome.alarms.clear('tsn_poll_v1');
  chrome.alarms.create('tsn_poll_v1', { periodInMinutes: period });
  debugLog('Created polling alarm with period:', period, 'minutes');
  
  await tracker.startCountdown(period);

  const twitchChannels = await tracker.getChannels();
  const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
  const kickChannels = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];

  if ((twitchChannels && twitchChannels.length > 0) || (kickChannels && kickChannels.length > 0)) {
    debugLog('Performing immediate poll with channels:', { twitch: twitchChannels, kick: kickChannels });
    setTimeout(() => {
      performPollAndBroadcast();
    }, 1000);
  } else {
    debugLog('No channels configured, clearing badge');
    await tracker.updateBadge(0);
  }
});

chrome.runtime.onStartup.addListener(async () => {
  debugLog('Extension startup, setting up background polling...');
  const settingsObj = await tracker.read([STORAGE.settings]);
  const settings = settingsObj[STORAGE.settings] || {};
  const period = clampPollMinutes(settings.pollMinutes);
  debugLog('Startup poll period set to:', period, 'minutes');
  
  await chrome.alarms.clear('tsn_poll_v1');
  chrome.alarms.create('tsn_poll_v1', { periodInMinutes: period });
  debugLog('Created startup polling alarm with period:', period, 'minutes');
  
  await tracker.startCountdown(period);

  const twitchChannels = await tracker.getChannels();
  const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
  const kickChannels = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];
  debugLog('Startup: channels found:', { twitch: twitchChannels, kick: kickChannels });
  
  setTimeout(() => {
    debugLog('Performing immediate startup poll...');
    performPollAndBroadcast();
  }, 1000);
});

chrome.notifications.onClicked.addListener((notificationId) => {
  debugLog('Notification clicked:', notificationId);

  let url = null;

  const stripTs = (v) => v.replace(/_\d+$/, '');
  if (notificationId.startsWith('kick_live_') || notificationId.startsWith('kick_immediate_')) {
    const slug = stripTs(notificationId.replace(/^kick_(live|immediate)_/, ''));
    if (slug) url = `https://kick.com/${encodeURIComponent(slug)}`;
  } else if (notificationId.startsWith('live_') || notificationId.startsWith('immediate_')) {
    const channelName = stripTs(notificationId.replace(/^(live|immediate)_/, ''));
    if (channelName) url = `https://www.twitch.tv/${encodeURIComponent(channelName)}`;
  }

  if (url) {
    debugLog('Opening notification URL:', url);
    chrome.tabs.create({ url });
  }
});

async function applySettingsImport(importData) {
  if (!importData || typeof importData !== 'object') {
    throw new Error(tsnI18n('driveImportInvalidFormat'));
  }
  if (!importData.version) {
    throw new Error(tsnI18n('driveImportMissingVersion'));
  }

  const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const cleanChannels = (v) => Array.isArray(v)
    ? v.map((c) => {
        const username = normalizeChannelName(c);
        if (!username) return null;
        return (c && typeof c === 'object')
          ? { username, followedAt: c.followedAt || null, displayName: String(c.displayName || username).slice(0, 100) }
          : username;
      }).filter(Boolean).slice(0, 5000)
    : null;
  const writes = {};
  if (isPlainObject(importData.settings)) {
    const importedTheme = ['auto', 'light', 'dark'].includes(importData.settings.themeMode) ? importData.settings.themeMode : 'auto';
    const importedLanguage = ['auto', 'zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(importData.settings.language) ? importData.settings.language : 'auto';
    writes[STORAGE.settings] = { ...importData.settings, pollMinutes: clampPollMinutes(importData.settings.pollMinutes), themeMode: importedTheme, language: importedLanguage };
  }
  const cleanTwitch = cleanChannels(importData.channels);
  if (cleanTwitch) writes[STORAGE.channels] = cleanTwitch;
  const cleanKick = cleanChannels(importData.kickChannels);
  if (cleanKick) writes[STORAGE.kickChannels] = cleanKick.map(normalizeChannelName).filter(Boolean);
  if (isPlainObject(importData.notificationSettings)) writes[STORAGE.notificationSettings] = importData.notificationSettings;
  if (isPlainObject(importData.followDates)) writes[STORAGE.followDates] = importData.followDates;
  if (importData.tsn_favorites && typeof importData.tsn_favorites === 'object') writes.tsn_favorites = normalizeFavorites(importData.tsn_favorites);
  if (isPlainObject(importData.chatTranslationSettings)) writes.chatTranslationSettings = importData.chatTranslationSettings;
  if (Object.keys(writes).length === 0) throw new Error(tsnI18n('driveImportInvalidFormat'));
  await tracker.write(writes);

  const settings = importData.settings || {};
  const period = clampPollMinutes(settings.pollMinutes);
  await chrome.alarms.clear('tsn_poll_v1');
  chrome.alarms.create('tsn_poll_v1', { periodInMinutes: period });
  await tracker.startCountdown(period);

  setTimeout(() => {
    try {
      performPollAndBroadcast();
    } catch (e) {
      console.error('Error performing poll after import:', e);
    }
  }, 0);
}

async function fetchChannelChattersCount(channel) {
  const login = String(channel || '').trim().toLowerCase();
  if (!login) {
    throw new Error('Invalid channel');
  }

  const query =
    'query GetChannelChattersCount($name: String!) {\n' +
    '  channel(name: $name) {\n' +
    '    chatters {\n' +
    '      count\n' +
    '    }\n' +
    '  }\n' +
    '}';

  const headers = {
    'Client-ID': TWITCH_GQL_CLIENT_ID,
    'Content-Type': 'application/json'
  };


  const response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      operationName: 'GetChannelChattersCount',
      variables: { name: login },
      query
    })
  });

  if (!response.ok) {
    throw new Error(`GQL HTTP ${response.status}`);
  }

  const json = await response.json();
  if (Array.isArray(json?.errors) && json.errors.length > 0) {
    throw new Error(json.errors[0]?.message || 'GQL error');
  }

  const count = json?.data?.channel?.chatters?.count;
  if (count == null || Number.isNaN(Number(count))) {
    return null;
  }

  return Number(count);
}

async function buildSettingsExportPayload() {
  const allData = await tracker.read([
    STORAGE.settings,
    STORAGE.channels,
    STORAGE.kickChannels,
    STORAGE.notificationSettings,
    STORAGE.followDates
  ]);

  const localData = await chrome.storage.local.get([
    'tsn_favorites',
    'chatTranslationSettings'
  ]);

  const localTimestamp = (() => {
    try {
      const lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : undefined;
      return new Date().toLocaleString(lang);
    } catch (_) {
      return new Date().toLocaleString();
    }
  })();

  return {
    version: '1.1',
    format: 'twitch-live-notifier-backup',
    timestamp: localTimestamp,
    exportedAt: new Date().toISOString(),
    settings: allData[STORAGE.settings] || {},
    channels: allData[STORAGE.channels] || [],
    kickChannels: allData[STORAGE.kickChannels] || [],
    notificationSettings: allData[STORAGE.notificationSettings] || {},
    followDates: allData[STORAGE.followDates] || {},
    tsn_favorites: normalizeFavorites(localData.tsn_favorites),
    chatTranslationSettings: localData.chatTranslationSettings || {}
  };
}

const OFFSCREEN_AUDIO_PATH = 'offscreen.html';
const OFFSCREEN_TARGET = 'offscreen-audio';
const STREAM_PLAYBACK_PQ_HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
const STREAM_PLAYBACK_PQ_HASH_LEGACY = '0828119ded1c13477966434e15800ff57ddacf13ba1911c129dc2200705b0712';
const STREAM_PLAYBACK_QUERY =
  'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) {\n' +
  '  streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) {\n' +
  '    value\n' +
  '    signature\n' +
  '    __typename\n' +
  '  }\n' +
  '  videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) {\n' +
  '    value\n' +
  '    signature\n' +
  '    __typename\n' +
  '  }\n' +
  '}';

async function ensureOffscreenAudioDocument() {
  if (!chrome.offscreen) {
    throw new Error('offscreen_not_supported');
  }
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_AUDIO_PATH);
  try {
    if (chrome.runtime.getContexts) {
      const existingContexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl]
      });
      if (existingContexts.length > 0) return;
    }
  } catch (_) {}
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_AUDIO_PATH,
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Play Twitch live stream audio in the background using the logged-in account'
    });
  } catch (err) {
    if (!String(err?.message || err).includes('already exists')) {
      throw err;
    }
  }
}

async function closeOffscreenAudioDocument() {
  if (!chrome.offscreen) return;
  try {
    const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_AUDIO_PATH);
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl]
    });
    if (existingContexts.length > 0) {
      await chrome.offscreen.closeDocument();
    }
  } catch (_) {}
}

async function sendToOffscreenAudio(message, attempt = 0) {
  await ensureOffscreenAudioDocument();
  await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 250 : 500));
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ ...message, target: OFFSCREEN_TARGET }, (response) => {
      if (chrome.runtime.lastError) {
        const errMsg = chrome.runtime.lastError.message || 'offscreen_message_failed';
        if (attempt < 2 && /channel closed|response.*received/i.test(errMsg)) {
          sendToOffscreenAudio(message, attempt + 1).then(resolve).catch(reject);
          return;
        }
        reject(new Error(errMsg));
        return;
      }
      resolve(response);
    });
  });
}

async function getAudioPlaybackState() {
  const data = await tracker.read([STORAGE.audioPlayback]);
  return data[STORAGE.audioPlayback] || null;
}

async function setAudioPlaybackState(state) {
  if (!state) {
    await tracker.write({ [STORAGE.audioPlayback]: null });
  } else {
    await tracker.write({ [STORAGE.audioPlayback]: state });
  }
  broadcastAudioStatus(state);
}

function broadcastAudioStatus(state) {
  try {
    chrome.runtime.sendMessage({
      type: 'audio:status',
      state: state || null
    }).catch(() => {});
  } catch (_) {}
}

function broadcastAudioFailed(error) {
  try {
    chrome.runtime.sendMessage({
      type: 'audio:failed',
      error: String(error || '')
    }).catch(() => {});
  } catch (_) {}
}

function broadcastAudioLoading(loading) {
  try {
    chrome.runtime.sendMessage({
      type: 'audio:loading',
      loading: loading || null
    }).catch(() => {});
  } catch (_) {}
}

async function getSavedAudioVolume() {
  const data = await tracker.read([STORAGE.audioVolume]);
  const vol = Number(data[STORAGE.audioVolume]);
  if (Number.isFinite(vol) && vol >= 0 && vol <= 1) return vol;
  return 1;
}

async function saveAudioVolume(volume) {
  const vol = Math.max(0, Math.min(1, Number(volume) || 0));
  await tracker.write({ [STORAGE.audioVolume]: vol });
  return vol;
}

async function getStreamPlaybackAccessToken(login, accessToken) {
  const channel = String(login || '').toLowerCase();
  if (!channel) throw new Error('invalid_channel');

  const headers = {
    'Client-ID': TWITCH_GQL_CLIENT_ID,
    'Content-Type': 'application/json',
    'Referer': 'https://www.twitch.tv/',
    'Origin': 'https://www.twitch.tv'
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const variables = {
    isLive: true,
    login: channel,
    isVod: false,
    vodID: '',
    playerType: 'embed',
    platform: 'site'
  };

  const persistedBody = {
    operationName: 'PlaybackAccessToken',
    variables,
    extensions: {
      persistedQuery: { version: 1, sha256Hash: STREAM_PLAYBACK_PQ_HASH }
    }
  };

  let response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
    method: 'POST',
    headers,
    body: JSON.stringify(persistedBody)
  });

  if (!response.ok) {
    throw new Error(`playback_token_http_${response.status}`);
  }

  let json = await response.json();
  let needsFallback = Array.isArray(json?.errors) &&
    json.errors.some((e) => String(e?.message || '').includes('PersistedQueryNotFound'));

  if (needsFallback) {
    response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        operationName: 'PlaybackAccessToken',
        variables,
        extensions: {
          persistedQuery: { version: 1, sha256Hash: STREAM_PLAYBACK_PQ_HASH_LEGACY }
        }
      })
    });
    if (!response.ok) {
      throw new Error(`playback_token_http_${response.status}`);
    }
    json = await response.json();
    needsFallback = Array.isArray(json?.errors) &&
      json.errors.some((e) => String(e?.message || '').includes('PersistedQueryNotFound'));
  }

  if (needsFallback) {
    response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        operationName: 'PlaybackAccessToken_Template',
        variables,
        query: STREAM_PLAYBACK_QUERY
      })
    });
    if (!response.ok) {
      throw new Error(`playback_token_http_${response.status}`);
    }
    json = await response.json();
  }

  if (Array.isArray(json?.errors) && json.errors.length > 0) {
    throw new Error(json.errors[0]?.message || 'playback_token_gql_error');
  }

  const tokenData = json?.data?.streamPlaybackAccessToken;
  if (!tokenData?.value || !tokenData?.signature) {
    throw new Error('playback_token_missing');
  }

  return {
    value: tokenData.value,
    signature: tokenData.signature
  };
}

function buildStreamHlsUrl(login, tokenValue, signature, useLegacy = false) {
  const channel = String(login || '').toLowerCase();
  const params = new URLSearchParams({
    platform: 'web',
    p: String(Math.floor(Math.random() * 999999)),
    allow_source: 'true',
    allow_audio_only: 'true',
    playlist_include_framerate: 'true',
    supported_codecs: 'h264',
    sig: signature,
    token: tokenValue,
    fast_bread: 'true'
  });
  if (useLegacy) {
    params.set('client_id', TWITCH_GQL_CLIENT_ID);
    return `https://usher.ttvnw.net/api/channel/hls/${channel}.m3u8?${params.toString()}`;
  }
  return `https://usher.ttvnw.net/api/v2/channel/hls/${channel}.m3u8?${params.toString()}`;
}

function parseAudioOnlyUrlFromMaster(masterText, masterUrl) {
  const lines = masterText.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    const info = lines[i] || '';
    const next = (lines[i + 1] || '').trim();
    if (!info.includes('#EXT-X-STREAM-INF') || !next || next.startsWith('#')) continue;
    if (info.includes('VIDEO="none"') || next.includes('audio_only')) {
      return new URL(next, masterUrl).href;
    }
  }
  return null;
}

async function resolveAudioOnlyPlaylistUrl(masterUrl, login, tokenValue, signature) {
  const fetchMaster = async (url) => {
    const response = await fetchWithTimeout(url, {
      headers: {
        'Referer': 'https://player.twitch.tv/',
        'Origin': 'https://player.twitch.tv'
      }
    });
    if (!response.ok) {
      throw new Error(`m3u8_fetch_${response.status}`);
    }
    return response.text();
  };

  try {
    const text = await fetchMaster(masterUrl);
    return parseAudioOnlyUrlFromMaster(text, masterUrl) || masterUrl;
  } catch (primaryErr) {
    const legacyMaster = buildStreamHlsUrl(login, tokenValue, signature, true);
    if (legacyMaster === masterUrl) throw primaryErr;
    const text = await fetchMaster(legacyMaster);
    return parseAudioOnlyUrlFromMaster(text, legacyMaster) || legacyMaster;
  }
}

async function startBackgroundAudio(username, meta = {}) {
  const login = String(username || '').toLowerCase();
  if (!login) throw new Error('invalid_channel');

  const displayName = meta.displayName || login;
  const streamTitle = meta.streamTitle || '';
  const artwork = meta.artwork || '';

  broadcastAudioLoading({ username: login, displayName });

  try {
    const accessToken = await tracker.ensureAccessToken({ interactive: false });
    if (!accessToken) {
      throw new Error('not_authorized');
    }

    const playbackToken = await getStreamPlaybackAccessToken(login, accessToken);
    const masterUrl = buildStreamHlsUrl(login, playbackToken.value, playbackToken.signature);
    const hlsUrl = await resolveAudioOnlyPlaylistUrl(
      masterUrl,
      login,
      playbackToken.value,
      playbackToken.signature
    );
    const volume = await getSavedAudioVolume();

    const playResult = await sendToOffscreenAudio({
      type: 'offscreen:play',
      url: hlsUrl,
      volume,
      metadata: {
        username: login,
        displayName,
        streamTitle,
        artwork,
        extensionName: tsnI18n('extensionName') || ''
      }
    });
    if (!playResult?.ok) {
      throw new Error(playResult?.error || 'playback_failed');
    }

    const state = {
      username: login,
      displayName,
      streamTitle,
      artwork,
      playing: true,
      volume,
      startedAt: Date.now()
    };
    await setAudioPlaybackState(state);
    broadcastAudioLoading(null);
    return state;
  } catch (err) {
    broadcastAudioLoading(null);
    throw err;
  }
}

async function stopBackgroundAudio() {
  try {
    await sendToOffscreenAudio({ type: 'offscreen:stop' });
  } catch (_) {}
  await setAudioPlaybackState(null);
  await closeOffscreenAudioDocument();
}

async function setBackgroundAudioVolume(volume) {
  const vol = await saveAudioVolume(volume);
  const currentState = await getAudioPlaybackState();
  if (!currentState?.playing) {
    return { volume: vol };
  }
  await sendToOffscreenAudio({ type: 'offscreen:volume', volume: vol });
  const nextState = { ...currentState, volume: vol };
  await tracker.write({ [STORAGE.audioPlayback]: nextState });
  return nextState;
}

async function getBackgroundAudioStatus() {
  const savedVolume = await getSavedAudioVolume();
  const state = await getAudioPlaybackState();
  if (!state?.playing) {
    return { playing: false, state: null, volume: savedVolume };
  }
  try {
    const offscreenStatus = await sendToOffscreenAudio({ type: 'offscreen:status' });
    if (!offscreenStatus?.playing) {
      await setAudioPlaybackState(null);
      return { playing: false, state: null, volume: savedVolume };
    }
  } catch (_) {}
  return { playing: true, state, volume: state.volume ?? savedVolume };
}

async function checkBackgroundAudioOffline(twitchLiveMap) {
  const state = await getAudioPlaybackState();
  if (!state?.playing || !state.username) return;
  const liveData = twitchLiveMap?.[state.username];
  if (!liveData?.channel) {
    await stopBackgroundAudio();
  }
}

const CONTENT_SCRIPT_ALLOWED = new Set(['chatters:count', 'streams:list', 'audio:status']);
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target === OFFSCREEN_TARGET) return;
  const fromExtensionPage = typeof sender?.url === 'string' && sender.url.startsWith(`chrome-extension://${chrome.runtime.id}/`);
  if (!fromExtensionPage && !CONTENT_SCRIPT_ALLOWED.has(msg?.type)) {
    sendResponse({ error: 'Forbidden' });
    return false;
  }

  if (msg?.type === 'audio:start') {
    const login = String(msg.username || '').toLowerCase();
    const meta = {
      displayName: msg.displayName || login,
      streamTitle: msg.streamTitle || '',
      artwork: msg.artwork || ''
    };
    sendResponse({ ok: true, pending: true });
    startBackgroundAudio(login, meta).catch((e) => {
      console.error('audio:start error:', e);
      broadcastAudioFailed(String(e?.message || e));
    });
    return false;
  }

  let responded = false;
  const rawSendResponse = sendResponse;
  sendResponse = (value) => {
    if (!responded) {
      responded = true;
      rawSendResponse(value);
    }
  };

  (async () => {
    if (msg?.type === 'streams:list') {
      try {
        const cached = await tracker.read([STORAGE.cachedStreams, STORAGE.cachedAt, STORAGE.settings, STORAGE.accessToken, STORAGE.tokenExpiry]);
        let payload = cached[STORAGE.cachedStreams] || [];
        const cachedAt = cached[STORAGE.cachedAt] || 0;
        const settings = cached[STORAGE.settings] || {};
        const maxAgeMs = settings.autoFollow ? 20000 : clampPollMinutes(settings.pollMinutes) * 60 * 1000;
        const isStale = Date.now() - cachedAt > maxAgeMs;

        let storedChannels = await tracker.getChannels();
        const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
        const storedKickChannels = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];
        const hasTwitchChannels = Array.isArray(storedChannels) && storedChannels.length > 0;
        const hasKickChannels = Array.isArray(storedKickChannels) && storedKickChannels.length > 0;
        if (!hasTwitchChannels && !hasKickChannels) {
          if (payload.length > 0) {
            payload = [];
            await tracker.write({ [STORAGE.cachedStreams]: [], [STORAGE.cachedAt]: Date.now() });
          }
          sendResponse({ payload, cachedAt: Date.now() });
          return;
        }

        // 僅剩 Kick、無 Twitch 時，舊邏輯需 hasTwitchChannels 才會從 API 補列表，cached 會一直為空。
        if (payload.length === 0 && hasKickChannels && !hasTwitchChannels) {
          payload = storedKickChannels.map((slug) => ({
            username: slug,
            platform: 'kick',
            channel: undefined,
            displayName: slug,
            followedAt: null,
            lastStreamTime: null
          }));
          await tracker.write({ [STORAGE.cachedStreams]: payload, [STORAGE.cachedAt]: Date.now() });
        }

        const token = cached[STORAGE.accessToken];
        const expiry = cached[STORAGE.tokenExpiry];
        const hasValidToken = token && expiry && Date.now() < expiry;
        const isTwitchItem = (item) => !item?.platform || item.platform === 'twitch';
        const needsEnrich = payload.some(item => isTwitchItem(item) && (!item?.displayName || !item?.followedAt));

        if (hasValidToken && hasTwitchChannels && (payload.length === 0 || needsEnrich)) {
          try {
            const followed = await tracker.getFollowedChannels(token);
            const map = new Map(followed.map(c => [String(c.username).toLowerCase(), c]));
            if (payload.length === 0) {
              payload = followed.map(c => ({ username: c.username, channel: undefined, displayName: c.displayName, followedAt: c.followedAt, lastStreamTime: null }));
              if (hasKickChannels) {
                payload = payload.concat(storedKickChannels.map((slug) => ({
                  username: slug,
                  platform: 'kick',
                  channel: undefined,
                  displayName: slug,
                  followedAt: null,
                  lastStreamTime: null
                })));
              }
            } else {
              payload = payload.map(item => {
                if (!isTwitchItem(item)) return item;
                const login = String(item?.username || '').toLowerCase();
                const info = map.get(login);
                if (!info) return item;
                return {
                  ...item,
                  displayName: item.displayName || info.displayName || login,
                  followedAt: item.followedAt || info.followedAt || null
                };
              });
            }
            const missingNameLogins = payload
              .filter(p => isTwitchItem(p) && (!p.displayName || p.displayName.toLowerCase() === String(p.username || '').toLowerCase()))
              .map(p => String(p.username || '').toLowerCase());
            if (missingNameLogins.length > 0) {
              const batchSize = 100;
              for (let i = 0; i < missingNameLogins.length; i += batchSize) {
                const batch = missingNameLogins.slice(i, i + batchSize);
                const url = new URL(`${TWITCH_API_BASE}/users`);
                batch.forEach(login => url.searchParams.append('login', login));
                const resp = await fetchWithTimeout(url.toString(), {
                  headers: { 'Authorization': `Bearer ${token}`, 'Client-Id': TWITCH_CLIENT_ID }
                });
                if (resp.ok) {
                  const data = await resp.json();
                  const users = data?.data || [];
                  const loginToDisplay = new Map(users.map(u => [String(u.login).toLowerCase(), u.display_name]));
                  payload = payload.map(p => {
                    const l = String(p.username || '').toLowerCase();
                    const dn = loginToDisplay.get(l);
                    return dn && (!p.displayName || p.displayName.toLowerCase() === l) ? { ...p, displayName: dn } : p;
                  });
                }
              }
            }
            await tracker.write({ [STORAGE.cachedStreams]: payload, [STORAGE.cachedAt]: Date.now() });
          } catch (e) {
            debugLog('Enrich followed data failed:', e?.message || e);
          }
        }

        sendResponse({ payload, cachedAt });

        if (isStale) {
          setTimeout(() => {
            performPollAndBroadcast();
          }, 0);
        }
      } catch (e) {
        console.error('Error in streams:list:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'test:notification') {
      try {
        chrome.notifications.create('test_notification', {
          type: 'basic',
          iconUrl: 'icons/icon128.png',
              requireInteraction: true,
            title: tsnI18n('testNotificationTitle'),
            message: tsnI18n('testNotificationMessage')
        });
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'auth:start') {
      try {
        await tracker.authorizeUser({ source: 'manual' });
        setTimeout(() => {
          performPollAndBroadcast().catch((e) => {
            console.error('Immediate refresh after auth failed:', e);
          });
        }, 0);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'auth:check') {
      try {
        const data = await tracker.read([
          STORAGE.accessToken,
          STORAGE.tokenExpiry,
          STORAGE.authAutoBlockedUntil,
          STORAGE.authBlockReason
        ]);
        const token = data[STORAGE.accessToken];
        const expiry = data[STORAGE.tokenExpiry];
        let authorized = token && expiry && Date.now() < expiry;
        let blockedUntil = Number(data[STORAGE.authAutoBlockedUntil] || 0);
        let blockReason = data[STORAGE.authBlockReason] || '';

        if (authorized) {
          const validation = await tracker.validateAccessToken(token);
          if (!validation.valid && !validation.retriable) {
            await tracker.handleUnauthorizedToken(validation.reason || 'token_invalid');
            authorized = false;
            blockedUntil = Date.now() + AUTO_AUTH_BLOCK_MS;
            blockReason = validation.reason || 'token_invalid';
          }
        }
        
        if (token && expiry && (expiry - Date.now()) < (7 * 24 * 60 * 60 * 1000)) {
          debugLog('Token will expire soon, but still valid for now');
        }
        
        sendResponse({
          authorized,
          blockedUntil,
          blockReason,
          needsManualLogin: !authorized && blockedUntil > Date.now()
        });
      } catch (e) {
        debugLog('Auth check error:', e);
        sendResponse({ authorized: false });
      }
      return;
    }
    if (msg?.type === 'auth:revoke') {
      try {
        await tracker.write({
          [STORAGE.accessToken]: null,
          [STORAGE.tokenExpiry]: null,
          [STORAGE.authAutoBlockedUntil]: null,
          [STORAGE.authBlockReason]: null
        });
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'notification:get') {
      try {
        debugLog('Getting notification settings...');
        const data = await tracker.read([STORAGE.notificationSettings]);
        const notificationSettings = data[STORAGE.notificationSettings] || {};
        debugLog('Current notification settings:', notificationSettings);
        sendResponse({ settings: notificationSettings });
      } catch (e) {
        console.error('Error getting notification settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'notification:save') {
      try {
        debugLog('Saving notification setting:', msg);
        
        if (msg.settings) {
          debugLog('Saving full notification settings:', msg.settings);
          await tracker.write({ [STORAGE.notificationSettings]: msg.settings });
        } else if (msg.channelId !== undefined) {
          const data = await tracker.read([STORAGE.notificationSettings]);
          const notificationSettings = data[STORAGE.notificationSettings] || {};
          notificationSettings[msg.channelId] = msg.enabled;
          debugLog('Updated notification settings:', notificationSettings);
          await tracker.write({ [STORAGE.notificationSettings]: notificationSettings });
        }
        sendResponse({ ok: true });
      } catch (e) {
        console.error('Error saving notification settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'notification:checkChannel') {
      try {
        debugLog('Checking channel status for immediate notification:', msg.channelId);
        
        const settingsObj = await tracker.read([STORAGE.settings]);
        const settings = settingsObj[STORAGE.settings] || {};
        
        if (settings.muteNotifications) {
          debugLog('Notifications are globally muted, skipping immediate notification');
          sendResponse({ isLive: false, muted: true });
          return;
        }

        const channelId = String(msg.channelId || '');

        // ---- Kick immediate ----
        if (channelId.startsWith('kick:')) {
          const slugLower = channelId.slice('kick:'.length).toLowerCase();
          const kickId = `kick:${slugLower}`;

          const liveKickMap = await fetchKickStatuses([slugLower]);
          const isKickLive = liveKickMap[kickId] && liveKickMap[kickId].channel;

          if (isKickLive) {
            let isTwitchLive = false;
            try {
              const liveTwitchMap = await tracker.fetchStatuses([slugLower]);
              isTwitchLive = !!(liveTwitchMap[slugLower] && liveTwitchMap[slugLower].channel);
            } catch (_) {}

            // 同名 Twitch 也正直播：不發 Kick 立即通知（只走 Twitch 通知）
            if (!isTwitchLive) {
              const kickStream = liveKickMap[kickId];
              const kickGamePart = kickStream?.game ? ` — ${kickStream.game}` : '';
              const kickMessage = `${kickStream.channel.status}${kickGamePart}`;

              chrome.notifications.create(`kick_immediate_${slugLower}_${Date.now()}`, {
                type: 'basic',
                iconUrl: 'icons/icon128.png',
              requireInteraction: true,
                title: tsnI18n('streamLiveNotification', [kickStream.channel.display_name || slugLower]),
                message: kickMessage
              });

              const lastTimes = await tracker.read([STORAGE.lastNotifiedAt]);
              const updatedLastTimes = lastTimes[STORAGE.lastNotifiedAt] || {};
              updatedLastTimes[kickId] = Date.now();
              await tracker.write({ [STORAGE.lastNotifiedAt]: updatedLastTimes });
            }
          }

          sendResponse({ isLive: isKickLive });
          return;
        }

        // ---- Twitch immediate (existing) ----
        const liveMap = await tracker.fetchStatuses([channelId]);
        const isLive = liveMap[channelId] && liveMap[channelId].channel;
        
        if (isLive) {
          const stream = liveMap[channelId];
          debugLog(`Sending immediate notification for ${channelId}: ${stream.channel.display_name}`);
          
          chrome.notifications.create(`immediate_${channelId}_${Date.now()}`, {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
              requireInteraction: true,
            title: tsnI18n('streamLiveNotification', [stream.channel.display_name]),
            message: `${stream.channel.status} — ${stream.game}`
          });
          
          const lastTimes = await tracker.read([STORAGE.lastNotifiedAt]);
          const updatedLastTimes = lastTimes[STORAGE.lastNotifiedAt] || {};
          updatedLastTimes[channelId] = Date.now();
          await tracker.write({ [STORAGE.lastNotifiedAt]: updatedLastTimes });
        }
        
        sendResponse({ isLive });
      } catch (e) {
        console.error('Error checking channel status:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'settings:get') {
      const obj = await tracker.read([STORAGE.settings]);
      const settings = obj[STORAGE.settings] || {};
      if (settings.autoBonusEnabled === undefined) settings.autoBonusEnabled = true;
      if (settings.chattersCountEnabled === undefined) settings.chattersCountEnabled = false;
      if (settings.sharedChatSourceEnabled === undefined) settings.sharedChatSourceEnabled = false;
      sendResponse({ settings });
      return;
    }
    if (msg?.type === 'settings:save') {
      try {
        const existingData = await tracker.read([STORAGE.settings]);
        const existingSettings = existingData[STORAGE.settings] || {};
        
        const next = Object.assign({}, existingSettings, msg.settings || {});
        
        next.pollMinutes = Math.max(1, Number(next.pollMinutes || 1));
        if (!['auto', 'light', 'dark'].includes(next.themeMode)) {
          next.themeMode = 'auto';
        }
        if (!['auto', 'zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(next.language)) {
          next.language = 'auto';
        }
        if (next.autoBonusEnabled === undefined) {
          next.autoBonusEnabled = true;
        }
        if (next.chattersCountEnabled === undefined) {
          next.chattersCountEnabled = false;
        }
        if (next.sharedChatSourceEnabled === undefined) {
          next.sharedChatSourceEnabled = false;
        }
        
        
        if (next.translationEnabled === undefined) {
          next.translationEnabled = false;
        }
        if (!next.translationProvider) {
          next.translationProvider = 'microsoft';
        }
        if (!next.targetLanguage) {
          next.targetLanguage = 'en';
        }
        if (!next.customPrefix) {
          next.customPrefix = '';
        }
        
        await tracker.write({ [STORAGE.settings]: next });
        await chrome.alarms.clear('tsn_poll_v1');
        chrome.alarms.create('tsn_poll_v1', { periodInMinutes: next.pollMinutes });
        
        await tracker.startCountdown(next.pollMinutes);
        
        sendResponse({ ok: true, settings: next });
      } catch (e) {
        console.error('Error saving settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    // ---------------- Kick channel management ----------------
    if (msg?.type === 'kick:channels:list') {
      try {
        const channels = await tracker.getKickChannels();
        sendResponse({ channels });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'kick:channels:add') {
      try {
        const raw = Array.isArray(msg.slugs) ? msg.slugs : [];
        const normalized = Array.from(
          new Set(
            raw
              .map((s) => String(s).toLowerCase().trim())
              .filter(Boolean)
          )
        );
        const current = await tracker.getKickChannels();
        const actuallyNew = normalized.filter((s) => !current.includes(s));
        const next = await tracker.setKickChannels([...current, ...normalized]);

        // 新增 Kick 頻道：若通知設定尚不存在，預設開啟開台通知。
        if (actuallyNew.length > 0) {
          const notificationData = await tracker.read([STORAGE.notificationSettings]);
          const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
          const updatedNotificationSettings = { ...existingNotificationSettings };
          actuallyNew.forEach((slug) => {
            const key = `kick:${slug}`;
            if (updatedNotificationSettings[key] === undefined) {
              updatedNotificationSettings[key] = true;
            }
          });
          await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
        }

        sendResponse({ ok: true, channels: next });
        await tracker.write({ [STORAGE.cachedAt]: 0 });
        setTimeout(() => {
          performPollAndBroadcast();
        }, 500);
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'kick:channels:remove') {
      try {
        const slug = String(msg.slug || '').toLowerCase().trim();
        if (!slug) {
          sendResponse({ error: 'Missing kick channel slug' });
          return;
        }

        const current = await tracker.getKickChannels();
        const next = current.filter((c) => c !== slug);
        await tracker.setKickChannels(next);

        // 移除 Kick 通知設定
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
        const key = `kick:${slug}`;
        if (existingNotificationSettings[key] !== undefined) {
          delete existingNotificationSettings[key];
          await tracker.write({ [STORAGE.notificationSettings]: existingNotificationSettings });
        }

        // Optimistic UI update from cache.
        const cache = await tracker.read([STORAGE.cachedStreams]);
        const cachedPayload = Array.isArray(cache[STORAGE.cachedStreams]) ? cache[STORAGE.cachedStreams] : [];
        const filtered = cachedPayload.filter(
          (item) => !((item?.platform === 'kick') && String(item?.username || '').toLowerCase() === slug)
        );
        await tracker.write({ [STORAGE.cachedStreams]: filtered, [STORAGE.cachedAt]: Date.now() });
        try { chrome.runtime.sendMessage({ type: 'streams:update', payload: filtered }); } catch (_) {}

        sendResponse({ ok: true, channels: next });
        await tracker.write({ [STORAGE.cachedAt]: 0 });
        setTimeout(() => {
          performPollAndBroadcast();
        }, 500);
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'kick:channels:deleteAll') {
      try {
        await tracker.setKickChannels([]);

        // 移除所有 Kick 通知設定
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
        const updatedNotificationSettings = { ...existingNotificationSettings };
        Object.keys(updatedNotificationSettings).forEach((k) => {
          if (String(k).startsWith('kick:')) delete updatedNotificationSettings[k];
        });
        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });

        const cache = await tracker.read([STORAGE.cachedStreams]);
        const cachedPayload = Array.isArray(cache[STORAGE.cachedStreams]) ? cache[STORAGE.cachedStreams] : [];
        const filtered = cachedPayload.filter((item) => item?.platform !== 'kick');
        await tracker.write({ [STORAGE.cachedStreams]: filtered, [STORAGE.cachedAt]: Date.now() });

        try { chrome.runtime.sendMessage({ type: 'streams:update', payload: filtered }); } catch (_) {}

        sendResponse({ ok: true, channels: [] });
        await tracker.write({ [STORAGE.cachedAt]: 0 });
        setTimeout(() => {
          performPollAndBroadcast();
        }, 500);
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'streams:add') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};
      
      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動添加頻道' });
        return;
      }
      
      const currentChannels = await tracker.getChannels();
      const newUsernames = msg.usernames || [];
      
      const actuallyNewChannels = newUsernames.filter(username => !currentChannels.includes(username.toLowerCase()));
      
      const next = await tracker.setChannels([...newUsernames].concat(currentChannels));
      
      if (actuallyNewChannels.length > 0) {
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
        
        const updatedNotificationSettings = { ...existingNotificationSettings };
        actuallyNewChannels.forEach(channel => {
          if (updatedNotificationSettings[channel.toLowerCase()] === undefined) {
            updatedNotificationSettings[channel.toLowerCase()] = true;
            debugLog(`Setting default notification enabled for manually added channel: ${channel}`);
          }
        });
        
        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
      }
      
      sendResponse({ ok: true, channels: next });
      setTimeout(() => {
        performPollAndBroadcast();
      }, 500);
      await tracker.write({ [STORAGE.cachedAt]: 0 });
      return;
    }
    if (msg?.type === 'streams:save') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};
      
      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動管理頻道' });
        return;
      }
      
      const currentChannels = await tracker.getChannels();
      const newUsernames = msg.usernames || [];
      
      const actuallyNewChannels = newUsernames.filter(username => !currentChannels.includes(username.toLowerCase()));
      
      const next = await tracker.setChannels(newUsernames);
      
      if (actuallyNewChannels.length > 0) {
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
        
        const updatedNotificationSettings = { ...existingNotificationSettings };
        actuallyNewChannels.forEach(channel => {
          if (updatedNotificationSettings[channel.toLowerCase()] === undefined) {
            updatedNotificationSettings[channel.toLowerCase()] = true;
            debugLog(`Setting default notification enabled for saved channel: ${channel}`);
          }
        });
        
        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
      }
      
      sendResponse({ ok: true, channels: next });
      setTimeout(() => {
        performPollAndBroadcast();
      }, 500);
      await tracker.write({ [STORAGE.cachedAt]: 0 });
      return;
    }
    if (msg?.type === 'save_channels') {
      const { channels } = msg.payload || {};
      const currentChannels = await tracker.getChannels();
      const newChannels = Array.isArray(channels) ? channels : [];
      
      const actuallyNewChannels = newChannels.filter(channel => !currentChannels.includes(channel.toLowerCase()));
      
      const next = await tracker.setChannels(newChannels);
      
      if (actuallyNewChannels.length > 0) {
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
        
        const updatedNotificationSettings = { ...existingNotificationSettings };
        actuallyNewChannels.forEach(channel => {
          if (updatedNotificationSettings[channel.toLowerCase()] === undefined) {
            updatedNotificationSettings[channel.toLowerCase()] = true;
            debugLog(`Setting default notification enabled for saved channel: ${channel}`);
          }
        });
        
        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
      }
      
      sendResponse({ ok: true, channels: next });
      performPollAndBroadcast();
      return;
    }
    if (msg?.type === 'streams:remove') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};
      
      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動移除頻道' });
        return;
      }
      
      const existing = await tracker.getChannels();
      const next = existing.filter((c) => c !== msg.username?.toLowerCase());
      await tracker.setChannels(next);
      
      const notificationData = await tracker.read([STORAGE.notificationSettings]);
      const notificationSettings = notificationData[STORAGE.notificationSettings] || {};
      if (notificationSettings[msg.username]) {
        delete notificationSettings[msg.username];
        await tracker.write({ [STORAGE.notificationSettings]: notificationSettings });
      }
      
      sendResponse({ ok: true, channels: next });
      setTimeout(() => {
        performPollAndBroadcast();
      }, 500);
      try {
        const cache = await tracker.read([STORAGE.cachedStreams]);
        const cachedPayload = Array.isArray(cache[STORAGE.cachedStreams]) ? cache[STORAGE.cachedStreams] : [];
        const filtered = cachedPayload.filter((item) => (item?.username || '').toLowerCase() !== (msg.username || '').toLowerCase());
        await tracker.write({ [STORAGE.cachedStreams]: filtered, [STORAGE.cachedAt]: Date.now() });
        try { chrome.runtime.sendMessage({ type: 'streams:update', payload: filtered }); } catch (_) {}
      } catch (e) {
        debugLog('Cache update after remove failed:', e?.message || e);
      }
      return;
    }
    if (msg?.type === 'streams:deleteAll') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};
      
      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動刪除頻道' });
        return;
      }
      
      const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
      const kickSlugs = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];
      const prevNotifData = await tracker.read([STORAGE.notificationSettings]);
      const prevNotif = prevNotifData[STORAGE.notificationSettings] || {};
      const kickNotificationSettings = {};
      kickSlugs.forEach((slug) => {
        const s = String(slug).toLowerCase();
        const key = `kick:${s}`;
        kickNotificationSettings[key] = prevNotif[key] !== undefined ? prevNotif[key] : true;
      });

      const kickOnlyPayload =
        kickSlugs.length > 0
          ? kickSlugs.map((slug) => ({
              username: slug,
              platform: 'kick',
              channel: undefined,
              displayName: slug,
              followedAt: null,
              lastStreamTime: null
            }))
          : [];

      await tracker.setChannels([]);
      await tracker.write({
        [STORAGE.notificationSettings]: kickNotificationSettings,
        [STORAGE.followDates]: {},
        [STORAGE.lastStreamTimes]: {},
        [STORAGE.cachedStreams]: kickOnlyPayload,
        [STORAGE.cachedAt]: Date.now()
      });
      try { await chrome.storage.local.set({ tsn_user_desc_cache: {} }); } catch (_) {}
      sendResponse({ ok: true, channels: [] });
      await tracker.updateBadge(0);
      try {
        chrome.runtime.sendMessage({ type: 'streams:update', payload: kickOnlyPayload });
      } catch (_) {}
      if (kickSlugs.length > 0) {
        setTimeout(() => {
          performPollAndBroadcast();
        }, 0);
      }
      return;
    }
    if (msg?.type === 'test:autoFollow') {
      try {
        debugLog('Testing auto-follow functionality...');
        const accessToken = await tracker.ensureAccessToken({ interactive: true, source: 'manual' });
        if (!accessToken) {
          throw new Error('No access token available. Please authorize first.');
        }
        debugLog('Access token obtained for test, fetching followed channels...');
        
        const followedChannels = await tracker.getFollowedChannels(accessToken, { fallbackOnNetworkError: false });
        debugLog('Test - Followed channels:', followedChannels);
        
        const followedUsernames = followedChannels.map(channel => channel.username);
        
        const currentChannels = await tracker.getChannels();
        debugLog('Test - Current channels:', currentChannels);
        
        const newChannels = followedUsernames.filter(channel => !currentChannels.includes(channel));
        const removedChannels = currentChannels.filter(channel => !followedUsernames.includes(channel));
        
        debugLog('Test - Followed channels:', followedChannels);
        debugLog('Test - New channels to add:', newChannels);
        debugLog('Test - Channels to remove (unfollowed):', removedChannels);
        
        if (newChannels.length > 0 || removedChannels.length > 0) {
          const notificationData = await tracker.read([STORAGE.notificationSettings]);
          const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
          
          const updatedNotificationSettings = { ...existingNotificationSettings };
          newChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] === undefined) {
              updatedNotificationSettings[channel] = false;
              debugLog(`Test - Setting default notification disabled for new channel: ${channel}`);
            }
          });
          
          removedChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] !== undefined) {
              delete updatedNotificationSettings[channel];
              debugLog(`Test - Removed notification settings for unfollowed channel: ${channel}`);
            }
          });
          
          await tracker.setChannels(followedUsernames);
          
          await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
          
          setTimeout(() => {
            performPollAndBroadcast();
          }, 500);
        }
        
        sendResponse({ ok: true, count: followedChannels.length, newCount: newChannels.length, removedCount: removedChannels.length });
      } catch (e) {
        console.error('Test auto-follow error:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'auth:getUserInfo') {
      try {
        const accessToken = await tracker.ensureAccessToken({ interactive: false });
        if (!accessToken) {
          throw new Error('Not authorized');
        }
        
        const userResponse = await fetchWithTimeout(`${TWITCH_API_BASE}/users`, {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Client-Id': TWITCH_CLIENT_ID
          }
        });
        
        if (!userResponse.ok) {
          if (userResponse.status === 401) {
            await tracker.handleUnauthorizedToken('token_invalid');
          }
          throw new Error(`Failed to get user info: ${userResponse.status}`);
        }
        
        const userData = await userResponse.json();
        if (!userData.data || userData.data.length === 0) {
          throw new Error('No user data found');
        }
        
        const userInfo = userData.data[0];
        sendResponse({ 
          userInfo: {
            id: userInfo.id,
            login: userInfo.login,
            display_name: userInfo.display_name,
            description: userInfo.description,
            profile_image_url: userInfo.profile_image_url,
            email: userInfo.email,
            created_at: userInfo.created_at
          }
        });
      } catch (e) {
        console.error('Error getting user info:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'users:getInfoBatch') {
      try {
        const logins = Array.isArray(msg.logins) ? msg.logins.filter(Boolean) : [];
        if (logins.length === 0) {
          sendResponse({ ok: true, users: {} });
          return;
        }
        const accessToken = await tracker.ensureAccessToken({ interactive: false });
        if (!accessToken) {
          throw new Error('Not authorized');
        }
        const batchSize = 100;
        const resultMap = {};
        for (let i = 0; i < logins.length; i += batchSize) {
          const batch = logins.slice(i, i + batchSize);
          const url = new URL(`${TWITCH_API_BASE}/users`);
          batch.forEach(login => url.searchParams.append('login', String(login).toLowerCase()));
          const resp = await fetchWithTimeout(url.toString(), {
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Client-Id': TWITCH_CLIENT_ID
            }
          });
          if (!resp.ok) {
            const t = await resp.text();
            if (resp.status === 401) {
              await tracker.handleUnauthorizedToken('token_invalid');
            }
            throw new Error(`users lookup failed: ${resp.status} ${t}`);
          }
          const data = await resp.json();
          const users = data?.data || [];
          users.forEach(u => {
            resultMap[String(u.login).toLowerCase()] = {
              id: u.id,
              login: u.login,
              display_name: u.display_name,
              description: u.description || '',
              profile_image_url: u.profile_image_url || ''
            };
          });
          if (i + batchSize < logins.length) {
            await new Promise(r => setTimeout(r, 60));
          }
        }
        sendResponse({ ok: true, users: resultMap });
      } catch (e) {
        console.error('users:getInfoBatch error:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'settings:export') {
      try {
        const exportData = await buildSettingsExportPayload();
        sendResponse({ ok: true, data: exportData });
      } catch (e) {
        console.error('Error exporting settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'settings:import') {
      try {
        await applySettingsImport(msg.data);
        sendResponse({ ok: true });
      } catch (e) {
        console.error('Error importing settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'countdown:get') {
      try {
        const remaining = await tracker.getCountdownRemaining();
        sendResponse({ ok: true, remaining });
      } catch (e) {
        console.error('Error getting countdown:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'updateTranslationSettings') {
      try {
        await tracker.write({
          chatTranslationSettings: msg.settings
        });
        sendResponse({ ok: true });
      } catch (e) {
        console.error('Error updating translation settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'chatters:count') {
      try {
        const count = await fetchChannelChattersCount(msg.channel);
        sendResponse({ ok: true, count });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:authStatus') {
      try {
        const status = await getCloudDriveAuthStatus();
        const meta = await chrome.storage.local.get(['tsn_drive_last_backup']);
        sendResponse({ ok: true, status, lastBackup: meta.tsn_drive_last_backup || null });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:signIn') {
      try {
        const status = await signInGoogleDrive();
        sendResponse({ ok: true, status });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:revoke') {
      try {
        await revokeGoogleDriveAccess();
        await chrome.storage.local.remove(['tsn_drive_last_backup']);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:list') {
      try {
        const files = await listTsnDriveBackups();
        sendResponse({ ok: true, files });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:upload') {
      try {
        const exportData = await buildSettingsExportPayload();
        const json = JSON.stringify(exportData, null, 2);
        const file = await uploadTsnDriveBackup(json, msg.fileName);
        const lastBackup = {
          time: exportData.exportedAt,
          fileId: file.id,
          name: file.name,
          modifiedTime: file.modifiedTime
        };
        await chrome.storage.local.set({ tsn_drive_last_backup: lastBackup });
        sendResponse({ ok: true, file, lastBackup });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:download') {
      try {
        const text = await downloadTsnDriveBackup(msg.fileId);
        sendResponse({ ok: true, text });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:delete') {
      try {
        await deleteTsnDriveBackup(msg.fileId);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:restore') {
      try {
        const fileId = msg.fileId;
        if (!fileId) throw new Error(tsnI18n('driveMissingBackupId'));
        const text = await downloadTsnDriveBackup(fileId);
        const importData = JSON.parse(text);
        await applySettingsImport(importData);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'vods:get') {
      await handleVodRequest(msg, sendResponse);
      return;
    }
    if (msg?.type === 'audio:stop') {
      try {
        await stopBackgroundAudio();
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'audio:status') {
      try {
        const status = await getBackgroundAudioStatus();
        sendResponse({ ok: true, ...status });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'audio:volume') {
      try {
        const state = await setBackgroundAudioVolume(msg.volume);
        sendResponse({ ok: true, state });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'audio:error') {
      try {
        broadcastAudioLoading(null);
        await stopBackgroundAudio();
        broadcastAudioStatus(null);
      } catch (_) {}
      return;
    }
    if (msg?.action === 'openSettings') {
      try {
        chrome.tabs.create({
          url: chrome.runtime.getURL('popup.html#settings')
        });
        sendResponse({ success: true });
      } catch (e) {
        console.error('Error opening settings:', e);
        sendResponse({ success: false, error: String(e?.message || e) });
      }
      return;
    }
  })().catch(() => {}).finally(() => {
    if (!responded) {
      responded = true;
      rawSendResponse({ ok: true });
    }
  });
  return true;
});


