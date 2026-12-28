/* SPDX-License-Identifier: MIT */
/* ZWRT Theme Navigation, ⌘K Command Palette 2.0, Pinned Shortcuts, Mobile Dock & Appearance Controller */

'use strict';
'require baseclass';
'require ui';
'require rpc';

const callTelemetry = rpc.declare({
	object: 'luci.zwrt_theme',
	method: 'telemetry',
	expect: {}
});

const callWizardStatus = rpc.declare({
	object: 'luci.zwrt_wizard',
	method: 'status',
	expect: {}
});

const STORAGE_OPEN = 'zw-menu-open';
const STORAGE_MENU = 'zw-menu-tree-v1';
const STORAGE_PINS = 'zw-pins-v1';
const STORAGE_RECENT = 'zw-recent-v1';
const STORAGE_DENSITY = 'zw-density';
const STORAGE_MOTION = 'zw-aurora-motion';
const STORAGE_WIZARD_CHECKED = 'zw-wizard-checked';
const STORAGE_TEL_HIST = 'zw-tel-hist-v1';
const TEL_MAX_SAMPLES = 16;
const TEL_MAX_AGE_MS = 300000;
const MENU_CACHE_TTL_MS = 300000;
const MAX_PINS = 6;
const MAX_RECENT = 5;

const ACCENT_META = [
	{ id: 'blue', label: '钛光蓝', en: 'Titanium Blue', grad: 'linear-gradient(135deg, #2563eb, #06b6d4)', kw: 'blue 蓝 钛光蓝' },
	{ id: 'teal', label: '极光青', en: 'Aurora Teal', grad: 'linear-gradient(135deg, #0d9488, #38bdf8)', kw: 'teal cyan 青 极光青' },
	{ id: 'violet', label: '星云紫', en: 'Nebula Violet', grad: 'linear-gradient(135deg, #7c3aed, #3b82f6)', kw: 'violet purple 紫 星云紫' },
	{ id: 'emerald', label: '翡翠玉', en: 'Jade Emerald', grad: 'linear-gradient(135deg, #059669, #22d3ee)', kw: 'emerald green 绿 翡翠玉' },
	{ id: 'amber', label: '香槟金', en: 'Champagne Gold', grad: 'linear-gradient(135deg, #d97706, #fbbf24)', kw: 'amber gold 金 橙 香槟金' }
];

const ICONS = {
	status: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
	system: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
	network: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14.5 14.5 0 0 0 0 18M12 3a14.5 14.5 0 0 1 0 18"/></svg>',
	services: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
	vpn: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
	nas: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7" cy="7" r="1"/><circle cx="7" cy="17" r="1"/></svg>',
	modem: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg>',
	control: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/></svg>',
	statistics: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>',
	docker: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>',
	logout: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
	fallback: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>'
};

const CARET_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

const PIN_OUTLINE_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const PIN_FILLED_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const UNPIN_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

const THEME_ICONS = {
	system: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
	light: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>',
	dark: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
	amoled: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/></svg>'
};

const THEME_LABELS = {
	system: '外观：跟随系统（点击切换为浅色）',
	light: '外观：浅色瓷光（点击切换为深色）',
	dark: '外观：深色钛夜（点击切换为纯黑 AMOLED）',
	amoled: '外观：纯黑 AMOLED（点击切换为跟随系统）'
};

const THEME_TOASTS = {
	system: '外观已切换：跟随系统',
	light: '外观已切换：浅色瓷光',
	dark: '外观已切换：深色钛夜',
	amoled: '外观已切换：纯黑 AMOLED'
};

const DENSITY_ICONS = {
	comfortable: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
	compact: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 5h16M4 9.5h16M4 14.5h16M4 19h16"/></svg>'
};

const DOCK_ICONS = {
	dash: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
	modem: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg>',
	firewall: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
	network: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14.5 14.5 0 0 0 0 18M12 3a14.5 14.5 0 0 1 0 18"/></svg>',
	menu: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'
};

function notifyToast(msg, kind) {
	if (typeof window !== 'undefined' && typeof window.zwToast === 'function' && msg)
		window.zwToast(msg, kind);
}

function iconFor(name) {
	return ICONS[name] || ICONS.fallback;
}

function safeSessionStorage() {
	try {
		return (typeof sessionStorage !== 'undefined') ? sessionStorage : null;
	} catch (e) {
		return null;
	}
}

function loadOpenSet() {
	const s = safeSessionStorage();
	if (!s) return {};
	try {
		const raw = s.getItem(STORAGE_OPEN);
		if (raw) return JSON.parse(raw);
	} catch (e) {}
	return {};
}

function saveOpenSet(map) {
	const s = safeSessionStorage();
	if (!s) return;
	try {
		s.setItem(STORAGE_OPEN, JSON.stringify(map));
	} catch (e) {}
}

function loadPins() {
	try {
		const raw = localStorage.getItem(STORAGE_PINS);
		const arr = raw ? JSON.parse(raw) : [];
		if (Array.isArray(arr))
			return arr.filter(function (s) { return typeof s === 'string' && s.length > 0; }).slice(0, MAX_PINS);
	} catch (e) {}
	return [];
}

function savePins(list) {
	try {
		localStorage.setItem(STORAGE_PINS, JSON.stringify(list.slice(0, MAX_PINS)));
	} catch (e) {}
}

function loadRecent() {
	try {
		const raw = localStorage.getItem(STORAGE_RECENT);
		const arr = raw ? JSON.parse(raw) : [];
		if (Array.isArray(arr))
			return arr.filter(function (x) { return x && typeof x.path === 'string' && typeof x.url === 'string'; }).slice(0, MAX_RECENT);
	} catch (e) {}
	return [];
}

function saveRecent(list) {
	try {
		localStorage.setItem(STORAGE_RECENT, JSON.stringify(list.slice(0, MAX_RECENT)));
	} catch (e) {}
}

function menuCacheScope() {
	const sid = (typeof L !== 'undefined' && L.env && L.env.sessionid) ? String(L.env.sessionid) : 'anon';
	const lang = (typeof L !== 'undefined' && L.env && L.env.lang) ? String(L.env.lang) : '';
	return sid + '|' + lang;
}

function loadCachedMenu() {
	const s = safeSessionStorage();
	if (!s)
		return null;
	try {
		const raw = s.getItem(STORAGE_MENU);
		if (!raw) return null;
		const obj = JSON.parse(raw);
		if (!obj || obj.scope !== menuCacheScope() || !obj.ts || (Date.now() - obj.ts) > MENU_CACHE_TTL_MS || !obj.tree)
			return null;
		return obj;
	} catch (e) {
		return null;
	}
}

function saveCachedMenu(tree, serialized) {
	const s = safeSessionStorage();
	if (!s || !tree)
		return;
	try {
		s.setItem(STORAGE_MENU, JSON.stringify({
			scope: menuCacheScope(),
			ts: Date.now(),
			sig: serialized,
			tree: tree
		}));
	} catch (e) {}
}

function getCurrentPref() {
	let saved = null;
	try { saved = localStorage.getItem('zw-theme'); } catch (e) {}
	if (saved === 'light' || saved === 'dark' || saved === 'amoled' || saved === 'system')
		return saved;
	const server = (window.zwrtConfig && window.zwrtConfig.mode) || 'system';
	return (server === 'light' || server === 'dark' || server === 'amoled' || server === 'system') ? server : 'system';
}

function getCurrentDensity() {
	let saved = null;
	try { saved = localStorage.getItem(STORAGE_DENSITY); } catch (e) {}
	if (saved === 'compact' || saved === 'comfortable')
		return saved;
	return (window.zwrtConfig && window.zwrtConfig.density === 'compact') ? 'compact' : 'comfortable';
}

function getCurrentAccent() {
	const cur = document.documentElement.getAttribute('data-accent');
	for (let i = 0; i < ACCENT_META.length; i++) {
		if (ACCENT_META[i].id === cur) return cur;
	}
	return (window.zwrtConfig && window.zwrtConfig.accent) || 'blue';
}

function getCurrentMotion() {
	let saved = null;
	try { saved = localStorage.getItem(STORAGE_MOTION); } catch (e) {}
	if (saved === 'on' || saved === 'off')
		return saved === 'on';
	return !(window.zwrtConfig && window.zwrtConfig.aurora_motion === false);
}

function applyAccent(accent, announce) {
	let meta = null;
	for (let i = 0; i < ACCENT_META.length; i++) {
		if (ACCENT_META[i].id === accent) { meta = ACCENT_META[i]; break; }
	}
	if (!meta) meta = ACCENT_META[0];
	document.documentElement.setAttribute('data-accent', meta.id);
	try { localStorage.setItem('zw-accent', meta.id); } catch (e) {}
	document.querySelectorAll('.zw-cmd-dot[data-cmd-accent]').forEach(function (dot) {
		const active = dot.getAttribute('data-cmd-accent') === meta.id;
		dot.classList.toggle('is-active', active);
		dot.setAttribute('aria-pressed', active ? 'true' : 'false');
	});
	if (announce)
		notifyToast('强调色已切换：' + meta.label, 'ok');
}

