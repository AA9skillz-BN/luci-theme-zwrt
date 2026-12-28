/* SPDX-License-Identifier: MIT */
/* ZWRT nftables JSON Ruleset Model & Netfilter Pipeline Parser */

'use strict';
'require baseclass';

const HOOK_META = {
	ingress:     { id: 'ingress',     label: '网卡入口',   sub: 'ingress',     order: 10 },
	prerouting:  { id: 'prerouting',  label: '路由前',     sub: 'prerouting',  order: 20 },
	input:       { id: 'input',       label: '入站本机',   sub: 'input',       order: 30 },
	forward:     { id: 'forward',     label: '跨区转发',   sub: 'forward',     order: 40 },
	output:      { id: 'output',      label: '本机出站',   sub: 'output',      order: 50 },
	postrouting: { id: 'postrouting', label: '路由后',     sub: 'postrouting', order: 60 },
	egress:      { id: 'egress',      label: '网卡出口',   sub: 'egress',      order: 70 }
};

const KEY_LABELS = {
	'meta.iifname': '入接口',
	'meta.oifname': '出接口',
	'meta.iif': '入接口',
	'meta.oif': '出接口',
	'meta.l4proto': '协议',
	'meta.nfproto': '协议族',
	'meta.mark': '包标记',
	'meta.pkttype': '包类型',
	'meta.ibrname': '入网桥',
	'meta.obrname': '出网桥',
	'ct.state': '连接状态',
	'ct.status': '连接标记',
	'ct.mark': '连接 Mark',
	'ct.direction': '方向',
	'ip.saddr': '源 IPv4',
	'ip.daddr': '目标 IPv4',
	'ip.protocol': '协议',
	'ip.dscp': 'DSCP',
	'ip6.saddr': '源 IPv6',
	'ip6.daddr': '目标 IPv6',
	'ip6.nexthdr': '协议',
	'tcp.sport': 'TCP 源端口',
	'tcp.dport': 'TCP 端口',
	'tcp.flags': 'TCP 标志',
	'udp.sport': 'UDP 源端口',
	'udp.dport': 'UDP 端口',
	'th.sport': '源端口',
	'th.dport': '目标端口',
	'icmp.type': 'ICMP 类型',
	'icmpv6.type': 'ICMPv6 类型',
	'ether.saddr': '源 MAC',
	'ether.daddr': '目标 MAC',
	'fib.oif': '路由出接口',
	'fib.type': '地址类型'
};

function formatNumber(n) {
	const v = Number(n) || 0;
	if (v >= 1e9) return (v / 1e9).toFixed(1) + 'G';
	if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
	if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
	return String(v);
}

function formatBytes(b) {
	const v = Number(b) || 0;
	if (v >= 1073741824) return (v / 1073741824).toFixed(2) + ' GiB';
	if (v >= 1048576) return (v / 1048576).toFixed(1) + ' MiB';
	if (v >= 1024) return (v / 1024).toFixed(1) + ' KiB';
	return v + ' B';
}

function formatValue(val) {
	if (val == null) return '';
	if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean')
		return String(val);
	if (Array.isArray(val))
		return val.map(formatValue).filter(Boolean).join(', ');
	if (typeof val === 'object') {
		if (val.prefix)
			return formatValue(val.prefix.addr) + '/' + val.prefix.len;
		if (val.range && Array.isArray(val.range))
			return formatValue(val.range[0]) + '-' + formatValue(val.range[1]);
		if (val.set !== undefined) {
			const items = Array.isArray(val.set) ? val.set.map(formatValue) : [formatValue(val.set)];
			if (items.length > 4)
				return '{ ' + items.slice(0, 4).join(', ') + ' … +' + (items.length - 4) + ' }';
			return '{ ' + items.join(', ') + ' }';
		}
		if (val.concat && Array.isArray(val.concat))
			return val.concat.map(formatValue).join(' · ');
		if (val['|'] && Array.isArray(val['|']))
			return val['|'].map(formatValue).join(' | ');
		if (val['&'] && Array.isArray(val['&']))
			return val['&'].map(formatValue).join(' & ');
		if (val.meta) return 'meta.' + val.meta.key;
		if (val.payload) return val.payload.protocol + '.' + val.payload.field;
		if (val.ct) return 'ct.' + val.ct.key;
		if (val.rt) return 'rt.' + val.rt.key;
		if (val.fib) return 'fib.' + (val.fib.result || 'type');
		if (val['tcp option']) return 'tcp.' + val['tcp option'].name + '.' + val['tcp option'].field;
		if (val.elem) return formatValue(val.elem.val);
		const keys = Object.keys(val);
		if (keys.length === 1)
			return keys[0] + ' ' + formatValue(val[keys[0]]);
	}
	return '';
}

