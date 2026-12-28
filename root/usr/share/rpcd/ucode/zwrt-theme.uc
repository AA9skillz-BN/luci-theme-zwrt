// SPDX-License-Identifier: MIT
// rpcd-mod-ucode backend for luci-theme-zwrt (object: luci.zwrt_theme)

'use strict';

import { lstat, lsdir, mkdir, unlink, rename, open, readfile } from 'fs';
import { cursor } from 'uci';
import {
	WALLPAPER_DIR,
	WALLPAPER_URL_PREFIX,
	validMode,
	validAccent,
	validDensity,
	clampOverlay,
	clampBlur,
	validCustomUrl,
	validWallpaperName
} from 'luci.zwrt.config';

const STAGE_FILE = getenv('ZWRT_THEME_STAGE_FILE') || '/tmp/zwrt-wp-stage.bin';
const CONFIG_FILE = getenv('ZWRT_THEME_CONFIG_FILE') || '/etc/config/zwrt';
const MAX_WALLPAPER_BYTES = 12 * 1024 * 1024;

function copyStr(v) {
	return '' + v;
}

function validImageMagic(hdr, ext) {
	if (type(hdr) != 'string' || length(hdr) < 3)
		return false;
	if (ext == 'jpg' || ext == 'jpeg')
		return ord(hdr, 0) == 255 && ord(hdr, 1) == 216 && ord(hdr, 2) == 255;
	if (ext == 'png') {
		return length(hdr) >= 8 &&
			ord(hdr, 0) == 137 && ord(hdr, 1) == 80 && ord(hdr, 2) == 78 && ord(hdr, 3) == 71 &&
			ord(hdr, 4) == 13 && ord(hdr, 5) == 10 && ord(hdr, 6) == 26 && ord(hdr, 7) == 10;
	}
	if (ext == 'gif') {
		if (length(hdr) < 6)
			return false;
		const sig = substr(hdr, 0, 6);
		return sig == 'GIF87a' || sig == 'GIF89a';
	}
	if (ext == 'webp')
		return length(hdr) >= 12 && substr(hdr, 0, 4) == 'RIFF' && substr(hdr, 8, 4) == 'WEBP';
	return false;
}

function ensureWallpaperDir() {
	if (!lstat(WALLPAPER_DIR))
		mkdir(WALLPAPER_DIR, 493);
}

function ensureConfigFile() {
	if (!lstat(CONFIG_FILE)) {
		const f = open(CONFIG_FILE, 'w');
		if (f) {
			f.write("config zwrt 'theme'\n");
			f.close();
		}
	}
}

function cleanupStaleStage() {
	try {
		const st = lstat(STAGE_FILE);
		if (st && (st.type == 'file' || st.type == 'symlink')) {
			const age = time() - (st.mtime ?? 0);
			if (age > 120)
				unlink(STAGE_FILE);
		}
	} catch (e) {}
}

