(() => {
'use strict';

const CONFIG = {
	ANIMATION_DURATION: 2000,
	UPDATE_INTERVAL: 30000,
	PAGE_CHECK_INTERVAL: 3000,
	ROUTE_DEBOUNCE_MS: 400,
	CARD_DELAY: 600,
	CLICK_FEEDBACK_DURATION: 250,
	FAILURE_BACKOFF_BASE_MS: 60000,
	FAILURE_BACKOFF_MAX_MS: 300000,
	WARN_INTERVAL_MS: 300000,
	CARD_CACHE_MS: 120000,
	CARD_FAILURE_CACHE_MS: 120000,
	CARD_CONCURRENCY: 3,
};

const SELECTORS = {
	viewerCount: 'main [data-a-target="animated-channel-viewers-count"]',
	chatHeader: 'h4[data-test-selector="chat-room-header-label"]',
	ffzViewer: 'main .ffz--meta-tray [data-key="viewers"]',
	previewCard: 'a[data-a-target="preview-card-image-link"]',
	cardStats: 'div.tw-media-card-stat',
};

const EXCLUDED_PATHS = ['videos','settings','subscriptions','inventory','wallet','privacy','turbo','downloads','p','annual-recap','directory','following','search','browse','login','signup','activate','jobs','press','partners','legal','security','store','bits','drops','friends','messages','notifications','dashboard','moderator','creator','clip','clips','collections','schedule','about','u','team','event','redeem','prime','gaming','esports','music','watch','live'];

const state = {
	channel: '',
	updateTimer: null,
	isRefreshing: false,
	cachedCount: '⏳',
	hasCount: false,
	failureStreak: 0,
	nextRetryAt: 0,
	lastWarnAt: 0,
	counters: {
		main: null,
		theatre: null,
		chat: null,
		ffz: null,
	},
};

const utils = {
	_formatter: new Intl.NumberFormat('en-US'),
	formatNumber: (num) => utils._formatter.format(num),

	parseFormattedNumber: (str) => parseInt(str.replace(/[^\d]/g, ''), 10),

	extractChannelFromURL: () => {
		const segments = location.pathname.split('/').filter(Boolean);
		if (!segments.length) return null;

		const first = segments[0];
		if (EXCLUDED_PATHS.includes(first)) return null;

		return first === 'popout' ? segments[1] : first;
	},

	isDirectoryPage: () => {
		const path = location.pathname;
		return path === '/' || path.startsWith('/directory');
	},
};

const counterFactory = {
	createBase: (id) => {
		const el = document.createElement('span');

		el.id = id;
		el.className = 'twitch-chatters-counter';
		el.textContent = `(${state.cachedCount})`;
		el.title = 'refresh';

		Object.assign(el.style, {
			color: '#ff8280',
			fontSize: '1.3rem',
			fontWeight: '600',
			marginLeft: '0.5rem',
			cursor: 'pointer',
			transition: 'color 0.2s ease',
		});

		el.addEventListener('click', () => counterActions.handleManualRefresh(el));

		return el;
	},

	attachToViewer: () => {
		if (state.counters.main?.isConnected) return;

		const parent = document.querySelector(SELECTORS.viewerCount)?.parentElement;
		if (!parent) return;

		state.counters.main = counterFactory.createBase('chatters-main');
		parent.appendChild(state.counters.main);
	},

	attachToTheatre: () => {},

	attachToChat: () => {
		if (state.counters.chat?.isConnected) return;

		const header = document.querySelector(SELECTORS.chatHeader);
		if (!header) return;

		state.counters.chat = counterFactory.createBase('chatters-chat');
		state.counters.chat.style.marginLeft = '0.3rem';
		header.parentElement?.appendChild(state.counters.chat);
	},

	attachToFFZ: () => {
		if (state.counters.ffz?.isConnected) return;

		setTimeout(() => {
			const parent = document.querySelector(SELECTORS.ffzViewer);
			if (!parent || state.counters.ffz?.isConnected) return;

			state.counters.ffz = counterFactory.createBase('chatters-ffz');
			state.counters.ffz.style.order = '1';
			parent.appendChild(state.counters.ffz);
		}, CONFIG.CARD_DELAY);
	},
};

const animator = {
	animate: (element, from, to, formattedValue) => {
		const fps = 60;
		const frames = Math.ceil(CONFIG.ANIMATION_DURATION / (1000 / fps));
		const delta = (to - from) / frames;
		let frame = 0;

		const tick = () => {
			if (!element.isConnected) return;
			if (frame >= frames) {
				element.textContent = `(${formattedValue})`;
				return;
			}

			const current = Math.round(from + delta * frame);
			element.textContent = `(${utils.formatNumber(current)})`;
			frame++;
			requestAnimationFrame(tick);
		};

		tick();
	},

	updateCounter: (element, newValue) => {
		if (!element || !element.isConnected) return;
		if (element.textContent === `(${newValue})`) return;

		const currentText = element.textContent.slice(1, -1);
		const oldNum = utils.parseFormattedNumber(currentText);
		const newNum = utils.parseFormattedNumber(newValue);

		if (isNaN(oldNum) || isNaN(newNum)) {
			element.textContent = `(${newValue})`;
		} else {
			animator.animate(element, oldNum, newNum, newValue);
		}
	},
};

const counterActions = {
	refreshAll: async (force = false) => {
		if (state.isRefreshing || !state.channel) return;
		if (!force && Date.now() < state.nextRetryAt) return;
		state.isRefreshing = true;

		try {
			const count = await api.fetchChattersCount(state.channel, { force });
			state.cachedCount = count;
			state.hasCount = true;
			state.failureStreak = 0;
			state.nextRetryAt = 0;

			Object.values(state.counters).forEach(el => {
				if (el) animator.updateCounter(el, count);
			});
		} catch (err) {
			state.failureStreak += 1;
			const delay = Math.min(
				CONFIG.FAILURE_BACKOFF_MAX_MS,
				CONFIG.FAILURE_BACKOFF_BASE_MS * (2 ** (state.failureStreak - 1))
			);
			state.nextRetryAt = Date.now() + delay;
			const now = Date.now();
			if (state.failureStreak === 1 || now - state.lastWarnAt >= CONFIG.WARN_INTERVAL_MS) {
				state.lastWarnAt = now;
				const kept = state.hasCount ? `, keeping last count (${state.cachedCount})` : '';
				console.warn(`[Chatters Counter] Update failed, retry in ${Math.round(delay / 1000)}s${kept}:`, err);
			}
		} finally {
			state.isRefreshing = false;
		}
	},

	handleManualRefresh: async (element) => {
		if (state.isRefreshing) return;

		const original = element.style.color;
		element.style.color = 'rgba(255, 255, 255, 0.7)';

		await counterActions.refreshAll(true);

		setTimeout(() => {
			element.style.color = original;
		}, CONFIG.CLICK_FEEDBACK_DURATION);
	},
};

const cardCache = new Map();
const cardInFlight = new Map();
let cardActive = 0;
const cardQueue = [];
function runCardQueue() {
	while (cardActive < CONFIG.CARD_CONCURRENCY && cardQueue.length) {
		const job = cardQueue.shift();
		cardActive += 1;
		job().finally(() => { cardActive -= 1; runCardQueue(); });
	}
}
const cardHandler = {
	processCards: () => {
		document.querySelectorAll(SELECTORS.previewCard).forEach(card => cardHandler.addCounterToCard(card));
	},
	addCounterToCard: (card) => {
		const statsEl = card.querySelector(SELECTORS.cardStats);
		if (!statsEl || card.dataset.chattersProcessed) return;
		let channel = '';
		try {
			const url = new URL(card.getAttribute('href') || '', location.origin);
			const seg = url.pathname.split('/').filter(Boolean);
			if (seg.length !== 1 || EXCLUDED_PATHS.includes(seg[0])) return;
			channel = seg[0].toLowerCase();
		} catch (_) { return; }
		if (!/^[a-z0-9_]{1,50}$/.test(channel)) return;
		card.dataset.chattersProcessed = 'true';
		const badge = document.createElement('span');
		badge.style.paddingLeft = '0.5rem';
		badge.style.color = '#ff8280';
		badge.textContent = '(⏳)';
		statsEl.appendChild(badge);
		cardQueue.push(async () => {
			const cached = cardCache.get(channel);
			if (cached?.count != null && Date.now() - cached.at < CONFIG.CARD_CACHE_MS) {
				badge.textContent = `(${cached.count})`;
				return;
			}
			if (cached?.failedAt && Date.now() - cached.failedAt < CONFIG.CARD_FAILURE_CACHE_MS) {
				badge.textContent = cached.count != null ? `(${cached.count})` : '(N/A)';
				return;
			}
			try {
				let request = cardInFlight.get(channel);
				if (!request) {
					request = api.fetchChattersCount(channel).finally(() => cardInFlight.delete(channel));
					cardInFlight.set(channel, request);
				}
				const count = await request;
				cardCache.set(channel, { count, at: Date.now() });
				if (badge.isConnected) badge.textContent = `(${count})`;
			} catch {
				cardCache.set(channel, { count: cached?.count ?? null, at: cached?.at ?? 0, failedAt: Date.now() });
				if (badge.isConnected) badge.textContent = cached?.count != null ? `(${cached.count})` : '(N/A)';
			}
		});
		runCardQueue();
	},
};

const TWITCH_GQL_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const BRIDGE_REQUEST = 'tsn-chatters-request';
const BRIDGE_RESPONSE = 'tsn-chatters-response';
const BRIDGE_TIMEOUT_MS = 12000;

const apiCooldown = { until: 0, streak: 0 };

const api = {
	fetchChattersCount: async (channel, { force = false } = {}) => {
		if (!force && Date.now() < apiCooldown.until) {
			throw new Error(`Chatters fetch cooling down (${Math.ceil((apiCooldown.until - Date.now()) / 1000)}s)`);
		}
		const errors = [];
		const fetchers = [
			['apollo', api.fetchViaApollo],
			['gql', api.fetchViaGql],
			['extension', api.fetchViaExtension],
		];

		for (const [name, fetcher] of fetchers) {
			try {
				const count = await fetcher(channel);
				if (count != null && !Number.isNaN(Number(count))) {
					apiCooldown.streak = 0;
					apiCooldown.until = 0;
					return utils.formatNumber(count);
				}
				errors.push(`${name}: unavailable`);
			} catch (err) {
				const message = String(err?.message || err);
				errors.push(`${name}: ${message}`);
				if (/integrity/i.test(message)) {
					apiCooldown.streak += 1;
					apiCooldown.until = Date.now() + Math.min(
						CONFIG.FAILURE_BACKOFF_MAX_MS,
						CONFIG.FAILURE_BACKOFF_BASE_MS * (2 ** (apiCooldown.streak - 1))
					);
					break;
				}
			}
		}

		throw new Error(errors.join('; ') || 'Chatters count unavailable');
	},

	fetchViaGql: async (channel) => {
		const login = String(channel || '').trim().toLowerCase();
		if (!login) {
			throw new Error('Invalid channel');
		}

		const response = await fetch('https://gql.twitch.tv/gql', {
			signal: AbortSignal.timeout(8000),
			method: 'POST',
			headers: {
				'Client-ID': TWITCH_GQL_CLIENT_ID,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				operationName: 'GetChannelChattersCount',
				variables: { name: login },
				query:
					'query GetChannelChattersCount($name: String!) {\n' +
					'  channel(name: $name) {\n' +
					'    chatters {\n' +
					'      count\n' +
					'    }\n' +
					'  }\n' +
					'}'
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
			throw new Error('Chatters count unavailable');
		}

		return Number(count);
	},

	fetchViaExtension: (channel) => new Promise((resolve, reject) => {
		const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
		const MSG_SOURCE_PAGE = 'tsn-chatters-page';
		const MSG_SOURCE_CONTENT = 'tsn-chatters-content';
		let settled = false;

		const onResponse = (event) => {
			if (event.source !== window || !event.data) return;
			if (event.data.source !== MSG_SOURCE_CONTENT) return;
			if (event.data.type !== BRIDGE_RESPONSE) return;
			if (event.data.requestId !== requestId) return;

			window.removeEventListener('message', onResponse);
			if (settled) return;
			settled = true;
			clearTimeout(timer);

			if (event.data.error) {
				reject(new Error(event.data.error));
				return;
			}

			const value = event.data.count;
			if (value == null || Number.isNaN(Number(value))) {
				reject(new Error('Chatters count unavailable'));
				return;
			}

			resolve(Number(value));
		};

		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			window.removeEventListener('message', onResponse);
			reject(new Error('Chatters fetch timeout'));
		}, BRIDGE_TIMEOUT_MS);

		window.addEventListener('message', onResponse);
		window.postMessage(
			{
				source: MSG_SOURCE_PAGE,
				type: BRIDGE_REQUEST,
				requestId,
				channel
			},
			window.location.origin
		);
	}),

	fetchViaApollo: async (channel) => {
		const query = api.buildQuery();
		const login = String(channel || '').trim().toLowerCase();
		const response = await api.executeQuery(query, { name: login });
		const count = response?.data?.channel?.chatters?.count;
		if (count == null || Number.isNaN(Number(count))) {
			throw new Error('Chatters count unavailable');
		}
		return Number(count);
	},

	buildQuery: () => ({
		kind: 'Document',
		definitions: [{
			kind: 'OperationDefinition',
			operation: 'query',
			name: { kind: 'Name', value: 'GetChannelChattersCount' },
			variableDefinitions: [{
				kind: 'VariableDefinition',
				variable: { kind: 'Variable', name: { kind: 'Name', value: 'name' } },
				type: {
					kind: 'NonNullType',
					type: { kind: 'NamedType', name: { kind: 'Name', value: 'String' } }
				},
				directives: [],
			}],
			directives: [],
			selectionSet: {
				kind: 'SelectionSet',
				selections: [{
					kind: 'Field',
					name: { kind: 'Name', value: 'channel' },
					arguments: [{
						kind: 'Argument',
						name: { kind: 'Name', value: 'name' },
						value: { kind: 'Variable', name: { kind: 'Name', value: 'name' } }
					}],
					directives: [],
					selectionSet: {
						kind: 'SelectionSet',
						selections: [{
							kind: 'Field',
							name: { kind: 'Name', value: 'chatters' },
							arguments: [],
							directives: [],
							selectionSet: {
								kind: 'SelectionSet',
								selections: [{
									kind: 'Field',
									name: { kind: 'Name', value: 'count' },
									arguments: [],
									directives: [],
								}]
							}
						}]
					}
				}]
			}
		}],
		loc: { start: 0, end: 191 }
	}),

	executeQuery: async (query, variables) => {
		const client = getApolloClient();
		if (!client) throw new Error('Apollo client not found');
		try {
			return await client.query({ query, variables, fetchPolicy: 'network-only' });
		} catch (err) {
			invalidateApolloClient();
			throw err;
		}
	},
};

let cachedApolloClient = null;
let routeDebounceTimer = null;

const router = {
	handlePageChange: () => {
		if (utils.isDirectoryPage()) {
			if (state.updateTimer) { clearInterval(state.updateTimer); state.updateTimer = null; }
			cardHandler.processCards();
			return;
		}
		const channel = utils.extractChannelFromURL();
		if (!channel) {
			if (state.updateTimer) { clearInterval(state.updateTimer); state.updateTimer = null; }
			return;
		}

		if (state.channel !== channel) {
			router.switchChannel(channel);
		}

		router.ensureCountersAttached();
		router.ensureTimerRunning();
	},

	switchChannel: (newChannel) => {
		state.channel = newChannel;
		state.cachedCount = '⏳';
		state.hasCount = false;
		state.failureStreak = 0;
		state.nextRetryAt = 0;
		state.lastWarnAt = 0;
		invalidateApolloClient();

		if (state.updateTimer) {
			clearInterval(state.updateTimer);
			state.updateTimer = null;
		}

		Object.keys(state.counters).forEach(key => {
			state.counters[key]?.remove();
			state.counters[key] = null;
		});
	},

	ensureCountersAttached: () => {
		counterFactory.attachToViewer();
		counterFactory.attachToTheatre();
		counterFactory.attachToChat();
		counterFactory.attachToFFZ();
	},

	ensureTimerRunning: () => {
		if (state.updateTimer) return;
		if (document.hidden) return;

		counterActions.refreshAll();
		state.updateTimer = setInterval(() => {
			if (!document.hidden) {
				counterActions.refreshAll();
			}
		}, CONFIG.UPDATE_INTERVAL);
	},

	schedulePageCheck: () => {
		if (routeDebounceTimer) {
			clearTimeout(routeDebounceTimer);
		}
		routeDebounceTimer = setTimeout(() => {
			routeDebounceTimer = null;
			router.handlePageChange();
		}, CONFIG.ROUTE_DEBOUNCE_MS);
	},
};

let reactSearchVisited = 0;
function searchReactChildren(node, predicate, maxDepth = 30, depth = 0) {
	if (!node || depth > maxDepth) return null;
	reactSearchVisited += 1;
	if (reactSearchVisited > 20000) return null;
	try {
		if (predicate(node)) return node;
	} catch (_) {}

	const {child, sibling} = node;
	if (child || sibling) {
		return (
			searchReactChildren(child, predicate, maxDepth, depth + 1) ||
			searchReactChildren(sibling, predicate, maxDepth, depth + 1)
		);
	}

	return null;
}

function getReactRoot(element) {
	for (const key in element) {
		if (key.startsWith('_reactRootContainer') || key.startsWith('__reactContainer$')) {
			return element[key];
		}
	}
	return null;
}

let apolloSearchFailedAt = 0;
function invalidateApolloClient() {
	cachedApolloClient = null;
	apolloSearchFailedAt = 0;
}

function getApolloClient() {
	if (cachedApolloClient) {
		return cachedApolloClient;
	}
	if (apolloSearchFailedAt && Date.now() - apolloSearchFailedAt < 60000) return null;
	reactSearchVisited = 0;

	try {
		const rootEl = document.getElementById('root');
		const reactRoot = getReactRoot(rootEl);
		const startNode = reactRoot?._internalRoot?.current ?? reactRoot?.current ?? reactRoot;
		const node = searchReactChildren(startNode, (n) => {
			const props = n?.memoizedProps || n?.pendingProps;
			const client = props?.value?.client || props?.client;
			return !!(client?.query);
		});

		if (node) {
			const props = node.memoizedProps || node.pendingProps;
			cachedApolloClient = props?.value?.client || props?.client || null;
		}
	} catch (_) {
		cachedApolloClient = null;
	}
	if (!cachedApolloClient) apolloSearchFailedAt = Date.now();

	return cachedApolloClient;
}

let stopped = false;
window.addEventListener('message', (event) => {
	if (event.source !== window || event.data?.type !== 'tsn-chatters-stop') return;
	stopped = true;
	if (state.updateTimer) { clearInterval(state.updateTimer); state.updateTimer = null; }
	Object.values(state.counters).forEach(el => el?.remove());
});
const pageCheckTimer = setInterval(() => {
	if (stopped) { clearInterval(pageCheckTimer); return; }
	if (!document.hidden) {
		router.schedulePageCheck();
	}
}, CONFIG.PAGE_CHECK_INTERVAL);

document.addEventListener('visibilitychange', () => {
	if (!document.hidden) {
		router.schedulePageCheck();
	}
});

router.handlePageChange();
})();


