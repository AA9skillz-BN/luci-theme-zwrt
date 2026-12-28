/* SPDX-License-Identifier: MIT */
/* ZWRT Interactive nftables Packet Flow Chart — Progressive Enhancement for Status -> Firewall */

'use strict';
'require baseclass';
'require fs';
'require dom';
'require zwrt-theme.nft-model as nftModel';

const STORAGE_MODE = 'zw-nft-mode';
const MAX_JUMP_DEPTH = 6;

const ICONS = {
	flow: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="14" width="6" height="6" rx="1.5"/><path d="M9 7h4a2 2 0 0 1 2 2v5"/></svg>',
	table: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10"/></svg>',
	search: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
	refresh: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
	shield: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
	chevron: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
	bolt: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'
};

function svgEl(markup, cls) {
	const span = E('span', { 'class': cls || 'zw-nft-ico', 'aria-hidden': 'true' });
	span.innerHTML = markup;
	return span;
}

function getSavedMode() {
	try {
		const m = localStorage.getItem(STORAGE_MODE);
		if (m === 'flow' || m === 'rules') return m;
	} catch (e) {}
	return 'flow';
}

function saveMode(mode) {
	try { localStorage.setItem(STORAGE_MODE, mode); } catch (e) {}
}

function verdictClass(kind) {
	switch (kind) {
	case 'accept': return 'is-accept';
	case 'drop': return 'is-drop';
	case 'reject': return 'is-reject';
	case 'masquerade':
	case 'dnat':
	case 'snat':
	case 'redirect': return 'is-nat';
	case 'offload': return 'is-offload';
	case 'tproxy':
	case 'mark': return 'is-tproxy';
	case 'jump':
	case 'goto': return 'is-jump';
	case 'return':
	case 'notrack': return 'is-muted';
	default: return 'is-muted';
	}
}

function chainMatchesQuery(chain, query, tableObj, depth) {
	if (!query) return true;
	if (chain.name.toLowerCase().indexOf(query) >= 0) return true;
	if (chain.table.toLowerCase().indexOf(query) >= 0) return true;
	for (let i = 0; i < chain.rules.length; i++) {
		const r = chain.rules[i];
		if (r.haystack.indexOf(query) >= 0) return true;
		if (depth < 2 && tableObj && (r.verdict.kind === 'jump' || r.verdict.kind === 'goto') && r.verdict.target) {
			const sub = tableObj.regularChains[r.verdict.target];
			if (sub && chainMatchesQuery(sub, query, tableObj, depth + 1))
				return true;
		}
	}
	return false;
}