function resolveLocal(name) {
	const safe = validWallpaperName(name);
	if (!length(safe))
		return '';
	const st = lstat(WALLPAPER_DIR + '/' + safe);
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
	cleanupStaleStage();
	const names = lsdir(WALLPAPER_DIR) ?? [];
	const items = [];
	for (let i = 0; i < length(names); i++) {
		const safe = validWallpaperName(names[i]);
		if (!length(safe))
			continue;
		const st = lstat(WALLPAPER_DIR + '/' + safe);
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
				const p = split(trim(lines[0]), /[ \t]+/);
				if (length(p) >= 5) {
					let tot = 0;
					const lim = length(p) > 9 ? 9 : length(p);
					for (let i = 1; i < lim; i++) {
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
			const p = split(trim(la), /[ \t]+/);
			if (length(p) > 0)
				load1 = p[0];
		}
	} catch (e) {}

	try {
		const mi = readfile('/proc/meminfo');
		if (mi) {
			let tot = 0, avail = 0, free = 0;
			for (let line in split(mi, '\n')) {
				const m = match(line, /^(MemTotal|MemAvailable|MemFree):[ \t]+([0-9]+)/);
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

	wp_commit: {
		args: {
			name: 'string',
			target: 'string'
		},
		call: function (req) {
			const safe = validWallpaperName(req.args?.name ?? '');
			const target = req.args?.target ?? '';
			let tmpPath = null;
			let src = null;
			let dst = null;
			let res = null;

			try {
				res = (function () {
					if (!length(safe))
						return { ok: false, error: 'invalid_name' };

					const st = lstat(STAGE_FILE);
					if (!st)
						return { ok: false, error: 'stage_missing' };
					if (st.type != 'file')
						return { ok: false, error: 'invalid_stage_type' };
					if ((st.size ?? 0) <= 0)
						return { ok: false, error: 'empty_file' };
					if ((st.size ?? 0) > MAX_WALLPAPER_BYTES)
						return { ok: false, error: 'file_too_large' };

					const parts = split(safe, '.');
					const ext = lc(parts[length(parts) - 1]);
					src = open(STAGE_FILE, 'r');
					if (!src)
						return { ok: false, error: 'stage_open_failed' };

					const hdr = src.read(16);
					if (!validImageMagic(hdr, ext))
						return { ok: false, error: 'invalid_image_magic' };

					ensureWallpaperDir();
					tmpPath = WALLPAPER_DIR + '/.tmp-' + safe + '-' + sprintf('%d', time());
					if (lstat(tmpPath))
						unlink(tmpPath);
					dst = open(tmpPath, 'wx', 420);
					if (!dst)
						return { ok: false, error: 'dest_open_failed' };

					let written = length(hdr);
					if (dst.write(hdr) == null)
						return { ok: false, error: 'write_failed' };

					while (true) {
						const chunk = src.read(65536);
						if (chunk == null || length(chunk) == 0)
							break;
						written += length(chunk);
						if (written > MAX_WALLPAPER_BYTES)
							return { ok: false, error: 'file_too_large' };
						if (dst.write(chunk) == null)
							return { ok: false, error: 'write_failed' };
					}

					dst.close();
					dst = null;
					src.close();
					src = null;

					if (!rename(tmpPath, WALLPAPER_DIR + '/' + safe))
						return { ok: false, error: 'rename_failed' };
					tmpPath = null;

					if (target == 'pc' || target == 'mobile') {
						const c = openWriterCursor();
						const optFile = (target == 'mobile') ? 'mobile_wallpaper' : 'pc_wallpaper';
						const optUrl = (target == 'mobile') ? 'mobile_url' : 'pc_url';
						c.set('zwrt', 'theme', optFile, safe);
						c.set('zwrt', 'theme', optUrl, '');
						c.set('zwrt', 'theme', 'wallpaper_enabled', '1');
						c.commit('zwrt');
					}

					return {
						ok: true,
						name: safe,
						wallpapers: listWallpapers(),
						config: readThemeConfig()
					};
				})();
			} catch (e) {
				res = { ok: false, error: 'internal_error' };
			}
			if (src) try { src.close(); } catch (e) {}
			if (dst) try { dst.close(); } catch (e) {}
			if (tmpPath && lstat(tmpPath)) try { unlink(tmpPath); } catch (e) {}
			if (lstat(STAGE_FILE)) try { unlink(STAGE_FILE); } catch (e) {}
			return res;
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
				const st = lstat(WALLPAPER_DIR + '/' + safe);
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
			const st = lstat(full);
			if (st && (st.type == 'file' || st.type == 'symlink'))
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

			if (exists(args, 'pc_url') && type(args.pc_url) == 'string') {
				const trimmedPc = trim(args.pc_url);
				if (length(trimmedPc) > 0 && !length(validCustomUrl(trimmedPc)))
					return { ok: false, error: 'invalid_url' };
			}
			if (exists(args, 'mobile_url') && type(args.mobile_url) == 'string') {
				const trimmedMob = trim(args.mobile_url);
				if (length(trimmedMob) > 0 && !length(validCustomUrl(trimmedMob)))
					return { ok: false, error: 'invalid_url' };
			}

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

			if (exists(args, 'pc_wallpaper'))
				c.set('zwrt', 'theme', 'pc_wallpaper', validWallpaperName(args.pc_wallpaper));
			if (exists(args, 'mobile_wallpaper'))
				c.set('zwrt', 'theme', 'mobile_wallpaper', validWallpaperName(args.mobile_wallpaper));

			if (exists(args, 'pc_url')) {
				const u = validCustomUrl(trim(args.pc_url ?? ''));
				c.set('zwrt', 'theme', 'pc_url', u);
				if (length(u))
					c.set('zwrt', 'theme', 'pc_wallpaper', '');
			}
			if (exists(args, 'mobile_url')) {
				const u = validCustomUrl(trim(args.mobile_url ?? ''));
				c.set('zwrt', 'theme', 'mobile_url', u);
				if (length(u))
					c.set('zwrt', 'theme', 'mobile_wallpaper', '');
			}

			c.commit('zwrt');
			return { ok: true, config: readThemeConfig() };
		}
	}
};

return { 'luci.zwrt_theme': methods };
