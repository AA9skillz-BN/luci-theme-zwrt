/* SPDX-License-Identifier: MIT */
/* ZWRT Theme & Wallpaper Settings View (/admin/system/zwrt) */

'use strict';
'require view';
'require rpc';
'require ui';
'require request';

const MAX_UPLOAD = 12 * 1024 * 1024;
const VALID_EXT = /\.(jpe?g|png|webp|gif)$/i;

const ACCENTS = [
	{ id: 'blue', name: '钛光蓝', sub: 'Titanium Blue', grad: 'linear-gradient(135deg, #2563eb, #06b6d4)' },
	{ id: 'teal', name: '极光青', sub: 'Aurora Teal', grad: 'linear-gradient(135deg, #0d9488, #38bdf8)' },
	{ id: 'violet', name: '星云紫', sub: 'Nebula Violet', grad: 'linear-gradient(135deg, #7c3aed, #3b82f6)' },
	{ id: 'emerald', name: '翡翠玉', sub: 'Jade Emerald', grad: 'linear-gradient(135deg, #059669, #22d3ee)' },
	{ id: 'amber', name: '香槟金', sub: 'Champagne Gold', grad: 'linear-gradient(135deg, #d97706, #fbbf24)' }
];

const MODES = [
	{ id: 'system', label: '跟随系统' },
	{ id: 'light', label: '浅色瓷光' },
	{ id: 'dark', label: '深色钛夜' },
	{ id: 'amoled', label: '纯黑 AMOLED' }
];

const DENSITIES = [
	{ id: 'comfortable', label: '舒适模式' },
	{ id: 'compact', label: '紧凑模式' }
];

const callWpList = rpc.declare({
	object: 'luci.zwrt_theme',
	method: 'wp_list'
});

const callWpSet = rpc.declare({
	object: 'luci.zwrt_theme',
	method: 'wp_set',
	params: ['target', 'value']
});

const callWpCommit = rpc.declare({
	object: 'luci.zwrt_theme',
	method: 'wp_commit',
	params: ['name', 'target']
});

const callWpDelete = rpc.declare({
	object: 'luci.zwrt_theme',
	method: 'wp_delete',
	params: ['name']
});

const callSave = rpc.declare({
	object: 'luci.zwrt_theme',
	method: 'save',
	params: ['mode', 'accent', 'wallpaper_enabled', 'overlay', 'blur', 'pc_url', 'mobile_url', 'pc_wallpaper', 'mobile_wallpaper', 'density', 'aurora_motion']
});