function formatLeftKey(left) {
	if (!left || typeof left !== 'object')
		return formatValue(left);
	if (left.meta && left.meta.key) {
		const k = 'meta.' + left.meta.key;
		return KEY_LABELS[k] || k;
	}
	if (left.payload && left.payload.protocol && left.payload.field) {
		const k = left.payload.protocol + '.' + left.payload.field;
		return KEY_LABELS[k] || k;
	}
	if (left.ct && left.ct.key) {
		const k = 'ct.' + left.ct.key;
		return KEY_LABELS[k] || k;
	}
	if (left.fib) {
		const k = 'fib.' + (left.fib.result || 'type');
		return KEY_LABELS[k] || ('FIB ' + (left.fib.result || ''));
	}
	if (left['tcp option']) {
		return 'TCP ' + left['tcp option'].name + (left['tcp option'].field ? ' ' + left['tcp option'].field : '');
	}
	if (left['&'] && Array.isArray(left['&'])) {
		return formatLeftKey(left['&'][0]) + ' & ' + formatValue(left['&'][1]);
	}
	if (left.concat && Array.isArray(left.concat)) {
		return left.concat.map(formatLeftKey).join(' + ');
	}
	return formatValue(left);
}

function formatOp(op) {
	if (!op || op === '==' || op === 'in') return '';
	if (op === '!=') return '≠ ';
	return op + ' ';
}