function createController(options) {
	const opts = options || {};
	const fetcher = opts.fetchRuleset || function () {
		return L.resolveDefault(
			fs.exec_direct('/usr/sbin/nft', ['--terse', '--json', 'list', 'ruleset'], 'json'),
			null
		);
	};

	const state = {
		mode: getSavedMode(),
		model: null,
		selectedTable: 'all',
		selectedHook: 'all',
		query: '',
		loading: false,
		initialized: false,
		hostEl: null,
		panelEl: null
	};

	function applyModeClass() {
		if (!document.body) return;
		const useFlow = (state.mode === 'flow' && state.model && state.model.tables.length > 0);
		document.body.classList.toggle('zw-nft-mode-flow', !!useFlow);
		if (state.panelEl)
			state.panelEl.hidden = !useFlow;
	}

	function renderRuleRow(rule, idx, tableObj, depth, ancestors) {
		const isJump = (rule.verdict.kind === 'jump' || rule.verdict.kind === 'goto') && rule.verdict.target;
		const targetChain = (isJump && tableObj) ? tableObj.regularChains[rule.verdict.target] : null;
		const isCycle = !!(isJump && ancestors && ancestors[rule.verdict.target]);
		const canExpand = !!(targetChain && !isCycle && depth < MAX_JUMP_DEPTH);

		const matchChips = rule.matches.length
			? rule.matches.map(function (m) {
				return E('span', { 'class': 'zw-nft-chip' }, [
					m.label ? E('span', { 'class': 'zw-nft-chip-k' }, [m.label]) : '',
					E('span', { 'class': 'zw-nft-chip-v' }, [(m.op || '') + (m.value || '')])
				]);
			})
			: [E('span', { 'class': 'zw-nft-chip is-any' }, ['所有匹配流量'])];

		let verdictNode;
		let subContainer = null;

		if (canExpand) {
			subContainer = E('div', { 'class': 'zw-nft-subchain', 'hidden': '' });
			const jumpBtn = E('button', {
				'type': 'button',
				'class': 'zw-nft-verdict is-jump is-interactive',
				'aria-expanded': 'false',
				'title': '点击内联展开子链 ' + rule.verdict.target + '（' + targetChain.rules.length + ' 条规则）',
				'click': function () {
					const open = subContainer.hidden;
					subContainer.hidden = !open;
					jumpBtn.classList.toggle('is-open', open);
					jumpBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
					if (open && !subContainer.childNodes.length) {
						const nextAnc = Object.assign({}, ancestors);
						nextAnc[rule.verdict.target] = true;
						subContainer.appendChild(renderSubchainBody(targetChain, tableObj, depth + 1, nextAnc));
					}
				}
			}, [
				svgEl(ICONS.chevron, 'zw-nft-jump-caret'),
				E('span', { 'class': 'zw-nft-verdict-op' }, [rule.verdict.label]),
				E('span', { 'class': 'zw-nft-verdict-target' }, [rule.verdict.target]),
				E('span', { 'class': 'zw-nft-verdict-cnt' }, [String(targetChain.rules.length)])
			]);
			verdictNode = jumpBtn;
		} else {
			verdictNode = E('span', { 'class': 'zw-nft-verdict ' + verdictClass(rule.verdict.kind) }, [
				E('span', { 'class': 'zw-nft-verdict-op' }, [rule.verdict.label]),
				rule.verdict.target ? E('span', { 'class': 'zw-nft-verdict-target' }, [rule.verdict.target]) : '',
				rule.verdict.detail ? E('span', { 'class': 'zw-nft-verdict-target' }, [rule.verdict.detail]) : '',
				isCycle ? E('span', { 'class': 'zw-nft-verdict-cnt' }, ['循环']) : ''
			]);
		}

		const counterEl = (rule.counter && (rule.counter.packets > 0 || rule.counter.bytes > 0))
			? E('span', {
				'class': 'zw-nft-counter',
				'title': rule.counter.packets + ' packets / ' + rule.counter.bytes + ' bytes'
			}, [nftModel.formatNumber(rule.counter.packets) + ' pkts · ' + nftModel.formatBytes(rule.counter.bytes)])
			: '';

		const rowMain = E('div', { 'class': 'zw-nft-rule-row' }, [
			E('span', { 'class': 'zw-nft-step' }, ['#' + (idx + 1)]),
			E('div', { 'class': 'zw-nft-rule-body' }, [
				rule.comment
					? E('div', { 'class': 'zw-nft-rule-comment' }, [
						rule.commentTag ? E('span', { 'class': 'zw-nft-tag' }, [rule.commentTag]) : '',
						E('span', {}, [rule.comment])
					])
					: '',
				E('div', { 'class': 'zw-nft-matches' }, matchChips)
			]),
			E('div', { 'class': 'zw-nft-rule-right' }, [
				counterEl,
				verdictNode
			])
		]);

		const wrapper = E('div', { 'class': 'zw-nft-rule-wrap' }, [rowMain]);
		if (subContainer)
			wrapper.appendChild(subContainer);
		return wrapper;
	}

	function renderSubchainBody(subChain, tableObj, depth, ancestors) {
		const head = E('div', { 'class': 'zw-nft-subchain-head' }, [
			E('span', { 'class': 'zw-nft-subchain-name' }, ['子链 ' + subChain.name]),
			E('span', { 'class': 'zw-nft-subchain-meta' }, [subChain.rules.length + ' 条规则 · 深度 ' + depth])
		]);

		if (!subChain.rules.length) {
			return E('div', { 'class': 'zw-nft-subchain-inner' }, [
				head,
				E('div', { 'class': 'zw-nft-subchain-empty' }, ['此子链为空，将自动返回上层链继续匹配。'])
			]);
		}

		return E('div', { 'class': 'zw-nft-subchain-inner' }, [
			head,
			E('div', { 'class': 'zw-nft-rule-list' }, subChain.rules.map(function (r, idx) {
				return renderRuleRow(r, idx, tableObj, depth, ancestors);
			}))
		]);
	}

	function renderChainCard(chain) {
		const tableObj = state.model.tableMap[chain.tableKey];
		const q = state.query.trim().toLowerCase();
		const visibleRules = q
			? chain.rules.filter(function (r) {
				if (r.haystack.indexOf(q) >= 0) return true;
				if ((r.verdict.kind === 'jump' || r.verdict.kind === 'goto') && r.verdict.target && tableObj) {
					const sub = tableObj.regularChains[r.verdict.target];
					return !!(sub && chainMatchesQuery(sub, q, tableObj, 1));
				}
				return false;
			})
			: chain.rules;

		const showAll = q && chain.name.toLowerCase().indexOf(q) >= 0;
		const rulesToRender = showAll ? chain.rules : visibleRules;
		const policyCls = chain.policy === 'drop' ? 'is-drop' : (chain.policy === 'accept' ? 'is-accept' : 'is-muted');

		const body = rulesToRender.length
			? E('div', { 'class': 'zw-nft-rule-list' }, rulesToRender.map(function (r, idx) {
				const anc = {};
				anc[chain.name] = true;
				return renderRuleRow(r, idx, tableObj, 0, anc);
			}))
			: E('div', { 'class': 'zw-nft-chain-empty' }, [
				q ? '当前筛选条件下无匹配规则。' : '此链无显式规则，按默认策略执行。'
			]);

		return E('div', { 'class': 'zw-nft-chain-card' }, [
			E('div', { 'class': 'zw-nft-chain-head' }, [
				E('div', { 'class': 'zw-nft-chain-title-wrap' }, [
					E('strong', { 'class': 'zw-nft-chain-name' }, [chain.name]),
					E('span', { 'class': 'zw-nft-badge is-table' }, [chain.family + ' ' + chain.table]),
					chain.type ? E('span', { 'class': 'zw-nft-badge' }, [chain.type + ' · prio ' + chain.prio]) : ''
				]),
				E('div', { 'class': 'zw-nft-chain-right' }, [
					E('span', { 'class': 'zw-nft-badge' }, [chain.rules.length + ' 规则']),
					chain.policy
						? E('span', { 'class': 'zw-nft-verdict ' + policyCls }, ['默认 ' + chain.policy.toUpperCase()])
						: ''
				])
			]),
			body
		]);
	}

	function renderStageNode(stage, isSelected, onSelect) {
		const active = stage.chains.length > 0;
		return E('button', {
			'type': 'button',
			'class': 'zw-nft-node' +
				(active ? ' is-active' : ' is-empty') +
				(isSelected ? ' is-selected' : '') +
				(stage.hasDropPolicy ? ' has-drop' : ''),
			'data-stage-id': stage.id,
			'disabled': active ? null : '',
			'click': active ? function () { onSelect(stage.id); } : null
		}, [
			E('div', { 'class': 'zw-nft-node-head' }, [
				E('span', { 'class': 'zw-nft-node-title' }, [stage.label]),
				stage.hasDropPolicy ? E('i', { 'class': 'zw-nft-drop-dot', 'title': '包含默认 DROP 策略链' }) : ''
			]),
			E('div', { 'class': 'zw-nft-node-sub' }, [stage.sub]),
			E('div', { 'class': 'zw-nft-node-stat' }, [
				active ? (stage.chains.length + ' 链 · ' + stage.ruleCount + ' 规则') : '无挂载链'
			])
		]);
	}

	function renderPipeline(stages) {
		const toggleStage = function (hookId) {
			state.selectedHook = (state.selectedHook === hookId) ? 'all' : hookId;
			renderFlowPanel();
		};

		const hasIngress = stages.ingress.chains.length > 0;
		const hasEgress = stages.egress.chains.length > 0;

		const track = [];
		if (hasIngress) {
			track.push(renderStageNode(stages.ingress, state.selectedHook === 'ingress', toggleStage));
			track.push(E('span', { 'class': 'zw-nft-conn', 'data-conn-id': 'in-pre', 'aria-hidden': 'true' }, ['→']));
		}

		track.push(renderStageNode(stages.prerouting, state.selectedHook === 'prerouting', toggleStage));
		track.push(E('span', { 'class': 'zw-nft-conn', 'data-conn-id': 'pre-branch', 'aria-hidden': 'true' }, ['→']));

		// Split branch: Local (Input -> Router -> Output) vs Forward
		track.push(E('div', { 'class': 'zw-nft-branch' }, [
			E('div', { 'class': 'zw-nft-branch-lane' }, [
				renderStageNode(stages.input, state.selectedHook === 'input', toggleStage),
				E('span', { 'class': 'zw-nft-conn', 'data-conn-id': 'in-local', 'aria-hidden': 'true' }, ['→']),
				E('div', { 'class': 'zw-nft-local-pill', 'data-stage-id': 'local' }, ['路由器本机']),
				E('span', { 'class': 'zw-nft-conn', 'data-conn-id': 'local-out', 'aria-hidden': 'true' }, ['→']),
				renderStageNode(stages.output, state.selectedHook === 'output', toggleStage)
			]),
			E('div', { 'class': 'zw-nft-branch-lane is-forward' }, [
				E('span', { 'class': 'zw-nft-branch-lbl', 'data-stage-id': 'forward' }, ['路由转发']),
				renderStageNode(stages.forward, state.selectedHook === 'forward', toggleStage)
			])
		]));

		track.push(E('span', { 'class': 'zw-nft-conn', 'data-conn-id': 'branch-post', 'aria-hidden': 'true' }, ['→']));
		track.push(renderStageNode(stages.postrouting, state.selectedHook === 'postrouting', toggleStage));

		if (hasEgress) {
			track.push(E('span', { 'class': 'zw-nft-conn', 'data-conn-id': 'post-eg', 'aria-hidden': 'true' }, ['→']));
			track.push(renderStageNode(stages.egress, state.selectedHook === 'egress', toggleStage));
		}

		const pipelineEl = E('div', { 'class': 'zw-nft-pipeline' }, track);
		let hoveredStage = null;
		let focusedStage = null;

		function clearSpotlight() {
			pipelineEl.classList.remove('has-spotlight');
			const spots = pipelineEl.querySelectorAll('.is-spot');
			for (let s = 0; s < spots.length; s++)
				spots[s].classList.remove('is-spot');
		}

		function applySpotlight(stageId) {
			const set = typeof nftModel.getStageSpotlightSet === 'function'
				? nftModel.getStageSpotlightSet(stageId)
				: { nodes: [], conns: [] };
			if (!set.nodes.length) {
				clearSpotlight();
				return;
			}
			const nodeLookup = {};
			const connLookup = {};
			for (let i = 0; i < set.nodes.length; i++) nodeLookup[set.nodes[i]] = true;
			for (let i = 0; i < set.conns.length; i++) connLookup[set.conns[i]] = true;

			pipelineEl.classList.add('has-spotlight');
			const stageEls = pipelineEl.querySelectorAll('[data-stage-id]');
			for (let i = 0; i < stageEls.length; i++) {
				const sid = stageEls[i].getAttribute('data-stage-id');
				stageEls[i].classList.toggle('is-spot', !!nodeLookup[sid]);
			}
			const connEls = pipelineEl.querySelectorAll('[data-conn-id]');
			for (let i = 0; i < connEls.length; i++) {
				const cid = connEls[i].getAttribute('data-conn-id');
				connEls[i].classList.toggle('is-spot', !!connLookup[cid]);
			}
		}

		function syncSpotlight() {
			const activeId = hoveredStage || focusedStage;
			if (activeId) applySpotlight(activeId);
			else clearSpotlight();
		}

		pipelineEl.addEventListener('pointerover', function (ev) {
			const node = ev.target && ev.target.closest && ev.target.closest('.zw-nft-node.is-active');
			if (node && pipelineEl.contains(node)) {
				hoveredStage = node.getAttribute('data-stage-id') || null;
			} else {
				hoveredStage = null;
			}
			syncSpotlight();
		});
		pipelineEl.addEventListener('pointerleave', function () {
			hoveredStage = null;
			syncSpotlight();
		});
		pipelineEl.addEventListener('focusin', function (ev) {
			const node = ev.target && ev.target.closest && ev.target.closest('.zw-nft-node.is-active');
			if (node && pipelineEl.contains(node)) {
				focusedStage = node.getAttribute('data-stage-id') || null;
				syncSpotlight();
			}
		});
		pipelineEl.addEventListener('focusout', function (ev) {
			if (!ev.relatedTarget || !pipelineEl.contains(ev.relatedTarget)) {
				focusedStage = null;
				syncSpotlight();
			}
		});

		return E('div', { 'class': 'zw-nft-pipeline-card' }, [
			E('div', { 'class': 'zw-nft-pipeline-head' }, [
				E('span', { 'class': 'zw-nft-pipeline-title' }, ['Netfilter 数据包流经管线']),
				E('span', { 'class': 'zw-nft-pipeline-hint' }, [
					state.selectedHook === 'all'
						? '悬停高亮流经路径 · 点击任意阶段节点聚焦对应钩子链；点击规则中的 JUMP 可内联展开子链'
						: '当前仅显示阶段：' + (nftModel.HOOK_META[state.selectedHook] ? nftModel.HOOK_META[state.selectedHook].label : state.selectedHook)
				]),
				state.selectedHook !== 'all'
					? E('button', {
						'type': 'button',
						'class': 'zw-nft-clear-stage',
						'click': function () {
							state.selectedHook = 'all';
							renderFlowPanel();
						}
					}, ['显示全部阶段'])
					: ''
			]),
			E('div', { 'class': 'zw-nft-pipeline-scroll' }, [pipelineEl])
		]);
	}

	function renderOffloadAndSets() {
		const tables = state.model.tables.filter(function (t) {
			return state.selectedTable === 'all' || t.key === state.selectedTable;
		});
		const fts = [];
		const sets = [];
		for (let i = 0; i < tables.length; i++) {
			const t = tables[i];
			for (let j = 0; j < t.flowtables.length; j++)
				fts.push(Object.assign({ tableLabel: t.label }, t.flowtables[j]));
			for (let j = 0; j < t.sets.length; j++)
				sets.push(Object.assign({ tableLabel: t.label }, t.sets[j]));
		}
		if (!fts.length && !sets.length)
			return '';

		const parts = [];
		if (fts.length) {
			parts.push(E('div', { 'class': 'zw-nft-meta-group' }, [
				E('div', { 'class': 'zw-nft-meta-title' }, [svgEl(ICONS.bolt), E('span', {}, ['Flowtable 硬件/软件快速转发引擎'])]),
				E('div', { 'class': 'zw-nft-meta-chips' }, fts.map(function (ft) {
					return E('span', { 'class': 'zw-nft-chip is-accent' }, [
						ft.tableLabel + ' @' + ft.name +
						(ft.flags.length ? ' [' + ft.flags.join(',') + ']' : '') +
						(ft.devs.length ? ' · 设备: ' + ft.devs.join(', ') : '')
					]);
				}))
			]));
		}
		if (sets.length) {
			parts.push(E('div', { 'class': 'zw-nft-meta-group' }, [
				E('div', { 'class': 'zw-nft-meta-title' }, ['命名集合 Sets（' + sets.length + '）']),
				E('div', { 'class': 'zw-nft-meta-chips' }, sets.slice(0, 24).map(function (st) {
					return E('span', { 'class': 'zw-nft-chip' }, [
						'@' + st.name + (st.type ? ' (' + st.type + ')' : '') + (st.count ? ' · ' + st.count : '')
					]);
				}))
			]));
		}

		return E('details', { 'class': 'zw-nft-meta-details', 'open': fts.length > 0 ? '' : null }, [
			E('summary', {}, [
				'快速转发引擎与集合信息',
				fts.length ? E('span', { 'class': 'zw-nft-badge is-offload' }, ['Flowtable ×' + fts.length]) : '',
				sets.length ? E('span', { 'class': 'zw-nft-badge' }, ['Sets ×' + sets.length]) : ''
			]),
			E('div', { 'class': 'zw-nft-meta-body' }, parts)
		]);
	}

	function renderFlowPanel() {
		if (!state.panelEl) return;
		if (!state.model || !state.model.tables.length) {
			dom.content(state.panelEl, E('div', { 'class': 'zw-nft-empty' }, [
				'未读取到 nftables 规则集，请切换至「原始规则表」查看。'
			]));
			return;
		}

		const stages = nftModel.summarizeHooks(state.model.tables, state.selectedTable);
		const q = state.query.trim().toLowerCase();

		// Table pills
		const tablePills = [
			E('button', {
				'type': 'button',
				'class': 'zw-nft-tab-pill' + (state.selectedTable === 'all' ? ' is-active' : ''),
				'click': function () {
					state.selectedTable = 'all';
					renderFlowPanel();
				}
			}, ['全部表 (' + state.model.totalRules + ')'])
		];

		for (let i = 0; i < state.model.tables.length; i++) {
			const t = state.model.tables[i];
			tablePills.push(E('button', {
				'type': 'button',
				'class': 'zw-nft-tab-pill' + (state.selectedTable === t.key ? ' is-active' : ''),
				'click': (function (key) {
					return function () {
						state.selectedTable = key;
						renderFlowPanel();
					};
				})(t.key)
			}, [t.label + ' (' + t.totalRules + ')']));
		}

		let searchTimer = null;
		const searchInput = E('input', {
			'type': 'search',
			'class': 'zw-nft-search',
			'placeholder': '搜索注释、链名、端口、接口或动作（如 fw4 / eth2 / tproxy / 443）…',
			'value': state.query,
			'input': function (ev) {
				state.query = ev.target.value || '';
				if (searchTimer) window.clearTimeout(searchTimer);
				searchTimer = window.setTimeout(function () {
					searchTimer = null;
					renderChainsOnly();
				}, 120);
			}
		});

		const chainsWrap = E('div', { 'class': 'zw-nft-stage-list' });

		function renderChainsOnly() {
			const curQ = state.query.trim().toLowerCase();
			const stageOrder = ['ingress', 'prerouting', 'input', 'forward', 'output', 'postrouting', 'egress'];
			const sections = [];

			for (let i = 0; i < stageOrder.length; i++) {
				const sk = stageOrder[i];
				if (state.selectedHook !== 'all' && state.selectedHook !== sk)
					continue;
				const st = stages[sk];
				if (!st || !st.chains.length) continue;

				const matchedChains = curQ
					? st.chains.filter(function (ch) {
						return chainMatchesQuery(ch, curQ, state.model.tableMap[ch.tableKey], 0);
					})
					: st.chains;

				if (!matchedChains.length) continue;

				sections.push(E('section', { 'class': 'zw-nft-stage-section' }, [
					E('div', { 'class': 'zw-nft-stage-head' }, [
						E('h3', {}, [st.label]),
						E('span', { 'class': 'zw-nft-stage-sub' }, ['hook ' + st.sub]),
						E('span', { 'class': 'zw-nft-badge' }, [matchedChains.length + ' 条挂载链'])
					]),
					E('div', { 'class': 'zw-nft-chain-grid' }, matchedChains.map(renderChainCard))
				]));
			}

			if (!sections.length) {
				dom.content(chainsWrap, E('div', { 'class': 'zw-nft-empty' }, [
					curQ ? ('未找到包含「' + state.query + '」的规则或链。') : '当前所选表/阶段无挂载的基础链。'
				]));
			} else {
				dom.content(chainsWrap, sections);
			}
		}

		renderChainsOnly();

		dom.content(state.panelEl, [
			E('div', { 'class': 'zw-nft-filterbar' }, [
				E('div', { 'class': 'zw-nft-table-pills' }, tablePills),
				E('div', { 'class': 'zw-nft-search-box' }, [
					svgEl(ICONS.search, 'zw-nft-search-ico'),
					searchInput
				])
			]),
			renderPipeline(stages),
			renderOffloadAndSets(),
			chainsWrap
		]);
	}

	function renderToolbar() {
		const modeFlowBtn = E('button', {
			'type': 'button',
			'class': 'zw-nft-seg-btn' + (state.mode === 'flow' ? ' is-active' : ''),
			'click': function () {
				state.mode = 'flow';
				saveMode('flow');
				applyModeClass();
				renderHost();
			}
		}, [svgEl(ICONS.flow), E('span', {}, ['数据包流向图'])]);

		const modeRulesBtn = E('button', {
			'type': 'button',
			'class': 'zw-nft-seg-btn' + (state.mode === 'rules' ? ' is-active' : ''),
			'click': function () {
				state.mode = 'rules';
				saveMode('rules');
				applyModeClass();
				renderHost();
			}
		}, [svgEl(ICONS.table), E('span', {}, ['原始规则表'])]);

		const refreshBtn = E('button', {
			'type': 'button',
			'class': 'btn zw-nft-act-btn',
			'click': function () {
				refreshBtn.disabled = true;
				loadData().finally(function () {
					refreshBtn.disabled = false;
					if (window.zwToast)
						window.zwToast('nftables 规则流向图已刷新', 'ok');
				});
			}
		}, [svgEl(ICONS.refresh), E('span', {}, ['刷新'])]);

		const overviewHref = (window.L && typeof L.url === 'function')
			? L.url('admin/network/firewall/overview')
			: '#';

		return E('div', { 'class': 'zw-nft-topbar' }, [
			E('div', { 'class': 'zw-nft-topbar-left' }, [
				E('h2', { 'class': 'zw-nft-title' }, ['防火墙规则 · nftables']),
				E('div', { 'class': 'zw-nft-seg', 'role': 'tablist', 'aria-label': '防火墙规则视图模式' }, [
					modeFlowBtn,
					modeRulesBtn
				])
			]),
			E('div', { 'class': 'zw-nft-topbar-actions' }, [
				E('a', { 'class': 'btn zw-nft-act-btn', 'href': overviewHref }, [
					svgEl(ICONS.shield),
					E('span', {}, ['安全概览'])
				]),
				refreshBtn
			])
		]);
	}

	function renderHost() {
		if (!state.hostEl) return;
		if (!state.panelEl)
			state.panelEl = E('div', { 'id': 'zw-nft-flow-panel', 'class': 'zw-nft-flow-panel' });

		dom.content(state.hostEl, [
			renderToolbar(),
			state.panelEl
		]);
		applyModeClass();
		if (state.mode === 'flow')
			renderFlowPanel();
	}

	function loadData() {
		if (state.loading) return Promise.resolve();
		state.loading = true;
		return Promise.resolve().then(fetcher).then(function (json) {
			if (json && Array.isArray(json.nftables) && json.nftables.length > 0) {
				state.model = nftModel.parseRuleset(json);
				if (state.selectedTable !== 'all' && !state.model.tableMap[state.selectedTable])
					state.selectedTable = 'all';
				if (!state.initialized && state.model.tableMap['inet:fw4'])
					state.selectedTable = 'inet:fw4';
				state.initialized = true;
			} else {
				state.model = null;
				state.mode = 'rules';
			}
			renderHost();
		}).catch(function () {
			state.model = null;
			state.mode = 'rules';
			applyModeClass();
		}).finally(function () {
			state.loading = false;
		});
	}

	function mount(targetParent, beforeNode) {
		const existing = document.getElementById('zw-nft-host');
		if (existing && existing.parentNode)
			existing.parentNode.removeChild(existing);

		state.hostEl = E('div', { 'id': 'zw-nft-host', 'class': 'zw-nft-host' });
		if (beforeNode && beforeNode.parentNode === targetParent)
			targetParent.insertBefore(state.hostEl, beforeNode);
		else
			targetParent.insertBefore(state.hostEl, targetParent.firstChild);

		return loadData();
	}

	return {
		mount: mount,
		reload: loadData,
		getState: function () { return state; }
	};
}

function autoBoot() {
	if (!document.body || document.body.getAttribute('data-page') !== 'admin-status-nftables')
		return;
	if (document.getElementById('zw-nft-host'))
		return;

	const viewEl = document.getElementById('view');
	const mainEl = document.getElementById('zw-view') || (viewEl && viewEl.parentNode);
	if (!mainEl) return;

	const ctrl = createController();
	ctrl.mount(mainEl, viewEl);
}

return baseclass.extend({
	__init__: function () {
		if (document.readyState === 'loading')
			document.addEventListener('DOMContentLoaded', autoBoot);
		else
			autoBoot();
	},
	createController: createController,
	autoBoot: autoBoot
});