function safeUploadName(origName) {
	const m = String(origName || '').match(/\.([a-zA-Z0-9]+)$/);
	const ext = m ? m[1].toLowerCase() : 'jpg';
	const stem = String(origName || 'wallpaper')
		.replace(/\.[^.]+$/, '')
		.replace(/[^a-zA-Z0-9_-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 32) || 'wp';
	const stamp = Date.now().toString(36).slice(-5);
	return stem + '-' + stamp + '.' + ext;
}

function formatBytes(n) {
	const v = Number(n) || 0;
	if (v >= 1048576) return (v / 1048576).toFixed(1) + ' MB';
	if (v >= 1024) return Math.round(v / 1024) + ' KB';
	return v + ' B';
}

function applyLiveMode(pref) {
	if (window.zwTheme && typeof window.zwTheme.setMode === 'function') {
		window.zwTheme.setMode(pref, false);
		return;
	}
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
	if (meta) meta.setAttribute('content', isAmoled ? '#000000' : (isDark ? '#090e1a' : '#eef2f8'));
}

function applyLiveConfig(cfg) {
	if (!cfg) return;
	if (window.zwTheme && typeof window.zwTheme.setAccent === 'function')
		window.zwTheme.setAccent(cfg.accent || 'blue', false);
	else
		document.documentElement.setAttribute('data-accent', cfg.accent || 'blue');
	applyLiveMode(cfg.mode || 'system');
	if (window.zwTheme && typeof window.zwTheme.setDensity === 'function')
		window.zwTheme.setDensity(cfg.density || 'comfortable', false);
	else if (cfg.density === 'compact')
		document.documentElement.setAttribute('data-density', 'compact');
	else
		document.documentElement.removeAttribute('data-density');
	if (window.zwTheme && typeof window.zwTheme.setAuroraMotion === 'function')
		window.zwTheme.setAuroraMotion(cfg.aurora_motion !== false, false);
	else if (cfg.aurora_motion === false)
		document.documentElement.setAttribute('data-aurora-motion', 'off');
	else
		document.documentElement.removeAttribute('data-aurora-motion');
	if (window.zwWpUtil) {
		window.zwWpUtil.setDepth(cfg.overlay, cfg.blur);
		const mobile = window.zwWpUtil.isMobileUA();
		const chosen = cfg.wallpaper_enabled
			? (mobile ? (cfg.mobile_resolved || cfg.pc_resolved) : (cfg.pc_resolved || cfg.mobile_resolved))
			: '';
		if (chosen)
			window.zwWpUtil.apply(chosen);
		else
			window.zwWpUtil.clear();
	}
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	load: function () {
		return callWpList().catch(function () {
			return {
				wallpapers: [],
				config: {
					mode: 'system',
					accent: 'blue',
					density: 'comfortable',
					aurora_motion: true,
					wallpaper_enabled: true,
					overlay: '0.30',
					blur: '14',
					pc_wallpaper: '',
					pc_url: '',
					mobile_wallpaper: '',
					mobile_url: '',
					pc_resolved: '',
					mobile_resolved: ''
				}
			};
		});
	},

	render: function (data) {
		this.state = {
			target: 'pc',
			wallpapers: (data && data.wallpapers) || [],
			config: Object.assign({
				mode: 'system',
				accent: 'blue',
				density: 'comfortable',
				aurora_motion: true,
				wallpaper_enabled: true,
				overlay: '0.30',
				blur: '14',
				pc_wallpaper: '',
				pc_url: '',
				mobile_wallpaper: '',
				mobile_url: '',
				pc_resolved: '',
				mobile_resolved: ''
			}, (data && data.config) || {})
		};

		const cfg = this.state.config;
		const self = this;

		const root = E('div', { 'class': 'zw-set-wrap' }, [
			E('div', { 'class': 'zw-set-header' }, [
				E('div', {}, [
					E('h2', {}, ['ZWRT 主题设置']),
					E('p', { 'class': 'zw-set-sub' }, ['定制极光玻璃配色、明暗外观与本地桌面/移动端壁纸，100% 离线运行，支持系统升级保留。'])
				]),
				E('span', { 'class': 'zw-set-status', 'id': 'zw-set-status' }, [''])
			]),

			/* Live Optical Preview Card */
			E('div', { 'class': 'zw-preview-card', 'aria-label': '实时外观预览' }, [
				E('div', { 'class': 'zw-preview-head' }, [
					E('span', { 'class': 'zw-preview-title' }, [
						E('span', { 'class': 'zw-preview-dot', 'aria-hidden': 'true' }),
						'实时光学与控件预览'
					]),
					E('span', { 'class': 'zw-preview-meta', 'id': 'zw-preview-meta' }, [this.formatPreviewMeta()])
				]),
				E('div', { 'class': 'zw-preview-row' }, [
					E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-apply' }, ['主操作按钮']),
					E('button', { 'type': 'button', 'class': 'btn cbi-button' }, ['次级按钮']),
					E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-remove' }, ['警告操作']),
					E('input', { 'type': 'text', 'class': 'zw-preview-input', 'value': '192.168.10.1', 'aria-label': '输入框效果预览', 'readonly': 'readonly' }),
					E('label', { 'class': 'zw-preview-sw cbi-checkbox' }, [
						E('input', { 'type': 'checkbox', 'checked': 'checked', 'aria-label': '胶囊开关效果预览' }),
						E('span', {}, ['胶囊开关'])
					])
				])
			]),

			/* 1. Appearance Mode */
			E('section', { 'class': 'zw-set-block' }, [
				E('h3', { 'class': 'zw-set-block-title' }, ['默认明暗外观']),
				E('div', { 'class': 'zw-seg', 'id': 'zw-mode-seg' },
					MODES.map(function (m) {
						return E('button', {
							'type': 'button',
							'class': 'zw-seg-btn' + (cfg.mode === m.id ? ' is-active' : ''),
							'data-mode': m.id,
							'click': function () { self.pickMode(m.id); }
						}, [m.label]);
					})
				)
			]),

			/* 2. 5 Hardware-Finish Accents */
			E('section', { 'class': 'zw-set-block' }, [
				E('h3', { 'class': 'zw-set-block-title' }, ['品牌硬件质感强调色']),
				E('div', { 'class': 'zw-swatch-grid', 'id': 'zw-swatch-grid' },
					ACCENTS.map(function (a) {
						return E('button', {
							'type': 'button',
							'class': 'zw-swatch-card' + (cfg.accent === a.id ? ' is-active' : ''),
							'data-accent': a.id,
							'click': function () { self.pickAccent(a.id); }
						}, [
							E('span', { 'class': 'zw-swatch-orb', 'style': 'background:' + a.grad }),
							E('span', {}, [
								E('span', { 'class': 'zw-swatch-name' }, [a.name]),
								E('span', { 'class': 'zw-swatch-sub' }, [a.sub])
							])
						]);
					})
				)
			]),

			/* 2.5 Visual Density & Aurora Motion */
			E('section', { 'class': 'zw-set-block' }, [
				E('h3', { 'class': 'zw-set-block-title' }, ['布局密度与动效偏好']),
				E('div', { 'class': 'zw-pref-grid' }, [
					E('div', { 'class': 'zw-pref-card' }, [
						E('div', { 'class': 'zw-pref-copy' }, [
							E('span', { 'class': 'zw-pref-title' }, ['默认界面密度']),
							E('span', { 'class': 'zw-pref-desc' }, ['紧凑模式可在一屏展示更多表格与配置行'])
						]),
						E('div', { 'class': 'zw-seg', 'id': 'zw-density-seg' },
							DENSITIES.map(function (d) {
								return E('button', {
									'type': 'button',
									'class': 'zw-seg-btn' + (cfg.density === d.id ? ' is-active' : ''),
									'data-density': d.id,
									'click': function () { self.pickDensity(d.id); }
								}, [d.label]);
							})
						)
					]),
					E('div', { 'class': 'zw-pref-card' }, [
						E('div', { 'class': 'zw-pref-copy' }, [
							E('span', { 'class': 'zw-pref-title' }, ['极光背景微呼吸']),
							E('span', { 'class': 'zw-pref-desc' }, ['内置几何极光丝带超缓漂移（遵循系统减弱动态）'])
						]),
						E('label', { 'class': 'cbi-checkbox' }, [
							E('input', {
								'type': 'checkbox',
								'id': 'zw-motion-toggle',
								'checked': cfg.aurora_motion !== false ? 'checked' : null,
								'change': function (ev) { self.toggleMotion(!!ev.target.checked); }
							})
						])
					])
				])
			]),

			/* 3. Wallpaper Library & Upload */
			E('section', { 'class': 'zw-set-block' }, [
				E('h3', { 'class': 'zw-set-block-title' }, ['背景画布与本地壁纸库']),
				E('div', { 'class': 'zw-wp-bar' }, [
					E('div', { 'class': 'zw-seg', 'id': 'zw-target-seg' }, [
						E('button', {
							'type': 'button',
							'class': 'zw-seg-btn is-active',
							'data-target': 'pc',
							'click': function () { self.switchTarget('pc'); }
						}, ['桌面端 (PC)']),
						E('button', {
							'type': 'button',
							'class': 'zw-seg-btn',
							'data-target': 'mobile',
							'click': function () { self.switchTarget('mobile'); }
						}, ['移动端 (Mobile)'])
					]),
					E('div', { 'class': 'zw-wp-actions' }, [
						E('button', {
							'type': 'button',
							'class': 'btn cbi-button cbi-button-positive',
							'id': 'zw-wp-upload-btn',
							'click': function () {
								const inp = document.getElementById('zw-wp-file');
								if (inp) inp.click();
							}
						}, ['上传本地壁纸…']),
						E('input', {
							'type': 'file',
							'id': 'zw-wp-file',
							'style': 'display:none',
							'accept': 'image/jpeg,image/png,image/webp,image/gif',
							'change': ui.createHandlerFn(self, 'handleUpload')
						})
					])
				]),

				E('div', { 'class': 'zw-url-row' }, [
					E('input', {
						'type': 'url',
						'id': 'zw-wp-url-input',
						'placeholder': '或输入直链壁纸 URL（https://...），留空则使用所选本地壁纸或默认极光画布',
						'value': cfg.pc_url || ''
					}),
					E('button', {
						'type': 'button',
						'class': 'btn cbi-button',
						'click': function () { self.applyUrlInput(); }
					}, ['应用外链'])
				]),

				E('div', { 'class': 'zw-wp-grid', 'id': 'zw-wp-grid' }, this.buildGridNodes())
			]),

			/* 4. Scrim Overlay & Blur Depth */
			E('section', { 'class': 'zw-set-block' }, [
				E('h3', { 'class': 'zw-set-block-title' }, ['壁纸遮罩与景深调节']),
				E('div', { 'class': 'zw-sliders' }, [
					E('div', { 'class': 'zw-slider-box' }, [
						E('div', { 'class': 'zw-slider-top' }, [
							E('span', {}, ['遮罩浓度']),
							E('span', { 'class': 'zw-slider-val', 'id': 'zw-overlay-val' }, [Math.round(parseFloat(cfg.overlay) * 100) + '%'])
						]),
						E('input', {
							'type': 'range',
							'id': 'zw-overlay-range',
							'min': '0',
							'max': '0.85',
							'step': '0.02',
							'value': String(cfg.overlay),
							'input': function (ev) {
								const v = parseFloat(ev.target.value).toFixed(2);
								self.state.config.overlay = v;
								const lbl = document.getElementById('zw-overlay-val');
								if (lbl) lbl.textContent = Math.round(parseFloat(v) * 100) + '%';
								if (window.zwWpUtil) window.zwWpUtil.setDepth(v, null);
								self.syncPreviewMeta();
							}
						})
					]),
					E('div', { 'class': 'zw-slider-box' }, [
						E('div', { 'class': 'zw-slider-top' }, [
							E('span', {}, ['背景模糊半径']),
							E('span', { 'class': 'zw-slider-val', 'id': 'zw-blur-val' }, [cfg.blur + ' px'])
						]),
						E('input', {
							'type': 'range',
							'id': 'zw-blur-range',
							'min': '0',
							'max': '32',
							'step': '1',
							'value': String(cfg.blur),
							'input': function (ev) {
								const v = String(parseInt(ev.target.value, 10) || 0);
								self.state.config.blur = v;
								const lbl = document.getElementById('zw-blur-val');
								if (lbl) lbl.textContent = v + ' px';
								if (window.zwWpUtil) window.zwWpUtil.setDepth(null, v);
								self.syncPreviewMeta();
							}
						})
					])
				])
			]),

			/* Footer Actions */
			E('div', { 'class': 'zw-set-footer' }, [
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button cbi-button-reset',
					'click': ui.createHandlerFn(self, 'handleResetDefaults')
				}, ['恢复默认设置']),
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button cbi-button-apply',
					'id': 'zw-save-btn',
					'click': ui.createHandlerFn(self, 'handleSaveConfig')
				}, ['保存并应用'])
			])
		]);

		return root;
	},

	setStatus: function (text, kind) {
		const el = document.getElementById('zw-set-status');
		if (!el) return;
		el.textContent = text || '';
		el.className = 'zw-set-status' + (kind ? ' is-' + kind : '');
	},

	formatPreviewMeta: function () {
		const cfg = this.state.config;
		const modeObj = MODES.find(function (m) { return m.id === cfg.mode; }) || MODES[0];
		const accObj = ACCENTS.find(function (a) { return a.id === cfg.accent; }) || ACCENTS[0];
		const denLabel = cfg.density === 'compact' ? '紧凑' : '舒适';
		const motLabel = cfg.aurora_motion === false ? '静态极光' : '极光微呼吸';
		return [
			modeObj.label,
			accObj.name,
			denLabel,
			motLabel,
			'遮罩 ' + Math.round(parseFloat(cfg.overlay) * 100) + '%',
			'模糊 ' + cfg.blur + 'px'
		].join(' · ');
	},

	syncPreviewMeta: function () {
		const el = document.getElementById('zw-preview-meta');
		if (el) el.textContent = this.formatPreviewMeta();
	},

	pickMode: function (mode) {
		this.state.config.mode = mode;
		document.querySelectorAll('#zw-mode-seg .zw-seg-btn').forEach(function (b) {
			b.classList.toggle('is-active', b.getAttribute('data-mode') === mode);
		});
		applyLiveMode(mode);
		this.syncPreviewMeta();
	},

	pickAccent: function (accent) {
		this.state.config.accent = accent;
		document.querySelectorAll('#zw-swatch-grid .zw-swatch-card').forEach(function (c) {
			c.classList.toggle('is-active', c.getAttribute('data-accent') === accent);
		});
		if (window.zwTheme && window.zwTheme.setAccent)
			window.zwTheme.setAccent(accent, false);
		else
			document.documentElement.setAttribute('data-accent', accent);
		this.syncPreviewMeta();
	},

	pickDensity: function (density) {
		const next = density === 'compact' ? 'compact' : 'comfortable';
		this.state.config.density = next;
		document.querySelectorAll('#zw-density-seg .zw-seg-btn').forEach(function (b) {
			b.classList.toggle('is-active', b.getAttribute('data-density') === next);
		});
		if (window.zwTheme && window.zwTheme.setDensity)
			window.zwTheme.setDensity(next, false);
		else if (next === 'compact')
			document.documentElement.setAttribute('data-density', 'compact');
		else
			document.documentElement.removeAttribute('data-density');
		this.syncPreviewMeta();
	},

	toggleMotion: function (enabled) {
		this.state.config.aurora_motion = !!enabled;
		if (window.zwTheme && window.zwTheme.setAuroraMotion)
			window.zwTheme.setAuroraMotion(!!enabled, false);
		else if (enabled)
			document.documentElement.removeAttribute('data-aurora-motion');
		else
			document.documentElement.setAttribute('data-aurora-motion', 'off');
		this.syncPreviewMeta();
	},

	switchTarget: function (target) {
		this.state.target = target;
		document.querySelectorAll('#zw-target-seg .zw-seg-btn').forEach(function (b) {
			b.classList.toggle('is-active', b.getAttribute('data-target') === target);
		});
		const urlInp = document.getElementById('zw-wp-url-input');
		if (urlInp)
			urlInp.value = (target === 'mobile' ? this.state.config.mobile_url : this.state.config.pc_url) || '';
		this.redrawGrid();
	},

	buildGridNodes: function () {
		const self = this;
		const cfg = this.state.config;
		const target = this.state.target;
		const activeFile = (target === 'mobile') ? cfg.mobile_wallpaper : cfg.pc_wallpaper;
		const activeUrl = (target === 'mobile') ? cfg.mobile_url : cfg.pc_url;
		const isDefaultActive = !activeFile && !activeUrl;

		const nodes = [
			E('div', {
				'class': 'zw-wp-card' + (isDefaultActive ? ' is-active' : ''),
				'click': function () { self.selectWallpaper(''); }
			}, [
				E('div', { 'class': 'zw-wp-thumb zw-wp-thumb-default' }),
				E('div', { 'class': 'zw-wp-meta' }, [
					E('span', { 'class': 'zw-wp-name' }, ['极光几何画布（内置）']),
					E('span', { 'class': 'zw-wp-badge' }, [isDefaultActive ? '使用中' : '默认'])
				])
			])
		];

		for (let i = 0; i < this.state.wallpapers.length; i++) {
			const w = this.state.wallpapers[i];
			const isActive = (activeFile === w.name);
			const badges = [];
			if (cfg.pc_wallpaper === w.name) badges.push('PC');
			if (cfg.mobile_wallpaper === w.name) badges.push('移动');

			nodes.push(E('div', {
				'class': 'zw-wp-card' + (isActive ? ' is-active' : ''),
				'click': function () { self.selectWallpaper(w.name); }
			}, [
				E('div', { 'class': 'zw-wp-thumb' }, [
					E('img', {
						'src': w.url,
						'alt': w.name,
						'loading': 'lazy',
						'decoding': 'async'
					})
				]),
				E('div', { 'class': 'zw-wp-meta' }, [
					E('span', { 'class': 'zw-wp-name', 'title': w.name + ' (' + formatBytes(w.size) + ')' }, [w.name]),
					E('span', { 'class': 'zw-wp-badge' }, [badges.length ? badges.join('+') : formatBytes(w.size)])
				]),
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button zw-wp-del',
					'click': function (ev) {
						ev.stopPropagation();
						ev.preventDefault();
						self.deleteWallpaper(w.name);
					}
				}, ['删除'])
			]));
		}

		return nodes;
	},

	redrawGrid: function () {
		const grid = document.getElementById('zw-wp-grid');
		if (!grid) return;
		grid.replaceChildren.apply(grid, this.buildGridNodes());
	},

	selectWallpaper: function (name) {
		const self = this;
		const target = this.state.target;
		this.setStatus('正在应用壁纸…', 'busy');
		return callWpSet(target, name || 'default').then(function (res) {
			if (!res || res.ok === false)
				throw new Error((res && res.error) || '应用失败');
			if (res.config) self.state.config = res.config;
			if (window.zwWpUtil) window.zwWpUtil.bumpVersion();
			const urlInp = document.getElementById('zw-wp-url-input');
			if (urlInp) urlInp.value = '';
			self.redrawGrid();
			applyLiveConfig(self.state.config);
			const msg = name ? ('已应用壁纸：' + name) : '已恢复内置极光几何画布';
			self.setStatus(msg, 'ok');
			if (window.zwToast) window.zwToast(msg, 'ok');
		}).catch(function (e) {
			self.setStatus('应用失败：' + (e && e.message || e), 'error');
		});
	},

	applyUrlInput: function () {
		const self = this;
		const urlInp = document.getElementById('zw-wp-url-input');
		const raw = urlInp ? urlInp.value.trim() : '';
		if (raw && (raw.length > 512 || !/^https?:\/\/[^\s"'<>`\\;(){}]+$/i.test(raw))) {
			this.setStatus('请输入有效且不超过 512 字符的 http:// 或 https:// 图片直链', 'error');
			return;
		}
		if (this.state.target === 'mobile') {
			this.state.config.mobile_url = raw;
			if (raw) this.state.config.mobile_wallpaper = '';
		} else {
			this.state.config.pc_url = raw;
			if (raw) this.state.config.pc_wallpaper = '';
		}
		return this.handleSaveConfig();
	},

	deleteWallpaper: function (name) {
		const self = this;
		ui.showModal('确认删除壁纸', [
			E('p', {}, ['确认永久删除本地壁纸「' + name + '」吗？此操作无法撤销。']),
			E('div', { 'class': 'right' }, [
				E('button', { 'type': 'button', 'class': 'btn', 'click': ui.hideModal }, ['取消']),
				' ',
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button-negative',
					'click': function () {
						ui.hideModal();
						self.setStatus('正在删除…', 'busy');
						callWpDelete(name).then(function (res) {
							if (!res || res.ok === false)
								throw new Error((res && res.error) || '删除失败');
							self.state.wallpapers = res.wallpapers || [];
							if (res.config) self.state.config = res.config;
							if (window.zwWpUtil) window.zwWpUtil.bumpVersion();
							self.redrawGrid();
							applyLiveConfig(self.state.config);
							self.setStatus('已删除壁纸：' + name, 'ok');
							if (window.zwToast) window.zwToast('已删除壁纸：' + name, 'warn');
						}).catch(function (e) {
							self.setStatus('删除失败：' + (e && e.message || e), 'error');
						});
					}
				}, ['确认删除'])
			])
		]);
		return Promise.resolve();
	},

	handleUpload: function (ev) {
		const self = this;
		const input = ev.target;
		const file = input.files && input.files[0];
		const btn = document.getElementById('zw-wp-upload-btn');
		const reset = function () {
			self._uploading = false;
			input.disabled = false;
			input.value = '';
			if (btn) btn.disabled = false;
		};

		if (!file) return Promise.resolve();
		if (this._uploading) {
			this.setStatus('已有壁纸正在上传，请等待完成…', 'busy');
			return Promise.resolve();
		}

		if (!VALID_EXT.test(file.name)) {
			this.setStatus('仅支持 JPG / PNG / WEBP / GIF 图片格式', 'error');
			reset();
			return Promise.resolve();
		}
		if (file.size > MAX_UPLOAD) {
			this.setStatus('单张壁纸不能超过 12 MB', 'error');
			reset();
			return Promise.resolve();
		}

		this._uploading = true;
		input.disabled = true;
		if (btn) btn.disabled = true;
		this.setStatus('正在上传并校验图片头…', 'busy');

		const safeName = safeUploadName(file.name);
		const stagePath = '/tmp/zwrt-wp-stage.bin';
		const fd = new FormData();
		fd.append('sessionid', rpc.getSessionID());
		fd.append('filename', stagePath);
		fd.append('filedata', file);

		return request.post(L.env.cgi_base + '/cgi-upload', fd, { timeout: 60000 }).then(function (res) {
			let reply = res;
			if (res && typeof res.json === 'function')
				reply = res.json();
			if (reply && reply.failure)
				throw new Error((reply.failure[1] || '上传失败') + ' (' + reply.failure[0] + ')');
			if (reply && typeof reply.result === 'number' && reply.result !== 0)
				throw new Error('上传失败 (' + reply.result + ')');
			return callWpCommit(safeName, self.state.target);
		}).then(function (commitRes) {
			if (!commitRes || commitRes.ok === false) {
				const code = (commitRes && commitRes.error) || 'commit_failed';
				const msgMap = {
					invalid_image_magic: '图片格式校验失败（文件内容与扩展名不匹配）',
					file_too_large: '文件超过 12 MB 上限',
					invalid_stage_type: '暂存文件类型非法',
					invalid_name: '壁纸文件名非法'
				};
				throw new Error(msgMap[code] || code);
			}
			self.state.wallpapers = commitRes.wallpapers || [];
			if (commitRes.config) self.state.config = commitRes.config;
			if (window.zwWpUtil) window.zwWpUtil.bumpVersion();
			const urlInp = document.getElementById('zw-wp-url-input');
			if (urlInp) urlInp.value = '';
			self.redrawGrid();
			applyLiveConfig(self.state.config);
			const msg = '已上传并应用壁纸：' + (commitRes.name || safeName);
			self.setStatus(msg, 'ok');
			if (window.zwToast) window.zwToast(msg, 'ok');
		}).catch(function (e) {
			self.setStatus('上传失败：' + (e && e.message || e), 'error');
		}).then(reset, reset);
	},

	handleSaveConfig: function () {
		const self = this;
		const cfg = this.state.config;
		this.setStatus('正在保存配置…', 'busy');

		return callSave(
			cfg.mode,
			cfg.accent,
			cfg.wallpaper_enabled ? '1' : '0',
			String(cfg.overlay),
			String(cfg.blur),
			cfg.pc_url || '',
			cfg.mobile_url || '',
			cfg.pc_wallpaper || '',
			cfg.mobile_wallpaper || '',
			cfg.density || 'comfortable',
			cfg.aurora_motion === false ? '0' : '1'
		).then(function (res) {
			if (!res || res.ok === false)
				throw new Error((res && res.error) || '保存失败');
			if (res.config) self.state.config = res.config;
			try {
				localStorage.setItem('zw-theme', self.state.config.mode);
				localStorage.setItem('zw-accent', self.state.config.accent);
				localStorage.setItem('zw-density', self.state.config.density || 'comfortable');
				localStorage.setItem('zw-aurora-motion', self.state.config.aurora_motion === false ? 'off' : 'on');
			} catch (e) {}
			if (window.zwrtConfig) {
				window.zwrtConfig.mode = self.state.config.mode;
				window.zwrtConfig.accent = self.state.config.accent;
				window.zwrtConfig.density = self.state.config.density || 'comfortable';
				window.zwrtConfig.aurora_motion = self.state.config.aurora_motion !== false;
				window.zwrtConfig.wallpaper_enabled = self.state.config.wallpaper_enabled !== false;
				window.zwrtConfig.overlay = self.state.config.overlay;
				window.zwrtConfig.blur = self.state.config.blur;
				window.zwrtConfig.pc = self.state.config.pc_resolved || '';
				window.zwrtConfig.mobile = self.state.config.mobile_resolved || '';
			}
			self.redrawGrid();
			applyLiveConfig(self.state.config);
			self.syncPreviewMeta();
			self.setStatus('主题设置已保存并生效', 'ok');
			if (window.zwToast) window.zwToast('ZWRT 主题设置已保存并生效', 'ok');
		}).catch(function (e) {
			self.setStatus('保存失败：' + (e && e.message || e), 'error');
		});
	},

	handleResetDefaults: function () {
		this.state.config.mode = 'system';
		this.state.config.accent = 'blue';
		this.state.config.density = 'comfortable';
		this.state.config.aurora_motion = true;
		this.state.config.wallpaper_enabled = true;
		this.state.config.overlay = '0.30';
		this.state.config.blur = '14';
		this.state.config.pc_wallpaper = '';
		this.state.config.pc_url = '';
		this.state.config.mobile_wallpaper = '';
		this.state.config.mobile_url = '';

		this.pickMode('system');
		this.pickAccent('blue');
		this.pickDensity('comfortable');
		this.toggleMotion(true);
		const motCb = document.getElementById('zw-motion-toggle');
		if (motCb) motCb.checked = true;
		const urlInp = document.getElementById('zw-wp-url-input');
		if (urlInp) urlInp.value = '';
		const ovRange = document.getElementById('zw-overlay-range');
		const ovLbl = document.getElementById('zw-overlay-val');
		if (ovRange) ovRange.value = '0.30';
		if (ovLbl) ovLbl.textContent = '30%';
		const blRange = document.getElementById('zw-blur-range');
		const blLbl = document.getElementById('zw-blur-val');
		if (blRange) blRange.value = '14';
		if (blLbl) blLbl.textContent = '14 px';
		this.syncPreviewMeta();

		return this.handleSaveConfig();
	}
});
