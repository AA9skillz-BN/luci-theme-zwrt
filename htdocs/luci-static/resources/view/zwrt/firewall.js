/* SPDX-License-Identifier: MIT */
/* ZWRT Firewall Security Overview — Read-only fw4 Posture, Exposures & Zone Topology */

'use strict';
'require view';
'require uci';
'require rpc';
'require dom';
'require zwrt-theme.fw-audit as fwAudit';

const callNetworkDump = rpc.declare({
	object: 'network.interface',
	method: 'dump',
	expect: { interface: [] }
});

const ICONS = {
	shieldOk: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
	shieldWarn: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>',
	alert: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
	globe: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14.5 14.5 0 0 0 0 18M12 3a14.5 14.5 0 0 1 0 18"/></svg>',
	router: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="14" width="20" height="6" rx="2"/><path d="M6 17h.01M10 17h.01"/><path d="M15 10a4 4 0 0 1 4 4"/><path d="M15 6a8 8 0 0 1 8 8"/></svg>',
	arrow: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
	flow: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="14" width="6" height="6" rx="1.5"/><path d="M9 7h4a2 2 0 0 1 2 2v5"/></svg>',
	refresh: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>'
};

function svgEl(markup, cls) {
	const span = E('span', { 'class': cls || 'zw-fw-ico', 'aria-hidden': 'true' });
	span.innerHTML = markup;
	return span;
}

function fwTabUrl(tab) {
	const map = {
		zones: 'admin/network/firewall/zones',
		forwards: 'admin/network/firewall/forwards',
		rules: 'admin/network/firewall/rules',
		snats: 'admin/network/firewall/snats',
		custom: 'admin/network/firewall/custom',
		nftables: 'admin/status/nftables'
	};
	return L.url(map[tab] || 'admin/network/firewall/zones');
}

function policyBadgeClass(policy, isDangerWhenAccept) {
	if (policy === 'ACCEPT')
		return isDangerWhenAccept ? 'is-danger' : 'is-ok';
	if (policy === 'DROP')
		return 'is-muted';
	return 'is-warn';
}

function policyLabel(policy) {
	if (policy === 'ACCEPT') return '接受 ACCEPT';
	if (policy === 'DROP') return '丢弃 DROP';
	return '拒绝 REJECT';
}

function offloadLabel(mode) {
	if (mode === 'hw') return '硬件 Flow Offloading';
	if (mode === 'sw') return '软件 Flow Offloading';
	return '未启用 Flow Offloading';
}

const FW_CACHE_KEY = 'zw-fw-overview-v1';
const FW_CACHE_TTL_MS = 120000;

function safeSessionStorage() {
	try {
		return (typeof sessionStorage !== 'undefined') ? sessionStorage : null;
	} catch (e) {
		return null;
	}
}

function readFwCache() {
	const s = safeSessionStorage();
	if (!s)
		return null;
	try {
		const raw = s.getItem(FW_CACHE_KEY);
		if (!raw) return null;
		const obj = JSON.parse(raw);
		if (!obj || !obj.ts || (Date.now() - obj.ts) > FW_CACHE_TTL_MS || !Array.isArray(obj.sections))
			return null;
		return obj;
	} catch (e) {
		return null;
	}
}

function writeFwCache(sections, ifaces) {
	const s = safeSessionStorage();
	if (!s || !Array.isArray(sections))
		return;
	try {
		s.setItem(FW_CACHE_KEY, JSON.stringify({
			ts: Date.now(),
			sections: sections,
			ifaces: Array.isArray(ifaces) ? ifaces : []
		}));
	} catch (e) {}
}

