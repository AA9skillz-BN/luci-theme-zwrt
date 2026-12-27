// SPDX-License-Identifier: MIT
// ZWRT LuCI theme server-side configuration & asset revision helper.

'use strict';

import { lstat, stat } from 'fs';
import { cursor } from 'uci';

const WALLPAPER_DIR = getenv('ZWRT_THEME_WP_DIR') || '/www/luci-static/zwrt/wallpapers';
const WALLPAPER_URL_PREFIX = '/luci-static/zwrt/wallpapers/';

const VALID_MODES = { system: true, light: true, dark: true, amoled: true };
const VALID_ACCENTS = { blue: true, teal: true, violet: true, emerald: true, amber: true };
const VALID_DENSITIES = { comfortable: true, compact: true };
const VALID_EXTS = { jpg: true, jpeg: true, png: true, webp: true, gif: true };

function copyStr(v) {
	return '' + v;
}

function validMode(v) {
	if (type(v) == 'string' && VALID_MODES[v])
		return copyStr(v);
	return 'system';
}

function validAccent(v) {
	if (type(v) == 'string' && VALID_ACCENTS[v])
		return copyStr(v);
	return 'blue';
}

function validDensity(v) {
	if (type(v) == 'string' && VALID_DENSITIES[v])
		return copyStr(v);
	return 'comfortable';
}

function clampOverlay(v) {
	let n = 0.30;
	if (type(v) == 'int' || type(v) == 'double') {
		n = +v;
	} else if (type(v) == 'string') {
		const t = trim(v);
		if (!match(t, /^-?[0-9]+(\.[0-9]+)?$/))
			return '0.30';
		n = +t;
	}
	if (n != n)
		n = 0.30;
	if (n < 0.0)
		n = 0.0;
	if (n > 0.85)
		n = 0.85;
	return sprintf('%.2f', n);
}

function clampBlur(v) {
	let raw = 14;
	if (type(v) == 'int' || type(v) == 'double') {
		raw = +v;
	} else if (type(v) == 'string') {
		const t = trim(v);
		if (!match(t, /^-?[0-9]+(\.[0-9]+)?$/))
			return '14';
		raw = +t;
	}
	if (raw != raw)
		return '14';
	let n = int(raw);
	if (n < 0)
		n = 0;
	if (n > 32)
		n = 32;
	return sprintf('%d', n);
}

function validCustomUrl(u) {
	if (type(u) != 'string' || length(u) == 0 || length(u) > 512)
		return '';
	if (substr(u, 0, 8) != 'https://' && substr(u, 0, 7) != 'http://')
		return '';
	const bad = ['"', "'", ' ', '\t', '\\', '<', '>', '`', '\n', '\r', ';', '(', ')', '{', '}'];
	for (let i = 0; i < length(bad); i++) {
		if (index(u, bad[i]) > -1)
			return '';
	}
	for (let i = 0; i < length(u); i++) {
		const c = ord(u, i);
		if (c < 32 || c == 127)
			return '';
	}
	return copyStr(u);
}

function validWallpaperName(name) {
	if (type(name) != 'string' || length(name) == 0 || length(name) > 128)
		return '';
	if (substr(name, 0, 1) == '.')
		return '';
	const bad = ['/', '\\', '..', '"', "'", ' ', '\t', '<', '>', '`', '\n', '\r', '?', '#', '%'];
	for (let i = 0; i < length(bad); i++) {
		if (index(name, bad[i]) > -1)
			return '';
	}
	for (let i = 0; i < length(name); i++) {
		const c = ord(name, i);
		if (c < 32 || c == 127)
			return '';
	}
	const parts = split(name, '.');
	if (length(parts) < 2)
		return '';
	const ext = lc(parts[length(parts) - 1]);
	if (!VALID_EXTS[ext])
		return '';
	return copyStr(name);
}

function resolveLocalWallpaper(name) {
	const safe = validWallpaperName(name);
	if (!length(safe))
		return '';
	const st = lstat(WALLPAPER_DIR + '/' + safe);
	if (!st || st.type != 'file')
		return '';
	return copyStr(WALLPAPER_URL_PREFIX + safe + '?v=' + sprintf('%d', st.mtime ?? 0));
}

function resolveSlot(fileName, customUrl) {
	const local = resolveLocalWallpaper(fileName);
	if (length(local))
		return local;
	return validCustomUrl(customUrl);
}

function getConfig() {
	let raw = {};
	try {
		const c = cursor();
		raw = c.get_all('zwrt', 'theme') ?? {};
	}
	catch (e) {
		raw = {};
	}

	const enabled = (raw.wallpaper_enabled != '0');
	const auroraMotion = (raw.aurora_motion != '0');
	const pcName = validWallpaperName(raw.pc_wallpaper ?? '');
	const mobileName = validWallpaperName(raw.mobile_wallpaper ?? '');
	const pcUrl = validCustomUrl(raw.pc_url ?? '');
	const mobileUrl = validCustomUrl(raw.mobile_url ?? '');

	return {
		mode: validMode(raw.mode ?? 'system'),
		accent: validAccent(raw.accent ?? 'blue'),
		density: validDensity(raw.density ?? 'comfortable'),
		aurora_motion: auroraMotion,
		wallpaper_enabled: enabled,
		overlay: clampOverlay(raw.overlay ?? '0.30'),
		blur: clampBlur(raw.blur ?? '14'),
		pc_wallpaper: pcName,
		pc_url: pcUrl,
		mobile_wallpaper: mobileName,
		mobile_url: mobileUrl,
		pc: enabled ? resolveSlot(pcName, pcUrl) : '',
		mobile: enabled ? resolveSlot(mobileName, mobileUrl) : ''
	};
}

let _revCache = { ts: 0, base: '', val: '' };

function assetRev(media) {
	const base = (type(media) == 'string' && length(media) > 0)
		? ('/www' + media)
		: '/www/luci-static/zwrt';
	const now = time();
	if (_revCache.val && _revCache.base == base && (now - _revCache.ts) <= 2)
		return _revCache.val;

	let max = 0;
	let count = 0;
	const targets = [
		base + '/zwrt.min.css',
		base + '/zw-ui.js',
		base + '/favicon.svg',
		base + '/manifest.webmanifest',
		'/www/luci-static/resources/menu-zwrt.js',
		'/www/luci-static/resources/view/zwrt/settings.js',
		'/www/luci-static/resources/view/zwrt/firewall.js',
		'/www/luci-static/resources/zwrt-theme/fw-audit.js',
		'/www/luci-static/resources/zwrt-theme/nft-model.js',
		'/www/luci-static/resources/zwrt-theme/nft-flow.js'
	];

	try {
		for (let i = 0; i < length(targets); i++) {
			const st = stat(targets[i]);
			if (st && st.type == 'file') {
				count++;
				const mt = st.mtime ?? 0;
				if (mt > max)
					max = mt;
			}
		}
		if (count == 0) {
			const fallback = stat(base + '/cascade.css');
			if (fallback && fallback.type == 'file') {
				count = 1;
				max = fallback.mtime ?? 0;
			}
		}
	}
	catch (e) {
		return '1';
	}

	const rev = (max <= 0) ? '1' : copyStr(sprintf('%x-%d', max, count));
	_revCache = { ts: now, base: base, val: rev };
	return rev;
}

export {
	WALLPAPER_DIR,
	WALLPAPER_URL_PREFIX,
	validMode,
	validAccent,
	validDensity,
	clampOverlay,
	clampBlur,
	validCustomUrl,
	validWallpaperName,
	getConfig,
	assetRev
};
