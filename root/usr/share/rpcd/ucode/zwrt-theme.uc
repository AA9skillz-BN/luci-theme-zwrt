// SPDX-License-Identifier: MIT
// rpcd-mod-ucode backend for luci-theme-zwrt (object: luci.zwrt_theme)

'use strict';

import { stat, lsdir, mkdir, unlink, open, readfile } from 'fs';
import { cursor } from 'uci';

const WALLPAPER_DIR = '/www/luci-static/zwrt/wallpapers';
const WALLPAPER_URL_PREFIX = '/luci-static/zwrt/wallpapers/';

const VALID_MODES = { system: true, light: true, dark: true };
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
	let n = (type(v) == 'string' || type(v) == 'int' || type(v) == 'double') ? +v : 0.30;
	if (n != n)
		n = 0.30;
	if (n < 0.0)
		n = 0.0;
	if (n > 0.85)
		n = 0.85;
	return sprintf('%.2f', n);
}

function clampBlur(v) {
	let n = (type(v) == 'string' || type(v) == 'int' || type(v) == 'double') ? int(+v) : 14;
	if (n != n)
		n = 14;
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
	const bad = ['"', "'", ' ', '\\', '<', '>', '`', '\n', '\r', ';', '(', ')'];
	for (let i = 0; i < length(bad); i++) {
		if (index(u, bad[i]) > -1)
			return '';
	}
	return copyStr(u);
}