return view.extend({
	readFwCache: readFwCache,
	writeFwCache: writeFwCache,

	fetchLive: function () {
		return Promise.all([
			uci.load('firewall').then(function () {
				return { ok: true, sections: uci.sections('firewall') };
			}).catch(function (err) {
				return { ok: false, sections: [], error: (err && err.message) ? err.message : String(err || 'UCI load failed') };
			}),
			L.resolveDefault(callNetworkDump(), [])
		]).then(function (res) {
			if (res[0].ok)
				writeFwCache(res[0].sections, res[1]);
			return [res[0].sections, res[1], false, res[0].ok ? null : res[0].error];
		});
	},

	load: function () {
		const cached = readFwCache();
		if (cached)
			return Promise.resolve([cached.sections, cached.ifaces || [], true, null]);
		return this.fetchLive();
	},

	renderKpis: function (report) {
		const s = report.summary;
		let healthTitle = '防护良好';
		let healthSub = '未发现公网高危暴露项';
		let healthCls = 'is-ok';
		if (s.health === 'danger') {
			healthTitle = s.criticalCount + ' 项高危风险';
			healthSub = s.warningCount > 0 ? ('另含 ' + s.warningCount + ' 项安全提醒') : '建议立即核查下方告警';
			healthCls = 'is-danger';
		} else if (s.health === 'warn') {
			healthTitle = s.warningCount + ' 项安全提醒';
			healthSub = '无严重漏洞，建议按需收紧策略';
			healthCls = 'is-warn';
		}

		const openTotal = s.openRouterCount + s.forwardCount;
		const inactiveTotal = s.ignoredCount + s.disabledCount;

		return E('div', { 'class': 'zw-fw-kpi-grid' }, [
			E('div', { 'class': 'zw-fw-kpi ' + healthCls, 'data-zw-tilt': 'subtle' }, [
				E('div', { 'class': 'zw-fw-kpi-top' }, [
					E('span', { 'class': 'zw-fw-kpi-label' }, ['安全态势']),
					svgEl(s.health === 'safe' ? ICONS.shieldOk : ICONS.shieldWarn, 'zw-fw-kpi-ico')
				]),
				E('div', { 'class': 'zw-fw-kpi-val' }, [healthTitle]),
				E('div', { 'class': 'zw-fw-kpi-sub' }, [healthSub])
			]),
			E('div', { 'class': 'zw-fw-kpi', 'data-zw-tilt': 'subtle' }, [
				E('div', { 'class': 'zw-fw-kpi-top' }, [
					E('span', { 'class': 'zw-fw-kpi-label' }, ['公网暴露入口']),
					svgEl(ICONS.globe, 'zw-fw-kpi-ico')
				]),
				E('div', { 'class': 'zw-fw-kpi-val' }, [String(openTotal)]),
				E('div', { 'class': 'zw-fw-kpi-sub' }, [
					'本机放行 ' + s.openRouterCount + ' · 端口转发 ' + s.forwardCount
				])
			]),
			E('div', { 'class': 'zw-fw-kpi', 'data-zw-tilt': 'subtle' }, [
				E('div', { 'class': 'zw-fw-kpi-top' }, [
					E('span', { 'class': 'zw-fw-kpi-label' }, ['防火墙区域']),
					svgEl(ICONS.router, 'zw-fw-kpi-ico')
				]),
				E('div', { 'class': 'zw-fw-kpi-val' }, [String(s.zoneCount)]),
				E('div', { 'class': 'zw-fw-kpi-sub' }, [
					'外网区域 ' + s.internetZoneCount + (s.unzonedUplinkCount > 0 ? (' · 未绑定外网 ' + s.unzonedUplinkCount) : ' · 外网均已归区')
				])
			]),
			E('div', { 'class': 'zw-fw-kpi', 'data-zw-tilt': 'subtle' }, [
				E('div', { 'class': 'zw-fw-kpi-top' }, [
					E('span', { 'class': 'zw-fw-kpi-label' }, ['引擎与规则状态']),
					svgEl(ICONS.flow, 'zw-fw-kpi-ico')
				]),
				E('div', { 'class': 'zw-fw-kpi-val zw-fw-kpi-val-sm' }, [
					s.flowOffload === 'hw' ? '硬件加速' : (s.flowOffload === 'sw' ? '软件加速' : '标准转发')
				]),
				E('div', { 'class': 'zw-fw-kpi-sub' }, [
					(s.synFlood ? 'SYN 防护已开' : 'SYN 防护未开') +
					(inactiveTotal > 0 ? (' · 异常/停用 ' + inactiveTotal) : ' · 规则均有效')
				])
			])
		]);
	},

	renderAlerts: function (report) {
		if (!report.alerts.length) {
			return E('div', { 'class': 'zw-fw-banner is-ok' }, [
				svgEl(ICONS.shieldOk, 'zw-fw-banner-ico'),
				E('div', { 'class': 'zw-fw-banner-body' }, [
					E('div', { 'class': 'zw-fw-banner-title' }, ['公网边界策略健康，未检测到高危暴露']),
					E('div', { 'class': 'zw-fw-banner-desc' }, [
						'所有活跃外网接口均已归属防火墙区域，管理端口（SSH / Telnet / LuCI Web / SMB）未对公网开放。'
					])
				])
			]);
		}

		return E('div', { 'class': 'zw-fw-alerts' }, report.alerts.map(function (al) {
			const isCrit = (al.severity === 'critical');
			return E('div', { 'class': 'zw-fw-banner ' + (isCrit ? 'is-danger' : 'is-warn') }, [
				svgEl(ICONS.alert, 'zw-fw-banner-ico'),
				E('div', { 'class': 'zw-fw-banner-body' }, [
					E('div', { 'class': 'zw-fw-banner-head' }, [
						E('span', { 'class': 'zw-fw-pill ' + (isCrit ? 'is-danger' : 'is-warn') }, [isCrit ? '高危' : '提醒']),
						E('span', { 'class': 'zw-fw-banner-title' }, [al.title])
					]),
					E('div', { 'class': 'zw-fw-banner-desc' }, [al.detail])
				]),
				E('a', { 'class': 'btn zw-fw-banner-act', 'href': fwTabUrl(al.tab) }, ['前往处理'])
			]);
		}));
	},

	renderExposures: function (report) {
		const exp = report.exposures;

		const routerBody = exp.toRouter.length
			? E('div', { 'class': 'zw-fw-list' }, exp.toRouter.map(function (r) {
				const hasRisk = r.sensitive && r.sensitive.length > 0;
				return E('div', { 'class': 'zw-fw-item' + (hasRisk ? ' is-risk' : '') }, [
					E('div', { 'class': 'zw-fw-item-main' }, [
						E('div', { 'class': 'zw-fw-item-title' }, [
							E('span', {}, [r.name]),
							hasRisk ? E('span', { 'class': 'zw-fw-pill is-danger' }, ['敏感端口']) : ''
						]),
						E('div', { 'class': 'zw-fw-item-meta' }, [
							E('span', { 'class': 'zw-fw-chip' }, ['来源: ' + r.src]),
							E('span', { 'class': 'zw-fw-chip is-mono' }, [r.portLabel]),
							r.srcIp ? E('span', { 'class': 'zw-fw-chip is-mono' }, ['源 IP: ' + r.srcIp]) : ''
						])
					]),
					E('a', { 'class': 'zw-fw-edit-link', 'href': fwTabUrl('rules') }, ['编辑'])
				]);
			}))
			: E('div', { 'class': 'zw-fw-empty' }, ['未向公网开放任何自定义本机端口。']);

		const standardDrawer = exp.standardRules.length
			? E('details', { 'class': 'zw-fw-details' }, [
				E('summary', {}, [
					'基础系统放行规则（ICMP / DHCP / IPsec）',
					E('span', { 'class': 'zw-fw-count' }, [String(exp.standardRules.length)])
				]),
				E('div', { 'class': 'zw-fw-list is-compact' }, exp.standardRules.map(function (r) {
					return E('div', { 'class': 'zw-fw-item' }, [
						E('div', { 'class': 'zw-fw-item-main' }, [
							E('div', { 'class': 'zw-fw-item-title' }, [r.name]),
							E('div', { 'class': 'zw-fw-item-meta' }, [
								E('span', { 'class': 'zw-fw-chip' }, [r.src]),
								E('span', { 'class': 'zw-fw-chip is-mono' }, [r.portLabel])
							])
						]),
						E('a', { 'class': 'zw-fw-edit-link', 'href': fwTabUrl('rules') }, ['查看'])
					]);
				}))
			])
			: '';

		const fwdBody = exp.forwards.length
			? E('div', { 'class': 'zw-fw-list' }, exp.forwards.map(function (f) {
				const hasRisk = f.sensitive && f.sensitive.length > 0;
				return E('div', { 'class': 'zw-fw-item' + (hasRisk ? ' is-risk' : '') }, [
					E('div', { 'class': 'zw-fw-item-main' }, [
						E('div', { 'class': 'zw-fw-item-title' }, [
							E('span', {}, [f.name]),
							hasRisk ? E('span', { 'class': 'zw-fw-pill is-warn' }, ['敏感映射']) : ''
						]),
						E('div', { 'class': 'zw-fw-item-meta' }, [
							E('span', { 'class': 'zw-fw-chip is-mono' }, [f.src + ' ' + f.protos.join('/').toUpperCase() + ':' + f.extPort]),
							svgEl(ICONS.arrow, 'zw-fw-arrow'),
							E('span', { 'class': 'zw-fw-chip is-mono is-accent' }, [f.destIp + ':' + f.destPort]),
							f.dest ? E('span', { 'class': 'zw-fw-chip' }, [f.dest]) : '',
							f.reflection ? E('span', { 'class': 'zw-fw-chip is-subtle' }, ['NAT 回流']) : ''
						])
					]),
					E('a', { 'class': 'zw-fw-edit-link', 'href': fwTabUrl('forwards') }, ['编辑'])
				]);
			}))
			: E('div', { 'class': 'zw-fw-empty' }, ['未配置公网到内网的端口转发（DNAT）规则。']);

		const notes = [
			'本视图基于 UCI 防火墙配置实时审计。UPnP 动态映射、容器网桥（Docker）或透明代理内核规则（如 sing-box / Open-Box）将在运行态直接注入 nftables。'
		];
		if (exp.customIncludes.length > 0) {
			notes.push('已启用自定义包含文件：' + exp.customIncludes.map(function (c) { return c.path; }).join('、') + '。');
		}

		return E('section', { 'class': 'zw-fw-card' }, [
			E('div', { 'class': 'zw-fw-card-head' }, [
				E('div', {}, [
					E('h3', { 'class': 'zw-fw-card-title' }, ['公网开放清单']),
					E('p', { 'class': 'zw-fw-card-desc' }, ['区分「开放给路由器本机」与「转发到内网主机」的公网入站入口'])
				]),
				E('div', { 'class': 'zw-fw-card-actions' }, [
					E('a', { 'class': 'btn', 'href': fwTabUrl('rules') }, ['通信规则']),
					E('a', { 'class': 'btn', 'href': fwTabUrl('forwards') }, ['端口转发'])
				])
			]),
			E('div', { 'class': 'zw-fw-split' }, [
				E('div', { 'class': 'zw-fw-subpanel' }, [
					E('div', { 'class': 'zw-fw-subhead' }, [
						E('span', {}, ['开放到路由器本机']),
						E('span', { 'class': 'zw-fw-count' }, [String(exp.toRouter.length)])
					]),
					routerBody,
					standardDrawer
				]),
				E('div', { 'class': 'zw-fw-subpanel' }, [
					E('div', { 'class': 'zw-fw-subhead' }, [
						E('span', {}, ['端口转发到内网主机']),
						E('span', { 'class': 'zw-fw-count' }, [String(exp.forwards.length)])
					]),
					fwdBody
				])
			]),
			E('div', { 'class': 'zw-fw-footnote' }, [
				E('span', {}, [notes.join(' ')]),
				E('a', { 'href': fwTabUrl('nftables'), 'class': 'zw-fw-inline-link' }, ['查看实时 nftables 流向图 →'])
			])
		]);
	},

	renderZones: function (report) {
		const cards = report.zones.map(function (z) {
			const fwdChips = z.forwardTo.length
				? z.forwardTo.map(function (destName) {
					return E('span', { 'class': 'zw-fw-fwd-chip' }, [destName]);
				})
				: [E('span', { 'class': 'zw-fw-muted' }, ['无出向跨区转发'])];

			const netChips = z.networks.length
				? z.networks.map(function (n) {
					const ipPreview = n.ips.length ? (' · ' + n.ips[0]) : '';
					const devLabel = n.device ? (' (' + n.device + ')') : '';
					return E('span', {
						'class': 'zw-fw-net-chip ' + (n.up ? 'is-up' : 'is-down'),
						'title': n.name + devLabel + (n.ips.length ? ' — ' + n.ips.join(', ') : '')
					}, [
						E('i', { 'class': 'zw-fw-dot' }),
						E('span', { 'class': 'zw-fw-net-name' }, [n.name]),
						n.device ? E('span', { 'class': 'zw-fw-net-dev' }, [n.device]) : '',
						ipPreview ? E('span', { 'class': 'zw-fw-net-ip' }, [ipPreview]) : ''
					]);
				})
				: (z.devices.length
					? z.devices.map(function (d) {
						return E('span', { 'class': 'zw-fw-net-chip is-up' }, [
							E('i', { 'class': 'zw-fw-dot' }),
							E('span', { 'class': 'zw-fw-net-name' }, ['设备 ' + d])
						]);
					})
					: [E('span', { 'class': 'zw-fw-muted' }, ['未绑定接口'])]);

			return E('div', {
				'class': 'zw-fw-zone-card',
				'style': '--zw-zone-rgb: ' + z.colorRgb
			}, [
				E('div', { 'class': 'zw-fw-zone-head' }, [
					E('div', { 'class': 'zw-fw-zone-title-wrap' }, [
						E('span', { 'class': 'zw-fw-zone-dot' }),
						E('strong', { 'class': 'zw-fw-zone-name' }, [z.name]),
						z.isInternet ? E('span', { 'class': 'zw-fw-pill is-danger' }, ['外网']) : '',
						z.masq ? E('span', { 'class': 'zw-fw-pill is-info' }, ['NAT 伪装']) : '',
						z.mtuFix ? E('span', { 'class': 'zw-fw-pill is-muted' }, ['MSS 钳制']) : ''
					]),
					E('a', { 'class': 'zw-fw-edit-link', 'href': fwTabUrl('zones') }, ['编辑'])
				]),
				E('div', { 'class': 'zw-fw-policies' }, [
					E('div', { 'class': 'zw-fw-pol' }, [
						E('span', { 'class': 'zw-fw-pol-k' }, ['入站']),
						E('span', { 'class': 'zw-fw-pill ' + policyBadgeClass(z.input, z.isInternet) }, [z.input])
					]),
					E('div', { 'class': 'zw-fw-pol' }, [
						E('span', { 'class': 'zw-fw-pol-k' }, ['出站']),
						E('span', { 'class': 'zw-fw-pill ' + policyBadgeClass(z.output, false) }, [z.output])
					]),
					E('div', { 'class': 'zw-fw-pol' }, [
						E('span', { 'class': 'zw-fw-pol-k' }, ['转发']),
						E('span', { 'class': 'zw-fw-pill ' + policyBadgeClass(z.forward, z.isInternet) }, [z.forward])
					])
				]),
				E('div', { 'class': 'zw-fw-zone-row' }, [
					E('span', { 'class': 'zw-fw-zone-row-lbl' }, ['转发可达']),
					E('div', { 'class': 'zw-fw-zone-row-val' }, [
						z.forwardTo.length ? svgEl(ICONS.arrow, 'zw-fw-arrow') : ''
					].concat(fwdChips))
				]),
				E('div', { 'class': 'zw-fw-zone-row' }, [
					E('span', { 'class': 'zw-fw-zone-row-lbl' }, ['涵盖接口']),
					E('div', { 'class': 'zw-fw-zone-row-val' }, netChips)
				])
			]);
		});

		if (report.unzonedUplinks.length > 0) {
			cards.push(E('div', { 'class': 'zw-fw-zone-card is-unzoned' }, [
				E('div', { 'class': 'zw-fw-zone-head' }, [
					E('div', { 'class': 'zw-fw-zone-title-wrap' }, [
						E('strong', { 'class': 'zw-fw-zone-name' }, ['未归区外网接口']),
						E('span', { 'class': 'zw-fw-pill is-danger' }, ['高危'])
					]),
					E('a', { 'class': 'zw-fw-edit-link', 'href': fwTabUrl('zones') }, ['绑定区域'])
				]),
				E('p', { 'class': 'zw-fw-unzoned-desc' }, [
					'以下活跃外网接口未加入任何防火墙区域，将回退至全局默认策略（入站 ' + report.defaults.input + ' / 转发 ' + report.defaults.forward + '）：'
				]),
				E('div', { 'class': 'zw-fw-zone-row-val' }, report.unzonedUplinks.map(function (u) {
					return E('span', { 'class': 'zw-fw-net-chip is-risk' }, [
						E('i', { 'class': 'zw-fw-dot' }),
						E('span', { 'class': 'zw-fw-net-name' }, [u.name]),
						u.device ? E('span', { 'class': 'zw-fw-net-dev' }, [u.device]) : ''
					]);
				}))
			]));
		}

		return E('section', { 'class': 'zw-fw-card' }, [
			E('div', { 'class': 'zw-fw-card-head' }, [
				E('div', {}, [
					E('h3', { 'class': 'zw-fw-card-title' }, ['区域策略与可达性拓扑']),
					E('p', { 'class': 'zw-fw-card-desc' }, [
						'全局默认：入站 ' + policyLabel(report.defaults.input) +
						' · 出站 ' + policyLabel(report.defaults.output) +
						' · 转发 ' + policyLabel(report.defaults.forward) +
						' · ' + offloadLabel(report.defaults.flowOffload)
					])
				]),
				E('div', { 'class': 'zw-fw-card-actions' }, [
					E('a', { 'class': 'btn', 'href': fwTabUrl('zones') }, ['管理区域'])
				])
			]),
			E('div', { 'class': 'zw-fw-zone-grid' }, cards)
		]);
	},

	renderInactive: function (report) {
		const ignored = report.inactive.ignored;
		const disabled = report.inactive.disabled;
		if (!ignored.length && !disabled.length)
			return '';

		const rows = [];
		for (let i = 0; i < ignored.length; i++) {
			const it = ignored[i];
			rows.push(E('div', { 'class': 'zw-fw-item is-risk' }, [
				E('div', { 'class': 'zw-fw-item-main' }, [
					E('div', { 'class': 'zw-fw-item-title' }, [
						E('span', { 'class': 'zw-fw-pill is-danger' }, ['配置异常']),
						E('span', { 'class': 'zw-fw-chip' }, [it.kindLabel]),
						E('span', {}, [it.name])
					]),
					E('div', { 'class': 'zw-fw-item-desc' }, [it.reason])
				]),
				E('a', { 'class': 'zw-fw-edit-link', 'href': fwTabUrl(it.tab) }, ['修复'])
			]));
		}
		for (let i = 0; i < disabled.length; i++) {
			const it = disabled[i];
			rows.push(E('div', { 'class': 'zw-fw-item' }, [
				E('div', { 'class': 'zw-fw-item-main' }, [
					E('div', { 'class': 'zw-fw-item-title' }, [
						E('span', { 'class': 'zw-fw-pill is-muted' }, ['已停用']),
						E('span', { 'class': 'zw-fw-chip' }, [it.kindLabel]),
						E('span', {}, [it.name])
					]),
					it.detail ? E('div', { 'class': 'zw-fw-item-desc is-mono' }, [it.detail]) : ''
				]),
				E('a', { 'class': 'zw-fw-edit-link', 'href': fwTabUrl(it.tab) }, ['查看'])
			]));
		}

		const details = E('details', {
			'class': 'zw-fw-card zw-fw-inactive-card',
			'open': ignored.length > 0 ? '' : null
		}, [
			E('summary', { 'class': 'zw-fw-inactive-summary' }, [
				E('div', { 'class': 'zw-fw-inactive-title' }, [
					E('span', {}, ['未生效与已停用规则']),
					ignored.length > 0 ? E('span', { 'class': 'zw-fw-pill is-danger' }, ['异常 ' + ignored.length]) : '',
					disabled.length > 0 ? E('span', { 'class': 'zw-fw-pill is-muted' }, ['停用 ' + disabled.length]) : ''
				]),
				E('span', { 'class': 'zw-fw-muted' }, ['点击展开 / 折叠'])
			]),
			E('div', { 'class': 'zw-fw-list' }, rows)
		]);

		return details;
	},

	buildContent: function (report, loadErr) {
		if (loadErr) {
			return E('div', { 'class': 'zw-fw-stack' }, [
				E('div', { 'class': 'zw-fw-banner is-danger', 'role': 'alert' }, [
					svgEl(ICONS.shieldWarn, 'zw-fw-banner-ico'),
					E('div', { 'class': 'zw-fw-banner-body' }, [
						E('strong', {}, ['防火墙配置加载失败']),
						E('p', {}, ['无法读取 UCI firewall 配置（' + String(loadErr) + '），请确认已登录权限或点击右上角「刷新检查」重试。'])
					])
				])
			]);
		}
		return E('div', { 'class': 'zw-fw-stack' }, [
			this.renderKpis(report),
			this.renderAlerts(report),
			this.renderExposures(report),
			this.renderZones(report),
			this.renderInactive(report)
		]);
	},

	render: function (data) {
		const self = this;
		const fromCache = !!(data && data[2]);
		const loadErr = (data && data[3]) || null;
		const report = loadErr ? null : fwAudit.analyze(data[0], data[1]);
		const bodyContainer = E('div', { 'class': 'zw-fw-body' }, [
			this.buildContent(report, loadErr)
		]);

		if (fromCache) {
			/* SWR 缓存首帧秒开后，后台无缝校验最新 UCI 与接口状态 */
			uci.unload('firewall');
			this.fetchLive().then(function (fresh) {
				if (!bodyContainer.isConnected) return;
				const err = fresh[3] || null;
				const next = err ? null : fwAudit.analyze(fresh[0], fresh[1]);
				dom.content(bodyContainer, self.buildContent(next, err));
			}).catch(function () {});
		}

		const refreshBtn = E('button', {
			'type': 'button',
			'class': 'btn zw-fw-refresh-btn',
			'click': function () {
				refreshBtn.disabled = true;
				uci.unload('firewall');
				self.fetchLive().then(function (fresh) {
					if (!bodyContainer.isConnected) return;
					const err = fresh[3] || null;
					const next = err ? null : fwAudit.analyze(fresh[0], fresh[1]);
					dom.content(bodyContainer, self.buildContent(next, err));
					if (window.zwToast)
						window.zwToast(err ? '防火墙配置加载失败' : '防火墙安全态势已刷新', err ? 'error' : 'ok');
				}).catch(function () {
					if (window.zwToast)
						window.zwToast('刷新失败，请检查网络连接', 'error');
				}).finally(function () {
					refreshBtn.disabled = false;
				});
			}
		}, [svgEl(ICONS.refresh, 'zw-fw-btn-ico'), E('span', {}, ['刷新检查'])]);

		return E('div', { 'class': 'zw-fw-page' }, [
			E('div', { 'class': 'zw-fw-hero' }, [
				E('div', { 'class': 'zw-fw-hero-text' }, [
					E('h2', {}, ['防火墙安全概览']),
					E('p', {}, ['基于 fw4 配置与实时接口状态，自动梳理公网暴露端口、跨区可达性及潜在风险项。'])
				]),
				E('div', { 'class': 'zw-fw-hero-actions' }, [
					E('a', { 'class': 'btn cbi-button-action', 'href': fwTabUrl('nftables') }, [
						svgEl(ICONS.flow, 'zw-fw-btn-ico'),
						E('span', {}, ['数据包流向图'])
					]),
					refreshBtn
				])
			]),
			bodyContainer
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