function parseRule(rawRule, namedCounters) {
	const exprs = Array.isArray(rawRule && rawRule.expr) ? rawRule.expr : [];
	const matches = [];
	const actions = [];
	let verdict = null;
	let counter = null;
	let logPrefix = '';
	let limitStr = '';

	for (let i = 0; i < exprs.length; i++) {
		const ex = exprs[i];
		if (!ex || typeof ex !== 'object') continue;

		if (ex.match) {
			const m = ex.match;
			const lhs = formatLeftKey(m.left);
			const rhs = formatValue(m.right);
			const op = formatOp(m.op);
			if (lhs || rhs)
				matches.push({ label: lhs, op: op, value: rhs, text: (lhs ? lhs + ' ' : '') + op + rhs });
			continue;
		}

		if (ex.counter !== undefined) {
			if (typeof ex.counter === 'object' && ex.counter !== null) {
				counter = {
					packets: Number(ex.counter.packets) || 0,
					bytes: Number(ex.counter.bytes) || 0
				};
			} else if (typeof ex.counter === 'string' && namedCounters[ex.counter]) {
				counter = {
					packets: Number(namedCounters[ex.counter].packets) || 0,
					bytes: Number(namedCounters[ex.counter].bytes) || 0
				};
			}
			continue;
		}

		if (ex.limit) {
			const lm = ex.limit;
			limitStr = '限速 ' + lm.rate + '/' + (lm.per || 's') + (lm.burst ? ' 突发 ' + lm.burst : '');
			matches.push({ label: '限速', op: '', value: lm.rate + '/' + (lm.per || 's'), text: limitStr });
			continue;
		}

		if (ex.log) {
			logPrefix = ex.log.prefix ? String(ex.log.prefix).trim() : 'log';
			actions.push({ kind: 'log', label: '日志 ' + logPrefix });
			continue;
		}

		if (ex.accept !== undefined) {
			verdict = { kind: 'accept', label: 'ACCEPT 放行' };
		} else if (ex.drop !== undefined) {
			verdict = { kind: 'drop', label: 'DROP 丢弃' };
		} else if (ex.reject !== undefined) {
			const rj = ex.reject || {};
			verdict = {
				kind: 'reject',
				label: 'REJECT 拒绝',
				detail: rj.type ? (rj.type + (rj.expr ? ' ' + formatValue(rj.expr) : '')) : ''
			};
		} else if (ex.return !== undefined) {
			verdict = { kind: 'return', label: 'RETURN 返回' };
		} else if (ex.continue !== undefined) {
			verdict = { kind: 'continue', label: 'CONTINUE 继续' };
		} else if (ex.notrack !== undefined) {
			verdict = { kind: 'notrack', label: 'NOTRACK 跳过追踪' };
		} else if (ex.jump && ex.jump.target) {
			verdict = { kind: 'jump', label: 'JUMP', target: String(ex.jump.target) };
		} else if (ex.goto && ex.goto.target) {
			verdict = { kind: 'goto', label: 'GOTO', target: String(ex.goto.target) };
		} else if (ex.masquerade !== undefined) {
			verdict = { kind: 'masquerade', label: 'MASQUERADE 伪装' };
		} else if (ex.dnat !== undefined) {
			const d = ex.dnat || {};
			const target = [formatValue(d.addr), d.port != null ? ':' + formatValue(d.port) : ''].join('');
			verdict = { kind: 'dnat', label: 'DNAT', detail: target };
		} else if (ex.snat !== undefined) {
			const s = ex.snat || {};
			const target = [formatValue(s.addr), s.port != null ? ':' + formatValue(s.port) : ''].join('');
			verdict = { kind: 'snat', label: 'SNAT', detail: target };
		} else if (ex.redirect !== undefined) {
			const rd = ex.redirect || {};
			verdict = { kind: 'redirect', label: 'REDIRECT', detail: rd.port != null ? ':' + formatValue(rd.port) : '本机' };
		} else if (ex.tproxy !== undefined) {
			const tp = ex.tproxy || {};
			const target = [formatValue(tp.addr), tp.port != null ? ':' + formatValue(tp.port) : ''].join('');
			verdict = { kind: 'tproxy', label: 'TPROXY', detail: target || '透明代理' };
		} else if (ex.flow && ex.flow.flowtable) {
			verdict = { kind: 'offload', label: 'FLOW OFFLOAD', detail: String(ex.flow.flowtable) };
		} else if (ex.mangle) {
			const k = formatLeftKey(ex.mangle.key);
			const v = formatValue(ex.mangle.value);
			const mangleText = (k || '字段') + ' = ' + v;
			actions.push({ kind: 'mark', label: mangleText });
			if (!verdict)
				verdict = { kind: 'mark', label: '修改', detail: mangleText };
		} else if (ex.vmap) {
			const k = formatLeftKey(ex.vmap.key);
			const v = formatValue(ex.vmap.data);
			verdict = { kind: 'other', label: 'VMAP', detail: (k ? k + ' → ' : '') + v };
		} else if (ex['ct helper']) {
			actions.push({ kind: 'other', label: 'CT Helper ' + formatValue(ex['ct helper']) });
			if (!verdict)
				verdict = { kind: 'other', label: 'CT HELPER', detail: formatValue(ex['ct helper']) };
		} else if (ex.xt) {
			const xtName = ex.xt.name || 'xt';
			actions.push({ kind: 'other', label: 'xt:' + xtName });
			if (!verdict)
				verdict = { kind: 'other', label: 'XT', detail: xtName };
		}
	}

	if (!verdict) {
		if (actions.length > 0)
			verdict = actions[actions.length - 1];
		else
			verdict = { kind: 'other', label: 'RULE' };
	}

	let comment = rawRule && rawRule.comment ? String(rawRule.comment).trim() : '';
	let commentTag = '';
	if (comment.indexOf('!fw4:') === 0) {
		commentTag = 'fw4';
		comment = comment.slice(5).trim();
	}

	const searchHaystack = [
		comment,
		commentTag,
		verdict.label || '',
		verdict.target || '',
		verdict.detail || '',
		matches.map(function (m) { return m.text; }).join(' '),
		actions.map(function (a) { return a.label; }).join(' ')
	].join(' ').toLowerCase();

	return {
		handle: rawRule && rawRule.handle != null ? rawRule.handle : null,
		comment: comment,
		commentTag: commentTag,
		matches: matches,
		actions: actions,
		verdict: verdict,
		counter: counter,
		haystack: searchHaystack
	};
}