function applyAuroraMotion(enabled, announce) {
	const on = !!enabled;
	if (on)
		document.documentElement.removeAttribute('data-aurora-motion');
	else
		document.documentElement.setAttribute('data-aurora-motion', 'off');
	try { localStorage.setItem(STORAGE_MOTION, on ? 'on' : 'off'); } catch (e) {}
	if (announce)
		notifyToast(on ? '极光背景微呼吸已开启' : '极光背景微呼吸已关闭', 'ok');
}

function applyThemePref(pref, announce) {
	const root = document.documentElement;
	const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
	const isAmoled = (pref === 'amoled');
	let resolved = isAmoled ? 'dark' : pref;
	if (resolved !== 'light' && resolved !== 'dark')
		resolved = (mq && mq.matches) ? 'dark' : 'light';

	const isDark = (resolved === 'dark');
	root.setAttribute('data-theme', resolved);
	root.setAttribute('data-darkmode', isDark ? 'true' : 'false');
	if (isAmoled) root.setAttribute('data-amoled', 'true');
	else root.removeAttribute('data-amoled');
	root.classList.toggle('dark', isDark);

	const meta = document.getElementById('zw-meta-theme-color');
	if (meta)
		meta.setAttribute('content', isAmoled ? '#000000' : (isDark ? '#090e1a' : '#eef2f8'));

	const html = THEME_ICONS[pref] || THEME_ICONS.system;
	const label = THEME_LABELS[pref] || THEME_LABELS.system;
	['zw-theme-toggle', 'zw-mobile-theme'].forEach(function (id) {
		const btn = document.getElementById(id);
		if (btn) {
			btn.innerHTML = html;
			btn.title = label;
			btn.setAttribute('aria-label', label);
		}
	});

	if (announce)
		notifyToast(THEME_TOASTS[pref] || THEME_TOASTS.system, 'ok');
}

function applyDensity(density, announce) {
	const mode = density === 'compact' ? 'compact' : 'comfortable';
	const root = document.documentElement;
	if (mode === 'compact')
		root.setAttribute('data-density', 'compact');
	else
		root.removeAttribute('data-density');

	try { localStorage.setItem(STORAGE_DENSITY, mode); } catch (e) {}

	const btn = document.getElementById('zw-density-toggle');
	if (btn) {
		const isCompact = mode === 'compact';
		btn.innerHTML = isCompact ? DENSITY_ICONS.compact : DENSITY_ICONS.comfortable;
		const label = isCompact ? '界面密度：紧凑（点击切换舒适）' : '界面密度：舒适（点击切换紧凑）';
		btn.title = label;
		btn.setAttribute('aria-label', label);
		btn.setAttribute('aria-pressed', isCompact ? 'true' : 'false');
		btn.classList.toggle('is-active', isCompact);
	}

	if (announce)
		notifyToast(mode === 'compact' ? '界面密度已切换：紧凑模式' : '界面密度已切换：舒适模式', 'ok');
}

function scoreEntry(entry, tokens, pinSet, recentSet) {
	const hay = entry.haystack || '';
	for (let i = 0; i < tokens.length; i++) {
		if (hay.indexOf(tokens[i]) < 0)
			return -1;
	}
	const titleLower = (entry.title || '').toLowerCase();
	const q0 = tokens[0] || '';
	let score = 10;
	if (q0 && titleLower.indexOf(q0) === 0) score += 40;
	else if (q0 && titleLower.indexOf(q0) > 0) score += 25;
	if (entry.type === 'action') score += 6;
	if (pinSet && entry.path && pinSet[entry.path]) score += 8;
	if (recentSet && entry.path && recentSet[entry.path]) score += 4;
	return score;
}