function validWallpaperName(name) {
	if (type(name) != 'string' || length(name) == 0 || length(name) > 128)
		return '';
	if (substr(name, 0, 1) == '.')
		return '';
	const bad = ['/', '\\', '..', '"', "'", ' ', '<', '>', '`', '\n', '\r', '?', '#', '%'];
	for (let i = 0; i < length(bad); i++) {
		if (index(name, bad[i]) > -1)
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

function ensureWallpaperDir() {
	if (!stat(WALLPAPER_DIR))
		mkdir(WALLPAPER_DIR, 0755);
}

function ensureConfigFile() {
	if (!stat('/etc/config/zwrt')) {
		const f = open('/etc/config/zwrt', 'w');
		if (f) {
			f.write("config zwrt 'theme'\n");
			f.close();
		}
	}
}

function resolveLocal(name) {
	const safe = validWallpaperName(name);
	if (!length(safe))
		return '';
	const st = stat(WALLPAPER_DIR + '/' + safe);
	if (!st || st.type != 'file')
		return '';
	return copyStr(WALLPAPER_URL_PREFIX + safe + '?v=' + sprintf('%d', st.mtime ?? 0));
}

function readThemeConfig() {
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
	const pcLocal = resolveLocal(pcName);
	const mobileLocal = resolveLocal(mobileName);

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
		pc_resolved: enabled ? (length(pcLocal) ? pcLocal : pcUrl) : '',
		mobile_resolved: enabled ? (length(mobileLocal) ? mobileLocal : mobileUrl) : ''
	};
}

function listWallpapers() {
	ensureWallpaperDir();
	const names = lsdir(WALLPAPER_DIR) ?? [];
	const items = [];
	for (let i = 0; i < length(names); i++) {
		const safe = validWallpaperName(names[i]);
		if (!length(safe))
			continue;
		const st = stat(WALLPAPER_DIR + '/' + safe);
		if (!st || st.type != 'file')
			continue;
		push(items, {
			name: safe,
			url: copyStr(WALLPAPER_URL_PREFIX + safe + '?v=' + sprintf('%d', st.mtime ?? 0)),
			size: st.size ?? 0,
			mtime: st.mtime ?? 0
		});
	}
	sort(items, (a, b) => (b.mtime - a.mtime));
	return items;
}

function openWriterCursor() {
	ensureConfigFile();
	const c = cursor();
	if (!c.get('zwrt', 'theme'))
		c.set('zwrt', 'theme', 'zwrt');
	return c;
}

function readTelemetry() {
	let load1 = null;
	let mem_pct = null;
	let temp_c = null;
	let cpu_total = null;
	let cpu_idle = null;

	try {
		const st = readfile('/proc/stat');
		if (st) {
			const lines = split(st, '\n');
			if (length(lines) > 0 && substr(lines[0], 0, 4) == 'cpu ') {
				const p = split(trim(lines[0]), /\s+/);
				if (length(p) >= 5) {
					let tot = 0;
					for (let i = 1; i < length(p); i++) {
						if (match(p[i], /^[0-9]+$/))
							tot += int(p[i]);
					}
					if (tot > 0) {
						cpu_total = tot;
						cpu_idle = int(p[4]) + (length(p) > 5 && match(p[5], /^[0-9]+$/) ? int(p[5]) : 0);
					}
				}
			}
		}
	} catch (e) {}

	try {
		const la = readfile('/proc/loadavg');
		if (la) {
			const p = split(trim(la), /\s+/);
			if (length(p) > 0)
				load1 = p[0];
		}
	} catch (e) {}

	try {
		const mi = readfile('/proc/meminfo');
		if (mi) {
			let tot = 0, avail = 0, free = 0;
			for (let line in split(mi, '\n')) {
				const m = match(line, /^(MemTotal|MemAvailable|MemFree):\s+([0-9]+)/);
				if (!m) continue;
				if (m[1] == 'MemTotal') tot = int(m[2]);
				else if (m[1] == 'MemAvailable') avail = int(m[2]);
				else if (m[1] == 'MemFree') free = int(m[2]);
			}
			if (tot > 0) {
				const rem = avail > 0 ? avail : free;
				mem_pct = int(((tot - rem) * 100 + int(tot / 2)) / tot);
				if (mem_pct < 0) mem_pct = 0;
				if (mem_pct > 100) mem_pct = 100;
			}
		}
	} catch (e) {}

	try {
		const hwdirs = lsdir('/sys/class/hwmon');
		if (hwdirs) {
			for (let d in hwdirs) {
				const raw = readfile('/sys/class/hwmon/' + d + '/temp1_input');
				if (raw) {
					const v = int(trim(raw));
					if (v > 1000 && v < 130000) {
						const c = int((v + 500) / 1000);
						if (temp_c == null || c > temp_c)
							temp_c = c;
					}
				}
			}
		}
		if (temp_c == null) {
			const raw2 = readfile('/tmp/zwrt-fm350-temp') ?? readfile('/sys/class/thermal/thermal_zone0/temp');
			if (raw2) {
				const v = int(trim(raw2));
				if (v > 1000 && v < 130000)
					temp_c = int((v + 500) / 1000);
			}
		}
	} catch (e) {}

	return { ok: true, load1: load1, mem_pct: mem_pct, temp_c: temp_c, cpu_total: cpu_total, cpu_idle: cpu_idle };
}

const methods = {
	telemetry: {
		call: function () {
			return readTelemetry();
		}
	},

	get_config: {
		call: function () {
			return readThemeConfig();
		}
	},

	wp_list: {
		call: function () {
			return {
				wallpapers: listWallpapers(),
				config: readThemeConfig()
			};
		}
	},

	wp_set: {
		args: {
			target: 'string',
			value: 'string'
		},
		call: function (req) {
			const target = (req.args?.target == 'mobile') ? 'mobile' : 'pc';
			const rawVal = req.args?.value ?? '';
			const c = openWriterCursor();
			const optFile = (target == 'mobile') ? 'mobile_wallpaper' : 'pc_wallpaper';
			const optUrl = (target == 'mobile') ? 'mobile_url' : 'pc_url';

			if (rawVal == '' || rawVal == 'default') {
				c.set('zwrt', 'theme', optFile, '');
				c.set('zwrt', 'theme', optUrl, '');
			}
			else {
				const safe = validWallpaperName(rawVal);
				if (!length(safe))
					return { ok: false, error: 'invalid_name' };
				const st = stat(WALLPAPER_DIR + '/' + safe);
				if (!st || st.type != 'file')
					return { ok: false, error: 'not_found' };
				c.set('zwrt', 'theme', optFile, safe);
				c.set('zwrt', 'theme', optUrl, '');
				c.set('zwrt', 'theme', 'wallpaper_enabled', '1');
			}

			c.commit('zwrt');
			return { ok: true, config: readThemeConfig() };
		}
	},

	wp_delete: {
		args: {
			name: 'string'
		},
		call: function (req) {
			const safe = validWallpaperName(req.args?.name ?? '');
			if (!length(safe))
				return { ok: false, error: 'invalid_name' };

			const full = WALLPAPER_DIR + '/' + safe;
			if (stat(full))
				unlink(full);

			const c = openWriterCursor();
			if (c.get('zwrt', 'theme', 'pc_wallpaper') == safe)
				c.set('zwrt', 'theme', 'pc_wallpaper', '');
			if (c.get('zwrt', 'theme', 'mobile_wallpaper') == safe)
				c.set('zwrt', 'theme', 'mobile_wallpaper', '');
			c.commit('zwrt');

			return {
				ok: true,
				wallpapers: listWallpapers(),
				config: readThemeConfig()
			};
		}
	},

	save: {
		args: {
			mode: 'string',
			accent: 'string',
			wallpaper_enabled: 'string',
			overlay: 'string',
			blur: 'string',
			pc_url: 'string',
			mobile_url: 'string',
			pc_wallpaper: 'string',
			mobile_wallpaper: 'string',
			density: 'string',
			aurora_motion: 'string'
		},
		call: function (req) {
			const args = req.args ?? {};
			const c = openWriterCursor();

			if (exists(args, 'mode'))
				c.set('zwrt', 'theme', 'mode', validMode(args.mode));
			if (exists(args, 'accent'))
				c.set('zwrt', 'theme', 'accent', validAccent(args.accent));
			if (exists(args, 'density'))
				c.set('zwrt', 'theme', 'density', validDensity(args.density));
			if (exists(args, 'aurora_motion'))
				c.set('zwrt', 'theme', 'aurora_motion', (args.aurora_motion == '0') ? '0' : '1');
			if (exists(args, 'wallpaper_enabled'))
				c.set('zwrt', 'theme', 'wallpaper_enabled', (args.wallpaper_enabled == '0') ? '0' : '1');
			if (exists(args, 'overlay'))
				c.set('zwrt', 'theme', 'overlay', clampOverlay(args.overlay));
			if (exists(args, 'blur'))
				c.set('zwrt', 'theme', 'blur', clampBlur(args.blur));

			if (exists(args, 'pc_url')) {
				const u = validCustomUrl(args.pc_url);
				c.set('zwrt', 'theme', 'pc_url', u);
				if (length(u))
					c.set('zwrt', 'theme', 'pc_wallpaper', '');
			}
			if (exists(args, 'mobile_url')) {
				const u = validCustomUrl(args.mobile_url);
				c.set('zwrt', 'theme', 'mobile_url', u);
				if (length(u))
					c.set('zwrt', 'theme', 'mobile_wallpaper', '');
			}
			if (exists(args, 'pc_wallpaper'))
				c.set('zwrt', 'theme', 'pc_wallpaper', validWallpaperName(args.pc_wallpaper));
			if (exists(args, 'mobile_wallpaper'))
				c.set('zwrt', 'theme', 'mobile_wallpaper', validWallpaperName(args.mobile_wallpaper));

			c.commit('zwrt');
			return { ok: true, config: readThemeConfig() };
		}
	}
};

return { 'luci.zwrt_theme': methods };