function parseRuleset(json) {
	const items = (json && Array.isArray(json.nftables)) ? json.nftables : [];
	const tableMap = {};
	const tables = [];
	const namedCountersByTable = {};

	function ensureTable(family, name) {
		const fam = String(family || 'inet');
		const nm = String(name || 'default');
		const key = fam + ':' + nm;
		if (!tableMap[key]) {
			const tbl = {
				key: key,
				family: fam,
				name: nm,
				label: fam + ' ' + nm,
				baseChains: [],
				regularChains: {},
				chainOrder: [],
				flowtables: [],
				sets: [],
				totalRules: 0
			};
			tableMap[key] = tbl;
			tables.push(tbl);
			namedCountersByTable[key] = {};
		}
		return tableMap[key];
	}

	// Pass 1: tables, named counters, flowtables, sets, chains
	const chainLookup = {};
	for (let i = 0; i < items.length; i++) {
		const it = items[i];
		if (!it || typeof it !== 'object') continue;

		if (it.table) {
			ensureTable(it.table.family, it.table.name);
		} else if (it.counter) {
			const tbl = ensureTable(it.counter.family, it.counter.table);
			namedCountersByTable[tbl.key][it.counter.name] = it.counter;
		} else if (it.flowtable) {
			const tbl = ensureTable(it.flowtable.family, it.flowtable.table);
			tbl.flowtables.push({
				name: String(it.flowtable.name || ''),
				hook: String(it.flowtable.hook || ''),
				prio: it.flowtable.prio != null ? Number(it.flowtable.prio) : 0,
				devs: Array.isArray(it.flowtable.dev)
					? it.flowtable.dev.slice()
					: (it.flowtable.dev ? [String(it.flowtable.dev)] : []),
				flags: Array.isArray(it.flowtable.flags) ? it.flowtable.flags.slice() : []
			});
		} else if (it.set) {
			const tbl = ensureTable(it.set.family, it.set.table);
			tbl.sets.push({
				name: String(it.set.name || ''),
				type: formatValue(it.set.type),
				count: Array.isArray(it.set.elem) ? it.set.elem.length : 0
			});
		} else if (it.chain) {
			const c = it.chain;
			const tbl = ensureTable(c.family, c.table);
			const chainObj = {
				tableKey: tbl.key,
				family: tbl.family,
				table: tbl.name,
				name: String(c.name || ''),
				type: c.type ? String(c.type) : '',
				hook: c.hook ? String(c.hook).toLowerCase() : '',
				prio: c.prio != null ? Number(c.prio) : 0,
				policy: c.policy ? String(c.policy).toLowerCase() : '',
				isBase: !!c.hook,
				rules: []
			};
			const cKey = tbl.key + ':' + chainObj.name;
			chainLookup[cKey] = chainObj;
			tbl.chainOrder.push(chainObj.name);
			if (chainObj.isBase)
				tbl.baseChains.push(chainObj);
			else
				tbl.regularChains[chainObj.name] = chainObj;
		}
	}

	// Pass 2: rules
	for (let i = 0; i < items.length; i++) {
		const it = items[i];
		if (!it || !it.rule) continue;
		const r = it.rule;
		const tbl = ensureTable(r.family, r.table);
		const cKey = tbl.key + ':' + r.chain;
		let chainObj = chainLookup[cKey];
		if (!chainObj) {
			chainObj = {
				tableKey: tbl.key,
				family: tbl.family,
				table: tbl.name,
				name: String(r.chain || ''),
				type: '',
				hook: '',
				prio: 0,
				policy: '',
				isBase: false,
				rules: []
			};
			chainLookup[cKey] = chainObj;
			tbl.regularChains[chainObj.name] = chainObj;
		}
		const parsed = parseRule(r, namedCountersByTable[tbl.key] || {});
		chainObj.rules.push(parsed);
		tbl.totalRules++;
	}

	// Sort tables: inet fw4 first, then tables with base chains by rule count desc
	tables.sort(function (a, b) {
		if (a.key === 'inet:fw4') return -1;
		if (b.key === 'inet:fw4') return 1;
		if (a.baseChains.length !== b.baseChains.length)
			return b.baseChains.length - a.baseChains.length;
		return b.totalRules - a.totalRules;
	});

	// Sort base chains within each table by hook order, then priority asc
	for (let i = 0; i < tables.length; i++) {
		tables[i].baseChains.sort(function (a, b) {
			const oa = HOOK_META[a.hook] ? HOOK_META[a.hook].order : 99;
			const ob = HOOK_META[b.hook] ? HOOK_META[b.hook].order : 99;
			if (oa !== ob) return oa - ob;
			if (a.prio !== b.prio) return a.prio - b.prio;
			return a.name.localeCompare(b.name);
		});
	}

	return {
		tables: tables,
		tableMap: tableMap,
		totalTables: tables.length,
		totalRules: tables.reduce(function (acc, t) { return acc + t.totalRules; }, 0),
		hasBridge: tables.some(function (t) { return t.family === 'bridge' && t.baseChains.length > 0; })
	};
}