return baseclass.extend({
	loadCachedMenu: loadCachedMenu,
	saveCachedMenu: saveCachedMenu,

	__init__: function () {
		this.cmdEntries = [];
		this.cmdByPath = {};
		this.cmdIndex = 0;
		this._cmdInited = false;
		this._cmdOpener = null;
		this._renderedMenuSig = '';
		this._currentRoutePath = '';
		this._wizardChecked = false;

		this.initThemeControls();
		this.initDrawer();
		this.initWallpaper();
		this.initPageEnhancements();

		// Optimistically render cached sidebar menu at 0ms, then reconcile asynchronously
		const cached = loadCachedMenu();
		if (cached && cached.tree) {
			this._renderedMenuSig = cached.sig || '';
			this.render(cached.tree);
		}

		const self = this;
		ui.menu.load().then(function (tree) {
			let sig = '';
			try { sig = JSON.stringify(tree); } catch (e) {}
			if (sig)
				saveCachedMenu(tree, sig);
			if (!cached || !sig || sig !== self._renderedMenuSig) {
				self._renderedMenuSig = sig;
				self.render(tree);
			}
		}).catch(function () {});
	},

	initPageEnhancements: function () {
		const page = document.body && document.body.getAttribute('data-page');
		if (page === 'admin-status-nftables') {
			L.require('zwrt-theme.nft-flow').catch(function () {});
		}
		this.initTabScrollMasks();
		this.initProgressiveDisclosure(page || '');
		this.initTelemetry();
	},

	loadTelemetryStore: function (storage, nowMs) {
		const now = Number(nowMs) || Date.now();
		const empty = { prevCpu: null, samples: [] };
		if (!storage || typeof storage.getItem !== 'function')
			return empty;
		try {
			const raw = storage.getItem(STORAGE_TEL_HIST);
			if (!raw) return empty;
			const parsed = JSON.parse(raw);
			if (!parsed || typeof parsed !== 'object') return empty;
			let prevCpu = null;
			if (parsed.prevCpu && typeof parsed.prevCpu === 'object') {
				const t = Number(parsed.prevCpu.total);
				const id = Number(parsed.prevCpu.idle);
				if (isFinite(t) && isFinite(id) && t > 0 && id >= 0)
					prevCpu = { total: t, idle: id };
			}
			const clean = [];
			if (Array.isArray(parsed.samples)) {
				for (let i = 0; i < parsed.samples.length; i++) {
					const item = parsed.samples[i];
					if (!item || typeof item !== 'object') continue;
					const ts = Number(item.ts);
					const v = Number(item.v);
					if (!isFinite(ts) || !isFinite(v)) continue;
					if (now - ts > TEL_MAX_AGE_MS) continue;
					clean.push({ ts: ts, v: Math.max(0, Math.min(100, v)) });
				}
			}
			return { prevCpu: prevCpu, samples: clean.slice(-TEL_MAX_SAMPLES) };
		} catch (e) {
			return empty;
		}
	},

	saveTelemetryStore: function (storage, store) {
		if (!storage || typeof storage.setItem !== 'function' || !store)
			return;
		try {
			storage.setItem(STORAGE_TEL_HIST, JSON.stringify({
				prevCpu: store.prevCpu || null,
				samples: Array.isArray(store.samples) ? store.samples.slice(-TEL_MAX_SAMPLES) : []
			}));
		} catch (e) {}
	},

	stepTelemetryHistory: function (store, r, nowMs) {
		const now = Number(nowMs) || Date.now();
		if (!store.samples || !Array.isArray(store.samples))
			store.samples = [];
		store.samples = store.samples.filter(function (item) {
			return item && isFinite(Number(item.ts)) && isFinite(Number(item.v)) && (now - Number(item.ts) <= TEL_MAX_AGE_MS);
		});

		let cpuPct = null;
		const cTot = (r && r.cpu_total !== null && r.cpu_total !== undefined) ? Number(r.cpu_total) : NaN;
		const cIdle = (r && r.cpu_idle !== null && r.cpu_idle !== undefined) ? Number(r.cpu_idle) : NaN;
		if (isFinite(cTot) && isFinite(cIdle) && cTot > 0 && cIdle >= 0) {
			if (store.prevCpu && cTot > store.prevCpu.total) {
				const dTot = cTot - store.prevCpu.total;
				const dIdle = Math.max(0, cIdle - store.prevCpu.idle);
				cpuPct = Math.max(0, Math.min(100, Math.round(((dTot - dIdle) / dTot) * 100)));
			}
			store.prevCpu = { total: cTot, idle: cIdle };
		}

		let val = 0;
		if (cpuPct !== null) {
			val = cpuPct;
		} else {
			const ld = (r && r.load1 !== null && r.load1 !== undefined) ? parseFloat(r.load1) : NaN;
			if (isFinite(ld) && ld >= 0) {
				val = Math.max(0, Math.min(100, Math.round(ld * 50)));
			} else if (r && r.mem_pct !== null && r.mem_pct !== undefined && isFinite(Number(r.mem_pct))) {
				val = Math.max(0, Math.min(100, Math.round(Number(r.mem_pct))));
			}
		}

		store.samples.push({ ts: now, v: val });
		if (store.samples.length > TEL_MAX_SAMPLES)
			store.samples = store.samples.slice(-TEL_MAX_SAMPLES);

		return { cpuPct: cpuPct, value: val, samples: store.samples };
	},

	buildTelemetrySpark: function (samples, width, height) {
		const w = Number(width) || 180;
		const h = Number(height) || 20;
		const pad = 2.5;
		const usableH = Math.max(2, h - pad * 2);
		const pts = [];
		if (Array.isArray(samples)) {
			for (let i = 0; i < samples.length; i++) {
				const v = Number(samples[i] && samples[i].v);
				if (isFinite(v))
					pts.push(Math.max(0, Math.min(100, v)));
			}
		}
		if (!pts.length)
			return { hasPoint: false, lineD: '', areaD: '', lastX: 0, lastY: 0 };

		const toY = function (v) {
			return Math.round((pad + ((100 - v) / 100) * usableH) * 10) / 10;
		};

		if (pts.length === 1) {
			const y = toY(pts[0]);
			const lineD = 'M0,' + y + ' L' + w + ',' + y;
			const areaD = lineD + ' L' + w + ',' + h + ' L0,' + h + ' Z';
			return { hasPoint: true, lineD: lineD, areaD: areaD, lastX: w, lastY: y };
		}

		const segs = [];
		let lastX = w;
		let lastY = toY(pts[pts.length - 1]);
		for (let j = 0; j < pts.length; j++) {
			const x = Math.round(((j / (pts.length - 1)) * w) * 10) / 10;
			const y = toY(pts[j]);
			segs.push((j === 0 ? 'M' : 'L') + x + ',' + y);
			lastX = x;
			lastY = y;
		}
		const lineD = segs.join(' ');
		const areaD = lineD + ' L' + lastX + ',' + h + ' L0,' + h + ' Z';
		return { hasPoint: true, lineD: lineD, areaD: areaD, lastX: lastX, lastY: lastY };
	},

	initTelemetry: function () {
		const self = this;
		const box = document.getElementById('zw-telemetry');
		const txt = document.getElementById('zw-tel-text');
		const fill = document.getElementById('zw-tel-fill');
		const sparkLine = document.getElementById('zw-tel-spark-line');
		const sparkArea = document.getElementById('zw-tel-spark-area');
		const sparkDot = document.getElementById('zw-tel-spark-dot');
		if (!box || !txt) return;

		const storage = safeSessionStorage();
		const telStore = self.loadTelemetryStore(storage, Date.now());

		const renderSpark = function (samples) {
			if (!sparkLine || !sparkArea) return;
			const sp = self.buildTelemetrySpark(samples, 180, 20);
			sparkLine.setAttribute('d', sp.lineD);
			sparkArea.setAttribute('d', sp.areaD);
			if (sparkDot) {
				if (sp.hasPoint) {
					sparkDot.setAttribute('cx', String(sp.lastX));
					sparkDot.setAttribute('cy', String(sp.lastY));
					sparkDot.style.display = '';
				} else {
					sparkDot.style.display = 'none';
				}
			}
		};

		if (telStore.samples.length > 0) {
			const last = telStore.samples[telStore.samples.length - 1];
			txt.textContent = 'CPU ~' + Math.round(last.v) + '%';
			renderSpark(telStore.samples);
			box.hidden = false;
		}

		let inflight = false;
		let consecutiveErrs = 0;
		let intervalId = null;
		const stopPolling = function () {
			if (intervalId != null && typeof window.clearInterval === 'function') {
				window.clearInterval(intervalId);
				intervalId = null;
			}
		};
		const tick = function () {
			if (inflight || document.hidden) return;
			inflight = true;
			callTelemetry().then(function (r) {
				inflight = false;
				if (!r || !r.ok) {
					consecutiveErrs++;
					if (consecutiveErrs >= 3) stopPolling();
					return;
				}
				consecutiveErrs = 0;
				const parts = [];
				if (r.load1 !== null && r.load1 !== undefined) parts.push('LD ' + r.load1);
				if (r.mem_pct !== null && r.mem_pct !== undefined) parts.push('MEM ' + r.mem_pct + '%');
				if (r.temp_c !== null && r.temp_c !== undefined) parts.push(r.temp_c + '°C');
				if (!parts.length) return;
				txt.textContent = parts.join(' · ');

				const step = self.stepTelemetryHistory(telStore, r, Date.now());
				self.saveTelemetryStore(storage, telStore);
				renderSpark(step.samples);

				const tipParts = [];
				if (step.cpuPct !== null) tipParts.push('CPU ' + step.cpuPct + '%');
				if (r.load1 !== null && r.load1 !== undefined) tipParts.push('负载 ' + r.load1);
				if (r.mem_pct !== null && r.mem_pct !== undefined) tipParts.push('内存 ' + r.mem_pct + '%');
				if (r.temp_c !== null && r.temp_c !== undefined) tipParts.push(r.temp_c + '°C');
				const tipStr = '点击打开实时仪表盘 · ' + tipParts.join(' · ');
				box.title = tipStr;
				box.setAttribute('aria-label', tipStr);

				const warn = (r.mem_pct >= 85) || (r.temp_c !== null && r.temp_c >= 72) || (step.cpuPct !== null && step.cpuPct >= 88);
				box.classList.toggle('is-warn', !!warn);
				if (fill) {
					const pct = (r.mem_pct !== null && r.mem_pct !== undefined)
						? Math.min(100, Math.max(4, Number(r.mem_pct) || 0))
						: (r.temp_c !== null && r.temp_c !== undefined ? Math.min(100, Math.max(8, Number(r.temp_c) || 0)) : 0);
					fill.style.width = pct + '%';
				}
				box.hidden = false;
			}).catch(function () {
				inflight = false;
				consecutiveErrs++;
				if (consecutiveErrs >= 3) stopPolling();
			});
		};

		window.setTimeout(tick, 900);
		intervalId = window.setInterval(tick, 8000);
		document.addEventListener('visibilitychange', function () {
			if (!document.hidden && consecutiveErrs < 3) tick();
		});
	},

	initTabScrollMasks: function () {
		const bindBar = function (bar) {
			if (!bar || bar.dataset.zwScrollBound === '1') return;
			bar.dataset.zwScrollBound = '1';
			const sync = function () {
				const scrolls = bar.scrollWidth > bar.clientWidth + 4;
				bar.classList.toggle('zw-tab-scrolls', scrolls);
				bar.classList.toggle('is-scroll-end', !scrolls || (bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 4));
			};
			bar.addEventListener('scroll', sync, { passive: true });
			bar._zwSyncScroll = sync;
			sync();
		};
		const scanBars = function () {
			document.querySelectorAll('#tabmenu > ul.tabs, ul.cbi-tabmenu').forEach(function (bar) {
				bindBar(bar);
				if (bar._zwSyncScroll) bar._zwSyncScroll();
			});
		};
		scanBars();
		window.addEventListener('resize', scanBars, { passive: true });
		const stage = document.getElementById('maincontent') || document.body;
		if (stage && typeof MutationObserver === 'function') {
			let queued = false;
			new MutationObserver(function () {
				if (queued) return;
				queued = true;
				requestAnimationFrame(function () {
					queued = false;
					scanBars();
				});
			}).observe(stage, { childList: true, subtree: true });
		}
	},

	initProgressiveDisclosure: function (page) {
		const view = document.getElementById('view');
		if (!view) return;
		if (page === 'admin-zwrt-store' || /^admin-(zwrt-|[a-z]+-zwrt|services-openclash|status-nftables|status-dashboard|modem-fm350)/.test(page)) return;

		const tr = (typeof _ === 'function') ? _ : function (s) { return s; };
		const wordSet = function (arr) {
			const s = {};
			arr.forEach(function (k) { s[k] = true; s[tr(k)] = true; });
			return s;
		};
		const dict = {
			item: wordSet(['MAC', 'MAC address', 'BSSID', 'RX', 'TX', 'Expires', 'Tx-Power', 'Noise', 'Country', 'Prefix Delegated']),
			v6: wordSet(['IPv6', 'IPv6-PD']),
			v4: wordSet(['IPv4', 'Address']),
			row: wordSet(['Architecture', 'Target Platform', 'Kernel Version', 'Load Average', 'Buffered', 'Cached']),
			col: wordSet(['MAC address', 'DUID']),
			host: wordSet(['Host', 'Hostname'])
		};
		const CHEV_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
		const CHEV_RIGHT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';

		const isPluginNode = function (el) {
			return !!(el && el.closest && el.closest('.cbi-tooltip, .modal, .zw-card, [class*="zf-"], [class*="zd-"], [class*="zt-"], [class*="zo-"], [class*="zfc-"], [class*="zfan-"], [class*="zta-"], [class*="zb-"], [class*="zp-"], [class*="zwz-"], [class*="zbh-"], [class*="zfl-"], [class*="zpbr-"], [class*="zai-"], [class*="zst-"], [class*="zfx-"]'));
		};

		const findSectionHead = function (el) {
			let sec = el.closest('.cbi-section');
			if (sec) {
				let h = null;
				for (let i = 0; i < sec.children.length; i++) {
					if (sec.children[i].tagName === 'H3') { h = sec.children[i]; break; }
				}
				return [sec, h || sec.querySelector('h3')];
			}
			sec = el.closest('table');
			const prev = sec && sec.previousElementSibling;
			return [sec, (prev && prev.tagName === 'H3') ? prev : null];
		};

		const armSection = function (el) {
			const pair = findSectionHead(el);
			const sec = pair[0], h = pair[1];
			if (!sec || !h) return;
			sec.classList.add('zw-sec');
			if (h.querySelector('.zw-detail-btn')) return;
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.className = 'zw-detail-btn';
			const paint = function (open) {
				btn.setAttribute('aria-expanded', open ? 'true' : 'false');
				btn.innerHTML = '<span>' + (open ? tr('收起') : tr('详情')) + '</span>' + CHEV_DOWN;
			};
			btn.addEventListener('click', function () {
				const open = !sec.classList.contains('zw-open');
				sec.classList.toggle('zw-open', open);
				paint(open);
			});
			paint(sec.classList.contains('zw-open'));
			h.classList.add('zw-sec-h');
			h.appendChild(btn);
		};

		const scan = function () {
			const marked = [];
			const mark = function (el) {
				if (!el || isPluginNode(el)) return;
				el.classList.add('zw-x');
				marked.push(el);
			};

			/* 1. L.itemlist() verbose engineering items inside interfaces / Wi-Fi / status */
			const parents = [];
			view.querySelectorAll('span.nowrap').forEach(function (sp) {
				if (!sp.parentNode || isPluginNode(sp)) return;
				if (parents.indexOf(sp.parentNode) < 0) parents.push(sp.parentNode);
			});
			parents.forEach(function (box) {
				const nodes = Array.prototype.slice.call(box.childNodes);
				const items = nodes.filter(function (n) { return n.nodeType === 1 && n.tagName === 'SPAN' && n.classList.contains('nowrap'); });
				const getLabel = function (e) {
					return (e.firstChild && e.firstChild.nodeName === 'STRONG')
						? e.firstChild.textContent.replace(/:\s*$/, '').trim()
						: '';
				};
				const has4 = items.some(function (e) { return !!dict.v4[getLabel(e)]; });
				let changed = false;
				items.forEach(function (e) {
					const l = getLabel(e);
					if (dict.item[l] || (has4 && dict.v6[l])) {
						mark(e);
						changed = true;
					}
				});
				if (changed) {
					const isShown = function (n) { return n.nodeType === 1 && n.tagName === 'SPAN' && n.classList.contains('nowrap') && !n.classList.contains('zw-x'); };
					let prev = null;
					nodes.forEach(function (n, idx) {
						if (items.indexOf(n) >= 0) { prev = n; return; }
						if (!prev || (isShown(prev) && nodes.slice(idx + 1).some(isShown))) return;
						if (n.nodeType === 3 && n.data.trim() !== '') {
							const wrap = document.createElement('span');
							wrap.className = 'zw-x';
							n.parentNode.replaceChild(wrap, n);
							wrap.appendChild(n);
						} else if (n.nodeType === 1 && n.tagName === 'BR') {
							n.classList.add('zw-x');
						}
					});
				}
			});

			/* 2. Two-column overview status tables */
			view.querySelectorAll('.tr').forEach(function (row) {
				if (row.children.length !== 2 || isPluginNode(row)) return;
				const key = row.children[0].textContent.trim();
				if (dict.row[key]) mark(row);
			});

			/* 3. Device/lease tables that already have a Host/Hostname column */
			const namedTables = [];
			view.querySelectorAll('.th').forEach(function (th) {
				if (dict.host[th.textContent.trim()]) {
					const tbl = th.closest('.table');
					if (tbl && namedTables.indexOf(tbl) < 0) namedTables.push(tbl);
				}
			});
			view.querySelectorAll('.th').forEach(function (th) {
				const tbl = th.closest('.table');
				if (tbl && namedTables.indexOf(tbl) >= 0 && dict.col[th.textContent.trim()]) mark(th);
			});
			view.querySelectorAll('.td[data-title]').forEach(function (td) {
				const tbl = td.closest('.table');
				const title = td.getAttribute('data-title') || '';
				if (tbl && namedTables.indexOf(tbl) >= 0 && dict.col[title]) mark(td);
			});

			/* 4. Fold walls of section description text (>160 chars) into native <details> */
			view.querySelectorAll('.cbi-section-descr').forEach(function (d) {
				if (isPluginNode(d)) return;
				if (d.parentNode && d.parentNode.tagName === 'DETAILS') return;
				if ((d.textContent || '').trim().length <= 160) return;
				const details = document.createElement('details');
				details.className = 'zw-desc';
				const summary = document.createElement('summary');
				summary.innerHTML = CHEV_RIGHT + '<span>' + tr('说明') + '</span>';
				details.appendChild(summary);
				d.parentNode.replaceChild(details, d);
				details.appendChild(d);
			});

			marked.forEach(armSection);
		};

		if (typeof MutationObserver === 'function') {
			let queued = false;
			new MutationObserver(function () {
				if (queued) return;
				queued = true;
				requestAnimationFrame(function () {
					queued = false;
					scan();
				});
			}).observe(view, { childList: true, subtree: true });
		}
		scan();
	},

	initThemeControls: function () {
		const current = getCurrentPref();
		applyThemePref(current, false);
		applyDensity(getCurrentDensity(), false);
		applyAuroraMotion(getCurrentMotion(), false);

		const setMode = function (pref, announce) {
			const next = (pref === 'light' || pref === 'dark' || pref === 'amoled' || pref === 'system') ? pref : 'system';
			try { localStorage.setItem('zw-theme', next); } catch (e) {}
			const run = function () { applyThemePref(next, announce !== false); };
			const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			if (announce !== false && !reduce && typeof document.startViewTransition === 'function') {
				try { document.startViewTransition(run); return; } catch (e) {}
			}
			run();
		};

		const cycleMode = function () {
			const cur = getCurrentPref();
			const next = (cur === 'system') ? 'light' : (cur === 'light' ? 'dark' : (cur === 'dark' ? 'amoled' : 'system'));
			setMode(next, true);
		};

		const toggleDensity = function () {
			const cur = getCurrentDensity();
			applyDensity(cur === 'compact' ? 'comfortable' : 'compact', true);
		};

		window.zwTheme = {
			setMode: setMode,
			cycleMode: cycleMode,
			setDensity: function (d, announce) { applyDensity(d, announce !== false); },
			toggleDensity: toggleDensity,
			setAccent: function (a, announce) { applyAccent(a, announce !== false); },
			setAuroraMotion: function (on, announce) { applyAuroraMotion(on, announce !== false); },
			getMode: getCurrentPref,
			getDensity: getCurrentDensity,
			getAccent: getCurrentAccent,
			getAuroraMotion: getCurrentMotion
		};

		['zw-theme-toggle', 'zw-mobile-theme'].forEach(function (id) {
			const btn = document.getElementById(id);
			if (btn)
				btn.addEventListener('click', cycleMode);
		});

		const densityBtn = document.getElementById('zw-density-toggle');
		if (densityBtn)
			densityBtn.addEventListener('click', toggleDensity);
	},

	initDrawer: function () {
		const toggle = document.getElementById('zw-sidebar-toggle');
		const overlay = document.getElementById('zw-overlay');

		const setOpen = function (open) {
			document.body.classList.toggle('zw-drawer-open', open);
			if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
			const dockMenu = document.getElementById('zw-dock-menu');
			if (dockMenu) {
				dockMenu.setAttribute('aria-expanded', open ? 'true' : 'false');
				dockMenu.classList.toggle('is-active', open);
			}
			if (overlay) overlay.hidden = !open;
		};

		if (toggle) {
			toggle.addEventListener('click', function () {
				setOpen(!document.body.classList.contains('zw-drawer-open'));
			});
		}
		if (overlay) {
			overlay.addEventListener('click', function () { setOpen(false); });
		}
		document.addEventListener('keydown', function (ev) {
			if (ev.key === 'Escape' && document.body.classList.contains('zw-drawer-open'))
				setOpen(false);
		});
		this.setDrawerOpen = setOpen;
		this.closeDrawer = function () { setOpen(false); };
	},

	initWallpaper: function () {
		if (!window.zwWpUtil) return;
		window.zwWpUtil.applyFromConfig();

		let lastMobile = window.zwWpUtil.isMobileUA();
		let resizeTimer = null;
		window.addEventListener('resize', function () {
			window.clearTimeout(resizeTimer);
			resizeTimer = window.setTimeout(function () {
				const nowMobile = window.zwWpUtil.isMobileUA();
				if (nowMobile !== lastMobile) {
					lastMobile = nowMobile;
					window.zwWpUtil.applyFromConfig();
				}
			}, 180);
		});
	},

	togglePin: function (routePath) {
		if (!routePath) return;
		let pins = loadPins();
		const idx = pins.indexOf(routePath);
		if (idx >= 0) {
			pins.splice(idx, 1);
			savePins(pins);
			notifyToast('已从常用固定移除', 'warn');
		} else {
			if (pins.length >= MAX_PINS) {
				notifyToast('最多可固定 ' + MAX_PINS + ' 个常用页面，请先取消一个', 'warn');
				return;
			}
			pins.unshift(routePath);
			savePins(pins);
			notifyToast('已固定到侧边栏常用列表', 'ok');
		}
		this.renderPinned();
		this.syncPinButtons();
	},

	syncPinButtons: function () {
		const pinSet = {};
		loadPins().forEach(function (p) { pinSet[p] = true; });
		const btns = document.querySelectorAll('.zw-pin-btn[data-pin-path]');
		for (let i = 0; i < btns.length; i++) {
			const b = btns[i];
			const pinned = !!pinSet[b.getAttribute('data-pin-path')];
			b.classList.toggle('is-pinned', pinned);
			b.setAttribute('aria-pressed', pinned ? 'true' : 'false');
			const lbl = pinned ? '取消常用固定' : '固定到常用列表';
			b.title = lbl;
			b.setAttribute('aria-label', lbl);
			b.innerHTML = pinned ? PIN_FILLED_SVG : PIN_OUTLINE_SVG;
		}
	},

	renderPinned: function () {
		const wrap = document.getElementById('zw-pinned-wrap');
		const list = document.getElementById('zw-pinned-list');
		if (!wrap || !list) return;

		const self = this;
		const pins = loadPins();
		const activeItems = [];
		for (let i = 0; i < pins.length; i++) {
			const entry = this.cmdByPath[pins[i]];
			if (entry) activeItems.push(entry);
		}

		list.innerHTML = '';
		if (!activeItems.length) {
			wrap.hidden = true;
			return;
		}

		for (let i = 0; i < activeItems.length; i++) {
			const item = activeItems[i];
			const isCur = this._currentRoutePath && (
				this._currentRoutePath === item.path ||
				this._currentRoutePath.indexOf(item.path + '/') === 0
			);
			const unpinBtn = E('button', {
				'type': 'button',
				'class': 'zw-unpin-btn',
				'title': '取消固定',
				'aria-label': '取消固定 ' + item.title,
				'click': L.bind(function (p, ev) {
					ev.preventDefault();
					ev.stopPropagation();
					this.togglePin(p);
				}, this, item.path)
			});
			unpinBtn.innerHTML = UNPIN_SVG;

			const ico = E('span', { 'class': 'zw-pinned-ico', 'aria-hidden': 'true' });
			ico.innerHTML = PIN_FILLED_SVG;

			list.appendChild(E('li', { 'class': isCur ? 'is-active' : '' }, [
				E('a', {
					'href': item.url,
					'click': function () {
						if (self.closeDrawer) self.closeDrawer();
					}
				}, [
					ico,
					E('span', { 'class': 'zw-pinned-label' }, [item.title])
				]),
				unpinBtn
			]));
		}
		wrap.hidden = false;
	},

	recordCurrentVisit: function () {
		const cur = this._currentRoutePath;
		if (!cur) return;
		const entry = this.cmdByPath[cur] || this.cmdByPath[cur.split('/').slice(0, 2).join('/')];
		if (!entry) return;
		let rec = loadRecent().filter(function (x) { return x.path !== entry.path; });
		rec.unshift({
			path: entry.path,
			title: entry.title,
			group: entry.group,
			url: entry.url
		});
		saveRecent(rec.slice(0, MAX_RECENT));
	},

	renderMobileDock: function () {
		const dock = document.getElementById('zw-mobile-dock');
		if (!dock) return;

		const self = this;
		const pick = function (candidates) {
			for (let i = 0; i < candidates.length; i++) {
				if (self.cmdByPath[candidates[i]])
					return self.cmdByPath[candidates[i]];
			}
			return null;
		};

		const slots = [];
		const used = {};
		const pushSlot = function (label, iconKey, entry, matchPrefixes) {
			if (!entry || used[entry.url]) return;
			used[entry.url] = true;
			slots.push({
				label: label,
				icon: DOCK_ICONS[iconKey] || DOCK_ICONS.dash,
				url: entry.url,
				prefixes: matchPrefixes || [entry.path]
			});
		};

		const dashEntry = pick(['status/dashboard', 'status/overview']);
		pushSlot(dashEntry && dashEntry.path === 'status/dashboard' ? '仪表盘' : '概览', 'dash', dashEntry, ['status/dashboard', 'status/overview']);

		const modemEntry = pick(['modem/fm350', 'modem/fm350/overview']);
		if (modemEntry) {
			pushSlot('5G 模组', 'modem', modemEntry, ['modem/fm350']);
		} else {
			const wifiEntry = pick(['network/wireless']);
			pushSlot('无线', 'modem', wifiEntry, ['network/wireless']);
		}

		const fwEntry = pick(['network/firewall/overview', 'network/firewall']);
		pushSlot('防火墙', 'firewall', fwEntry, ['network/firewall']);

		const netEntry = pick(['network/network', 'network/interfaces', 'network/dhcp']);
		pushSlot('网络', 'network', netEntry, ['network/network', 'network/interfaces', 'network/dhcp']);

		const cur = this._currentRoutePath || '';
		dock.innerHTML = '';

		for (let i = 0; i < Math.min(slots.length, 4); i++) {
			const s = slots[i];
			let active = false;
			for (let j = 0; j < s.prefixes.length; j++) {
				const pref = s.prefixes[j];
				if (cur === pref || cur.indexOf(pref + '/') === 0) {
					active = true;
					break;
				}
			}
			const ico = E('span', { 'class': 'zw-dock-ico', 'aria-hidden': 'true' });
			ico.innerHTML = s.icon;
			dock.appendChild(E('a', {
				'href': s.url,
				'class': 'zw-dock-item' + (active ? ' is-active' : ''),
				'aria-current': active ? 'page' : null
			}, [
				ico,
				E('span', { 'class': 'zw-dock-label' }, [s.label])
			]));
		}

		const menuIco = E('span', { 'class': 'zw-dock-ico', 'aria-hidden': 'true' });
		menuIco.innerHTML = DOCK_ICONS.menu;
		const menuBtn = E('button', {
			'type': 'button',
			'id': 'zw-dock-menu',
			'class': 'zw-dock-item' + (document.body.classList.contains('zw-drawer-open') ? ' is-active' : ''),
			'aria-label': '展开全部菜单',
			'aria-controls': 'zw-sidebar',
			'aria-expanded': document.body.classList.contains('zw-drawer-open') ? 'true' : 'false',
			'click': function () {
				if (self.setDrawerOpen)
					self.setDrawerOpen(!document.body.classList.contains('zw-drawer-open'));
			}
		}, [
			menuIco,
			E('span', { 'class': 'zw-dock-label' }, ['菜单'])
		]);
		dock.appendChild(menuBtn);
		dock.hidden = false;
	},

	render: function (tree) {
		const path = L.env.dispatchpath || [];
		const ul = document.getElementById('mainmenu');
		const openSet = loadOpenSet();
		const pinSet = {};
		loadPins().forEach(function (p) { pinSet[p] = true; });

		// Unwrap the root dispatcher node (typically "admin") so top-level sidebar
		// groups are Status / System / Network / Services rather than a single "Admin" wrapper.
		const rootCandidates = ui.menu.getChildren(tree);
		let rootName = (path.length && tree.children && tree.children[path[0]])
			? path[0]
			: (rootCandidates.length ? rootCandidates[0].name : '');
		let rootNode = (rootName && tree.children && tree.children[rootName]) ? tree.children[rootName] : tree;
		const urlPrefix = rootName ? (rootName + '/') : '';
		const topLevel = ui.menu.getChildren(rootNode);

		this._currentRoutePath = path.length > 1 ? path.slice(1).join('/') : '';
		this.cmdEntries = [];
		this.cmdByPath = {};

		const registerEntry = L.bind(function (entry) {
			this.cmdEntries.push(entry);
			if (entry.path && !this.cmdByPath[entry.path])
				this.cmdByPath[entry.path] = entry;
		}, this);

		if (ul) {
			ul.innerHTML = '';
			for (let i = 0; i < topLevel.length; i++) {
				const child = topLevel[i];
				if (child.name === 'logout')
					continue;

				const subChildren = ui.menu.getChildren(child);
				const isActive = (path[1] === child.name);
				const hasSub = subChildren.length > 0;
				const isOpen = hasSub && (isActive || !!openSet[child.name]);

				const li = E('li', {
					'class': (isActive ? 'is-active' : '') + (isOpen ? ' is-open' : ''),
					'data-menu-group': child.name
				});

				const ico = E('span', { 'class': 'zw-nav-ico', 'aria-hidden': 'true' });
				ico.innerHTML = iconFor(child.name);

				const label = E('span', { 'class': 'zw-nav-label' }, [_(child.title)]);
				const linkHref = hasSub ? '#' : L.url(urlPrefix + child.name);
				const linkChildren = [ico, label];

				if (hasSub) {
					const caret = E('span', { 'class': 'zw-nav-caret', 'aria-hidden': 'true' });
					caret.innerHTML = CARET_SVG;
					linkChildren.push(caret);
				}

				const a = E('a', {
					'href': linkHref,
					'aria-expanded': hasSub ? (isOpen ? 'true' : 'false') : null,
					'click': hasSub ? L.bind(this.handleGroupToggle, this, li, child.name) : L.bind(function () {
						if (this.closeDrawer) this.closeDrawer();
					}, this)
				}, linkChildren);

				li.appendChild(a);

				if (hasSub) {
					const subUl = E('ul', { 'class': 'zw-submenu' });
					for (let j = 0; j < subChildren.length; j++) {
						const sub = subChildren[j];
						const subUrl = L.url(urlPrefix + child.name, sub.name);
						const subPath = child.name + '/' + sub.name;
						const subActive = isActive && (path[2] === sub.name);
						const isPinned = !!pinSet[subPath];

						registerEntry({
							type: 'page',
							title: _(sub.title),
							group: _(child.title),
							path: subPath,
							url: subUrl,
							haystack: (_(sub.title) + ' ' + _(child.title) + ' ' + child.name + ' ' + sub.name).toLowerCase()
						});

						const pinBtn = E('button', {
							'type': 'button',
							'class': 'zw-pin-btn' + (isPinned ? ' is-pinned' : ''),
							'data-pin-path': subPath,
							'aria-pressed': isPinned ? 'true' : 'false',
							'title': isPinned ? '取消常用固定' : '固定到常用列表',
							'aria-label': (isPinned ? '取消固定 ' : '固定 ') + _(sub.title),
							'click': L.bind(function (p, ev) {
								ev.preventDefault();
								ev.stopPropagation();
								this.togglePin(p);
							}, this, subPath)
						});
						pinBtn.innerHTML = isPinned ? PIN_FILLED_SVG : PIN_OUTLINE_SVG;

						subUl.appendChild(E('li', {
							'class': subActive ? 'is-active' : ''
						}, [
							E('a', {
								'href': subUrl,
								'click': L.bind(function () {
									if (this.closeDrawer) this.closeDrawer();
								}, this)
							}, [E('span', { 'class': 'zw-subnav-text' }, [_(sub.title)])]),
							pinBtn
						]));

						// Also index 3rd-level tab views for ⌘K quick jump
						const grandChildren = ui.menu.getChildren(sub);
						for (let k = 0; k < grandChildren.length; k++) {
							const gc = grandChildren[k];
							const gcUrl = L.url(urlPrefix + child.name, sub.name, gc.name);
							const gcPath = subPath + '/' + gc.name;
							registerEntry({
								type: 'page',
								title: _(sub.title) + ' › ' + _(gc.title),
								group: _(child.title),
								path: gcPath,
								url: gcUrl,
								haystack: (_(sub.title) + ' ' + _(gc.title) + ' ' + _(child.title) + ' ' + child.name + ' ' + sub.name + ' ' + gc.name).toLowerCase()
							});
						}
					}
					li.appendChild(E('div', { 'class': 'zw-submenu-wrap' }, [subUl]));
				} else {
					registerEntry({
						type: 'page',
						title: _(child.title),
						group: 'ZWRT',
						path: child.name,
						url: linkHref,
						haystack: (_(child.title) + ' ' + child.name).toLowerCase()
					});
				}

				ul.appendChild(li);
			}
			ul.style.display = '';
		}

		// Walk the FULL dispatchpath starting from root; only attach #tabmenu for 3rd-level+ tabs (depth >= 2)
		let node = tree;
		let url = '';
		let tabNode = null;
		let tabUrl = '';
		let activeTitle = '';
		const crumbs = [];
		for (let i = 0; i < path.length; i++) {
			if (!node || !node.children || !node.children[path[i]])
				break;
			node = node.children[path[i]];
			url = url ? (url + '/' + path[i]) : path[i];
			if (node.title) {
				activeTitle = _(node.title);
				if (i >= 1) {
					let crumbHref = '';
					if (i === 1) {
						const kids = ui.menu.getChildren(node);
						crumbHref = kids.length ? L.url(url, kids[0].name) : L.url(url);
					} else {
						crumbHref = L.url(url);
					}
					crumbs.push({ title: activeTitle, url: crumbHref });
				}
			}
			if (i >= 2 && ui.menu.getChildren(node).length > 0) {
				tabNode = node;
				tabUrl = url;
			}
		}

		if (tabNode)
			this.renderTabMenu(tabNode, tabUrl);

		this.renderBreadcrumb(crumbs);

		const titleEl = document.getElementById('zw-topbar-title');
		if (titleEl && activeTitle)
			titleEl.textContent = activeTitle;

		const telLink = document.getElementById('zw-telemetry');
		const dashTarget = this.cmdByPath['status/dashboard'] || this.cmdByPath['status/overview'];
		if (telLink && dashTarget && dashTarget.url)
			telLink.setAttribute('href', dashTarget.url);

		this.recordCurrentVisit();
		this.renderPinned();
		this.renderMobileDock();
		this.initCommandPalette();
		this.maybePromptWizard();
	},

	maybePromptWizard: function () {
		if (this._wizardChecked)
			return;
		if (!this.cmdByPath || !this.cmdByPath['system/zwrt-wizard'])
			return;
		if (this._currentRoutePath === 'system/zwrt-wizard')
			return;
		const stStore = safeSessionStorage();
		try {
			if (stStore && stStore.getItem(STORAGE_WIZARD_CHECKED) === '1') {
				this._wizardChecked = true;
				return;
			}
		} catch (e) {}
		this._wizardChecked = true;
		window.setTimeout(function () {
			callWizardStatus().then(function (st) {
				if (st && typeof st === 'object') {
					try {
						if (stStore) stStore.setItem(STORAGE_WIZARD_CHECKED, '1');
					} catch (e) {}
				}
				if (st && st.ok && !st.completed && st.auto_prompt) {
					L.require('zwrt-wizard.modal').then(function (m) {
						if (m && typeof m.open === 'function')
							m.open();
					}).catch(function () {});
				}
			}).catch(function () {});
		}, 1200);
	},

	renderBreadcrumb: function (crumbs) {
		const nav = document.getElementById('zw-breadcrumb');
		if (!nav) return;
		if (!crumbs || crumbs.length < 2) {
			nav.innerHTML = '';
			nav.hidden = true;
			return;
		}
		nav.innerHTML = '';
		for (let i = 0; i < crumbs.length; i++) {
			const c = crumbs[i];
			const isLast = (i === crumbs.length - 1);
			if (i > 0) {
				const sep = E('span', { 'class': 'zw-crumb-sep', 'aria-hidden': 'true' });
				sep.innerHTML = CARET_SVG;
				nav.appendChild(sep);
			}
			if (isLast || !c.url) {
				nav.appendChild(E('span', {
					'class': 'zw-crumb-cur',
					'aria-current': isLast ? 'page' : null
				}, [c.title]));
			} else {
				nav.appendChild(E('a', {
					'class': 'zw-crumb-link',
					'href': c.url
				}, [c.title]));
			}
		}
		nav.hidden = false;
	},

	handleGroupToggle: function (li, groupName, ev) {
		ev.preventDefault();
		const open = !li.classList.contains('is-open');
		li.classList.toggle('is-open', open);
		const trigger = li.querySelector(':scope > a');
		if (trigger) trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
		const map = loadOpenSet();
		map[groupName] = open;
		saveOpenSet(map);
	},

	renderTabMenu: function (tree, url) {
		const container = document.getElementById('tabmenu');
		if (!container) return;

		const children = ui.menu.getChildren(tree);
		if (!children.length) {
			container.style.display = 'none';
			return;
		}

		const path = L.env.dispatchpath || [];
		const baseDepth = url.split('/').length;
		const ul = E('ul', { 'class': 'tabs' });

		for (let i = 0; i < children.length; i++) {
			const child = children[i];
			const isActive = (path[baseDepth] === child.name);
			ul.appendChild(E('li', {
				'class': isActive ? 'active' : ''
			}, [
				E('a', { 'href': L.url(url, child.name) }, [_(child.title)])
			]));
		}

		container.innerHTML = '';
		container.appendChild(ul);
		container.style.display = '';
	},

	triggerDashQuickAction: function (actionKey) {
		const dashEntry = this.cmdByPath && this.cmdByPath['status/dashboard'];
		if (!dashEntry || !dashEntry.url || !actionKey)
			return;
		if (this._currentRoutePath === 'status/dashboard') {
			try {
				window.dispatchEvent(new CustomEvent('zwrt:quick-action', { detail: { action: actionKey } }));
			} catch (e) {
				window.location.hash = '#zw-' + actionKey;
			}
			return;
		}
		window.location.href = dashEntry.url + '#zw-' + actionKey;
	},

	buildQuickActions: function () {
		const self = this;
		const cfg = window.zwrtConfig || {};
		const density = getCurrentDensity();
		const actions = [];
		const dashEntry = this.cmdByPath && this.cmdByPath['status/dashboard'];
		if (dashEntry && dashEntry.url) {
			const hasModem = !!(this.cmdByPath['modem/fm350'] || this.cmdByPath['modem/fm350/overview']);
			actions.push(
				{
					type: 'action',
					primary: true,
					title: 'Wi-Fi 快捷改密与开关',
					group: '仪表盘快捷',
					haystack: 'wifi wireless ssid password key 无线 密码 改密 开关 射频 zw-wifi',
					run: function () { self.triggerDashQuickAction('wifi'); }
				},
				{
					type: 'action',
					primary: true,
					title: 'LED 夜间熄灯与开关',
					group: '仪表盘快捷',
					haystack: 'led light night blackout schedule 指示灯 熄灯 夜间 灯光 常亮 全灭 zw-led',
					run: function () { self.triggerDashQuickAction('led'); }
				}
			);
			if (hasModem) {
				actions.push({
					type: 'action',
					primary: true,
					title: '5G 模组一键重拨',
					group: '仪表盘快捷',
					haystack: '5g modem fm350 redial reconnect 重拨 蜂窝 拨号 网络 zw-redial',
					run: function () { self.triggerDashQuickAction('redial'); }
				});
			}
			actions.push(
				{
					type: 'action',
					primary: false,
					title: '网络出口延迟体检',
					group: '仪表盘快捷',
					haystack: 'ping probe latency delay 测速 延迟 体检 丢包 网络 zw-probe',
					run: function () { self.triggerDashQuickAction('probe'); }
				},
				{
					type: 'action',
					primary: false,
					title: '国内外出口 IP 分流检测',
					group: '仪表盘快捷',
					haystack: 'ip split proxy direct 分流 出口 代理 国内 国际 zw-ipcheck',
					run: function () { self.triggerDashQuickAction('ipcheck'); }
				}
			);
		}
		if (this.cmdByPath && this.cmdByPath['system/zwrt-wizard']) {
			actions.push({
				type: 'action',
				primary: true,
				title: '启动快速设置向导',
				group: 'ZWRT 生态',
				haystack: 'wizard setup guide first boot init 向导 快速设置 初始化 配置 zwrt-wizard',
				run: function () {
					L.require('zwrt-wizard.modal').then(function (m) {
						if (m && typeof m.open === 'function')
							m.open();
					}).catch(function () {
						window.location.href = self.cmdByPath['system/zwrt-wizard'].url;
					});
				}
			});
		}
		if (this.cmdByPath && this.cmdByPath['system/zwrt-ai']) {
			actions.push({
				type: 'action',
				primary: true,
				title: '打开 AI 运维诊断抽屉',
				group: 'ZWRT 生态',
				haystack: 'ai assistant ops doctor diagnose chat 智能 诊断 运维 抽屉 助手 zwrt-ai',
				run: function () {
					L.require('zwrt-ai.drawer').then(function (d) {
						if (d && typeof d.open === 'function')
							d.open();
					}).catch(function () {
						window.location.href = self.cmdByPath['system/zwrt-ai'].url;
					});
				}
			});
		}
		const storeEntry = this.cmdByPath && (this.cmdByPath['zwrt-store'] || this.cmdByPath['system/package-manager']);
		if (storeEntry) {
			actions.push(
				{
					type: 'action',
					primary: true,
					title: '打开 ZWRT 商店',
					group: 'ZWRT 生态',
					haystack: 'store market app package apk opkg 商店 软件 市场 安装 zwrt-store',
					run: function () { window.location.href = storeEntry.url; }
				},
				{
					type: 'action',
					primary: true,
					title: '检查 ZWRT 组件热更新',
					group: 'ZWRT 生态',
					haystack: 'hot update plugin zwrt store 热更新 组件 升级 zwrt-store#hot',
					run: function () {
						const onStore = (self._currentRoutePath === 'zwrt-store' || self._currentRoutePath === 'system/package-manager' || (window.location.pathname || '').indexOf('zwrt-store') >= 0);
						if (onStore) {
							if (window.location.hash === '#hot') {
								try { window.dispatchEvent(new Event('hashchange')); } catch (e) {}
							} else {
								window.location.hash = '#hot';
							}
						} else {
							window.location.href = storeEntry.url + '#hot';
						}
					}
				}
			);
		}
		if (this.cmdByPath && this.cmdByPath['system/zwrt-fix']) {
			actions.push({
				type: 'action',
				primary: true,
				title: '打开补丁与修复中心',
				group: 'ZWRT 生态',
				haystack: 'fix patch hotfix heal rollback 补丁 修复 自愈 看门狗 zwrt-fix',
				run: function () { window.location.href = self.cmdByPath['system/zwrt-fix'].url; }
			});
		}
		const waveRoutes = [
			{ paths: ['system/zwrt-ota'], title: '一键系统更新 (OTA)', kw: 'ota firmware upgrade sysupgrade 系统更新 固件 升级 zwrt-ota' },
			{ paths: ['system/zwrt-files'], title: '轻量文件管理', kw: 'files filemanager storage browse 文件管理 文件 浏览 zwrt-files' },
			{ paths: ['network/zwrt-pbr'], title: '策略分流 (PBR)', kw: 'pbr policy route split wan 策略分流 路由 分流 zwrt-pbr' },
			{ paths: ['services/zwrt-behav', 'control/zwrt-behav'], title: '行为审计与管控', kw: 'behav behavior audit parental control 行为审计 上网管控 家长控制 zwrt-behav' },
			{ paths: ['network/zwrt-turboacc', 'network/turboacc'], title: 'TurboACC 网络加速', kw: 'turboacc offload bbr hnat fullcone 加速 硬件分载 zwrt-turboacc' },
			{ paths: ['system/zwrt-fancontrol', 'services/zwrt-fancontrol'], title: '智能温控风扇', kw: 'fan fancontrol pwm temp thermal 风扇 温控 散热 zwrt-fancontrol' },
			{ paths: ['modem/fm350/sms'], title: '5G 短信收发', kw: '5g sms message fm350 短信 收件箱 modem/fm350/sms' },
			{ paths: ['modem/fm350/dial'], title: '5G 拨号与锁频', kw: '5g dial band lock apn fm350 拨号 锁频 载波聚合 modem/fm350/dial' },
			{ paths: ['modem/fm350/diag'], title: '5G 模组诊断', kw: '5g diag at command fm350 诊断 射频 日志 modem/fm350/diag' }
		];
		for (let wi = 0; wi < waveRoutes.length; wi++) {
			const wr = waveRoutes[wi];
			let targetEntry = null;
			for (let pi = 0; pi < wr.paths.length; pi++) {
				if (this.cmdByPath && this.cmdByPath[wr.paths[pi]]) {
					targetEntry = this.cmdByPath[wr.paths[pi]];
					break;
				}
			}
			if (targetEntry) {
				actions.push({
					type: 'action',
					primary: false,
					title: wr.title,
					group: 'ZWRT 生态',
					haystack: wr.kw,
					run: (function (u) { return function () { window.location.href = u; }; })(targetEntry.url)
				});
			}
		}
		actions.push(
			{
				type: 'action',
				primary: true,
				title: '切换为深色模式（钛夜）',
				group: '快捷指令',
				haystack: 'dark 深色 暗色 夜间 外观 主题 theme mode',
				run: function () { window.zwTheme && window.zwTheme.setMode('dark', true); }
			},
			{
				type: 'action',
				primary: true,
				title: '切换为纯黑模式（AMOLED）',
				group: '快捷指令',
				haystack: 'amoled oled pure black 纯黑 墨黑 深色 暗色 主题 theme mode',
				run: function () { window.zwTheme && window.zwTheme.setMode('amoled', true); }
			},
			{
				type: 'action',
				primary: true,
				title: '切换为浅色模式（瓷光）',
				group: '快捷指令',
				haystack: 'light 浅色 亮色 日间 外观 主题 theme mode',
				run: function () { window.zwTheme && window.zwTheme.setMode('light', true); }
			},
			{
				type: 'action',
				primary: true,
				title: '外观跟随系统',
				group: '快捷指令',
				haystack: 'system 自动 跟随系统 外观 主题 theme mode',
				run: function () { window.zwTheme && window.zwTheme.setMode('system', true); }
			},
			{
				type: 'action',
				primary: true,
				title: density === 'compact' ? '切换界面密度：舒适模式' : '切换界面密度：紧凑模式',
				group: '快捷指令',
				haystack: 'density compact comfortable 密度 紧凑 舒适 间距 表格',
				run: function () { window.zwTheme && window.zwTheme.toggleDensity(); }
			},
			{
				type: 'action',
				primary: false,
				title: getCurrentMotion() ? '关闭极光背景微呼吸动画' : '开启极光背景微呼吸动画',
				group: '快捷指令',
				haystack: 'aurora motion animation breath 极光 动画 呼吸 性能 aurora_motion',
				run: function () { window.zwTheme && window.zwTheme.setAuroraMotion(!getCurrentMotion(), true); }
			}
		);
		const curAccent = getCurrentAccent();
		for (let i = 0; i < ACCENT_META.length; i++) {
			const a = ACCENT_META[i];
			actions.push({
				type: 'action',
				primary: false,
				swatch: a.grad,
				title: '切换强调色：' + a.label + (curAccent === a.id ? '（当前）' : ''),
				group: '强调色',
				haystack: ('accent color 强调色 配色 主题色 ' + a.kw + ' ' + a.en).toLowerCase(),
				run: function () { window.zwTheme && window.zwTheme.setAccent(a.id, true); }
			});
		}
		if (cfg.settingsUrl) {
			actions.push({
				type: 'action',
				primary: true,
				title: '打开 ZWRT 主题与壁纸设置',
				group: '快捷指令',
				haystack: 'settings wallpaper accent 主题 设置 壁纸 配色 zwrt',
				run: function () { window.location.href = cfg.settingsUrl; }
			});
		}
		if (cfg.logoutUrl) {
			actions.push({
				type: 'action',
				primary: true,
				title: '退出当前登录',
				group: '快捷指令',
				haystack: 'logout signout 退出 注销 登出',
				run: function () { window.location.href = cfg.logoutUrl; }
			});
		}
		return actions;
	},

	initCommandPalette: function () {
		if (this._cmdInited)
			return;
		const self = this;
		const backdrop = document.getElementById('zw-cmd-backdrop');
		const dialog = backdrop && backdrop.querySelector('.zw-cmd-dialog');
		const input = document.getElementById('zw-cmd-input');
		const clearBtn = document.getElementById('zw-cmd-clear');
		const list = document.getElementById('zw-cmd-list');
		if (!backdrop || !input || !list) return;
		this._cmdInited = true;

		let flatItems = [];

		const executeItem = function (item) {
			if (!item) return;
			close();
			if (item.type === 'action' && typeof item.run === 'function')
				item.run();
			else if (item.url)
				window.location.href = item.url;
		};

		const highlight = function () {
			const rows = list.querySelectorAll('.zw-cmd-item');
			let activeId = '';
			rows.forEach(function (row, idx) {
				const sel = (idx === self.cmdIndex);
				row.classList.toggle('is-selected', sel);
				row.setAttribute('aria-selected', sel ? 'true' : 'false');
				if (sel) {
					activeId = row.id;
					if (row.scrollIntoView)
						row.scrollIntoView({ block: 'nearest' });
				}
			});
			if (activeId)
				input.setAttribute('aria-activedescendant', activeId);
			else
				input.removeAttribute('aria-activedescendant');
		};

		const appendRow = function (item, badgeOverride) {
			const idx = flatItems.length;
			flatItems.push(item);
			const rowId = 'zw-cmd-opt-' + idx;
			const titleChildren = [];
			if (item.swatch)
				titleChildren.push(E('span', { 'class': 'zw-cmd-swatch', 'style': 'background:' + item.swatch, 'aria-hidden': 'true' }));
			titleChildren.push(item.title);
			const li = E('li', {
				'id': rowId,
				'class': 'zw-cmd-item' + (item.type === 'action' ? ' is-action' : '') + (idx === 0 ? ' is-selected' : ''),
				'role': 'option',
				'aria-selected': idx === 0 ? 'true' : 'false',
				'data-idx': String(idx),
				'click': function () { executeItem(item); }
			}, [
				E('span', { 'class': 'zw-cmd-item-title' }, titleChildren),
				E('span', { 'class': 'zw-cmd-item-path' }, [badgeOverride || item.group || ''])
			]);
			li.addEventListener('mouseenter', function () {
				if (self.cmdIndex !== idx) {
					self.cmdIndex = idx;
					highlight();
				}
			});
			list.appendChild(li);
		};

		const appendSection = function (label) {
			list.appendChild(E('li', {
				'class': 'zw-cmd-section',
				'role': 'presentation'
			}, [label]));
		};

		const renderList = function (query) {
			const q = (query || '').trim().toLowerCase();
			if (clearBtn)
				clearBtn.hidden = (q.length === 0);

			flatItems = [];
			self.cmdIndex = 0;
			list.innerHTML = '';

			const actions = self.buildQuickActions();
			const pins = loadPins();
			const pinSet = {};
			pins.forEach(function (p) { pinSet[p] = true; });
			const recents = loadRecent();
			const recentSet = {};
			recents.forEach(function (r) { recentSet[r.path] = true; });

			if (!q) {
				const seenUrl = {};
				const pinnedEntries = [];
				for (let i = 0; i < pins.length; i++) {
					const e = self.cmdByPath[pins[i]];
					if (e && !seenUrl[e.url]) {
						seenUrl[e.url] = true;
						pinnedEntries.push(e);
					}
				}
				if (pinnedEntries.length) {
					appendSection('常用固定');
					for (let i = 0; i < pinnedEntries.length; i++)
						appendRow(pinnedEntries[i], '已固定 · ' + pinnedEntries[i].group);
				}

				const recentEntries = [];
				for (let i = 0; i < recents.length; i++) {
					const r = self.cmdByPath[recents[i].path] || recents[i];
					if (r && r.url && !seenUrl[r.url]) {
						seenUrl[r.url] = true;
						recentEntries.push(r);
					}
				}
				if (recentEntries.length) {
					appendSection('最近访问');
					for (let i = 0; i < Math.min(recentEntries.length, 4); i++)
						appendRow(recentEntries[i]);
				}

				appendSection('快捷指令');
				for (let i = 0; i < actions.length; i++) {
					if (actions[i].primary !== false)
						appendRow(actions[i]);
				}

				const extraPages = [];
				for (let i = 0; i < self.cmdEntries.length && extraPages.length < 6; i++) {
					const e = self.cmdEntries[i];
					if (!seenUrl[e.url] && e.path && e.path.split('/').length <= 2) {
						seenUrl[e.url] = true;
						extraPages.push(e);
					}
				}
				if (extraPages.length) {
					appendSection('快捷页面');
					for (let i = 0; i < extraPages.length; i++)
						appendRow(extraPages[i]);
				}

				highlight();
				return;
			}

			const tokens = q.split(/\s+/).filter(Boolean);
			const scored = [];
			const pool = actions.concat(self.cmdEntries);
			for (let i = 0; i < pool.length; i++) {
				const s = scoreEntry(pool[i], tokens, pinSet, recentSet);
				if (s >= 0)
					scored.push({ entry: pool[i], score: s });
			}
			scored.sort(function (a, b) { return b.score - a.score; });

			if (!scored.length) {
				list.appendChild(E('li', { 'class': 'zw-cmd-empty', 'role': 'status' }, ['未找到匹配的页面或快捷指令']));
				input.removeAttribute('aria-activedescendant');
				return;
			}

			for (let i = 0; i < Math.min(scored.length, 24); i++)
				appendRow(scored[i].entry);
			highlight();
		};

		const syncCmdDots = function () {
			const cur = getCurrentAccent();
			backdrop.querySelectorAll('.zw-cmd-dot[data-cmd-accent]').forEach(function (dot) {
				const active = dot.getAttribute('data-cmd-accent') === cur;
				dot.classList.toggle('is-active', active);
				dot.setAttribute('aria-pressed', active ? 'true' : 'false');
			});
		};

		backdrop.querySelectorAll('.zw-cmd-dot[data-cmd-accent]').forEach(function (dot) {
			dot.addEventListener('click', function () {
				const pick = dot.getAttribute('data-cmd-accent');
				if (pick) applyAccent(pick, true);
				syncCmdDots();
			});
		});

		const open = function () {
			self._cmdOpener = document.activeElement;
			if (self.closeDrawer) self.closeDrawer();
			backdrop.hidden = false;
			input.setAttribute('aria-expanded', 'true');
			input.value = '';
			syncCmdDots();
			renderList('');
			window.setTimeout(function () { input.focus(); }, 10);
		};

		const close = function () {
			if (backdrop.hidden) return;
			backdrop.hidden = true;
			input.setAttribute('aria-expanded', 'false');
			input.removeAttribute('aria-activedescendant');
			const opener = self._cmdOpener;
			self._cmdOpener = null;
			if (opener && opener.isConnected && typeof opener.focus === 'function') {
				try { opener.focus(); } catch (e) {}
			}
		};

		['zw-cmd-btn', 'zw-mobile-cmd'].forEach(function (id) {
			const btn = document.getElementById(id);
			if (btn) btn.addEventListener('click', open);
		});

		if (clearBtn) {
			clearBtn.addEventListener('click', function () {
				input.value = '';
				renderList('');
				input.focus();
			});
		}

		backdrop.addEventListener('click', function (ev) {
			if (ev.target === backdrop) close();
		});

		input.addEventListener('input', function () {
			renderList(input.value);
		});

		const trapTab = function (ev) {
			if (!dialog || ev.key !== 'Tab') return;
			const focusables = Array.prototype.slice.call(
				dialog.querySelectorAll('input:not([disabled]), button:not([disabled]):not([hidden])')
			).filter(function (el) { return el.offsetParent !== null; });
			if (!focusables.length) return;
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			if (ev.shiftKey && document.activeElement === first) {
				ev.preventDefault();
				last.focus();
			} else if (!ev.shiftKey && document.activeElement === last) {
				ev.preventDefault();
				first.focus();
			}
		};

		if (dialog)
			dialog.addEventListener('keydown', trapTab);

		input.addEventListener('keydown', function (ev) {
			const max = flatItems.length;
			if (ev.key === 'Escape') {
				ev.preventDefault();
				close();
			} else if (ev.key === 'ArrowDown' && max > 0) {
				ev.preventDefault();
				self.cmdIndex = (self.cmdIndex + 1) % max;
				highlight();
			} else if (ev.key === 'ArrowUp' && max > 0) {
				ev.preventDefault();
				self.cmdIndex = (self.cmdIndex - 1 + max) % max;
				highlight();
			} else if (ev.key === 'Enter' && max > 0) {
				ev.preventDefault();
				executeItem(flatItems[self.cmdIndex]);
			}
		});

		document.addEventListener('keydown', function (ev) {
			if ((ev.metaKey || ev.ctrlKey) && (ev.key === 'k' || ev.key === 'K')) {
				ev.preventDefault();
				if (backdrop.hidden) open();
				else close();
			} else if (ev.key === 'Escape' && !backdrop.hidden) {
				close();
			}
		});
	}
});