function summarizeHooks(tables, selectedTableKey) {
	const stageKeys = ['ingress', 'prerouting', 'input', 'forward', 'output', 'postrouting', 'egress'];
	const stages = {};
	for (let i = 0; i < stageKeys.length; i++) {
		const k = stageKeys[i];
		stages[k] = {
			id: k,
			label: HOOK_META[k].label,
			sub: HOOK_META[k].sub,
			chains: [],
			ruleCount: 0,
			hasDropPolicy: false
		};
	}

	const list = Array.isArray(tables) ? tables : [];
	for (let i = 0; i < list.length; i++) {
		const t = list[i];
		if (selectedTableKey && selectedTableKey !== 'all' && t.key !== selectedTableKey)
			continue;
		for (let j = 0; j < t.baseChains.length; j++) {
			const ch = t.baseChains[j];
			if (!stages[ch.hook]) continue;
			stages[ch.hook].chains.push(ch);
			stages[ch.hook].ruleCount += ch.rules.length;
			if (ch.policy === 'drop')
				stages[ch.hook].hasDropPolicy = true;
		}
	}

	// Sort chains inside each stage by priority asc, fw4 first on ties
	for (let i = 0; i < stageKeys.length; i++) {
		stages[stageKeys[i]].chains.sort(function (a, b) {
			if (a.prio !== b.prio) return a.prio - b.prio;
			if (a.tableKey === 'inet:fw4' && b.tableKey !== 'inet:fw4') return -1;
			if (b.tableKey === 'inet:fw4' && a.tableKey !== 'inet:fw4') return 1;
			return a.name.localeCompare(b.name);
		});
	}

	return stages;
}

function getStageSpotlightSet(hookId) {
	const id = String(hookId || '').toLowerCase();
	if (id === 'input' || id === 'output' || id === 'local') {
		return {
			nodes: ['ingress', 'prerouting', 'input', 'local', 'output', 'postrouting', 'egress'],
			conns: ['in-pre', 'pre-branch', 'in-local', 'local-out', 'branch-post', 'post-eg']
		};
	}
	if (id === 'forward') {
		return {
			nodes: ['ingress', 'prerouting', 'forward', 'postrouting', 'egress'],
			conns: ['in-pre', 'pre-branch', 'branch-post', 'post-eg']
		};
	}
	if (id === 'ingress' || id === 'prerouting' || id === 'postrouting' || id === 'egress') {
		return {
			nodes: ['ingress', 'prerouting', 'input', 'local', 'output', 'forward', 'postrouting', 'egress'],
			conns: ['in-pre', 'pre-branch', 'in-local', 'local-out', 'branch-post', 'post-eg']
		};
	}
	return { nodes: [], conns: [] };
}

return baseclass.extend({
	HOOK_META: HOOK_META,
	parseRuleset: parseRuleset,
	summarizeHooks: summarizeHooks,
	getStageSpotlightSet: getStageSpotlightSet,
	formatNumber: formatNumber,
	formatBytes: formatBytes
});
