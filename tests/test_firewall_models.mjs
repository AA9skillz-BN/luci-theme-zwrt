// SPDX-License-Identifier: MIT
// Unit tests for ZWRT Firewall Security Audit (fw-audit.js) & nftables Flow Parser (nft-model.js)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadLuciBaseclass(relPath) {
	const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
	const stubBaseclass = {
		extend(proto) {
			return proto;
		}
	};
	const fn = new Function('baseclass', src);
	return fn(stubBaseclass);
}

const fwAudit = loadLuciBaseclass('htdocs/luci-static/resources/zwrt-theme/fw-audit.js');
const nftModel = loadLuciBaseclass('htdocs/luci-static/resources/zwrt-theme/nft-model.js');

/* ==================== 1. fw-audit.js Tests ==================== */

// 1a. Healthy typical AP3000M fw4 + FM350-GL cellular uplink bound to wan
{
	const sections = [
		{ '.type': 'defaults', input: 'REJECT', output: 'ACCEPT', forward: 'REJECT', synflood_protect: '1', flow_offloading: '1', flow_offloading_hw: '1' },
		{ '.type': 'zone', '.name': 'cfg02dc81', name: 'lan', network: ['lan'], input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' },
		{ '.type': 'zone', '.name': 'cfg03dc81', name: 'wan', network: ['wan', 'wan6', 'fm350'], input: 'REJECT', output: 'ACCEPT', forward: 'REJECT', masq: '1', mtu_fix: '1' },
		{ '.type': 'forwarding', '.name': 'cfg04ad58', src: 'lan', dest: 'wan' },
		{ '.type': 'rule', '.name': 'r1', name: 'Allow-DHCP-Renew', src: 'wan', proto: 'udp', dest_port: '68', target: 'ACCEPT', family: 'ipv4' },
		{ '.type': 'rule', '.name': 'r2', name: 'Allow-Ping', src: 'wan', proto: 'icmp', icmp_type: 'echo-request', target: 'ACCEPT', family: 'ipv4' },
		{ '.type': 'rule', '.name': 'r3', name: 'Allow-DHCPv6', src: 'wan', proto: 'udp', dest_port: '546', target: 'ACCEPT', family: 'ipv6' },
		{ '.type': 'rule', '.name': 'r4', name: 'Allow-WireGuard', src: 'wan', proto: 'udp', dest_port: '51820', target: 'ACCEPT' },
		{ '.type': 'redirect', '.name': 'rd1', name: 'NAS-HTTPS-Alt', src: 'wan', dest: 'lan', proto: 'tcp', src_dport: '9443', dest_ip: '192.168.10.20', dest_port: '9443', target: 'DNAT' }
	];
	const ifaces = [
		{ interface: 'loopback', up: true, proto: 'static', device: 'lo', route: [] },
		{ interface: 'lan', up: true, proto: 'static', l3_device: 'br-lan', 'ipv4-address': [{ address: '192.168.10.1', mask: 24 }], route: [] },
		{ interface: 'fm350', up: true, proto: 'fm350', l3_device: 'eth2', 'ipv4-address': [{ address: '10.12.34.56', mask: 24 }], route: [{ target: '0.0.0.0', mask: 0 }] }
	];

	const report = fwAudit.analyze(sections, ifaces);
	assert.equal(report.summary.health, 'safe');
	assert.equal(report.alerts.length, 0);
	assert.equal(report.summary.flowOffload, 'hw');
	assert.equal(report.summary.synFlood, true);
	assert.equal(report.exposures.toRouter.length, 1);
	assert.equal(report.exposures.toRouter[0].name, 'Allow-WireGuard');
	assert.equal(report.exposures.standardRules.length, 3);
	assert.equal(report.exposures.forwards.length, 1);
	assert.equal(report.unzonedUplinks.length, 0);
	assert.deepEqual(report.zones.find((z) => z.name === 'lan').forwardTo, ['wan']);
	assert.equal(report.zones.find((z) => z.name === 'wan').isInternet, true);
}

// 1b. Risky configuration: WAN input=ACCEPT, SSH exposed, unzoned fm350 uplink, disabled & broken fw4 rules
{
	const sections = [
		{ '.type': 'defaults', input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' },
		{ '.type': 'zone', '.name': 'z_lan', name: 'lan', network: 'lan', input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' },
		{ '.type': 'zone', '.name': 'z_wan', name: 'wan', network: 'wan', input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT', masq: '1' },
		{ '.type': 'rule', '.name': 'r_ssh', name: 'Allow-Ping', src: 'wan', proto: 'tcp', dest_port: '22', target: 'ACCEPT' },
		{ '.type': 'rule', '.name': 'r_range', name: 'Wide-Ports', src: 'wan', proto: 'tcp', dest_port: '75-85', target: 'ACCEPT' },
		{ '.type': 'rule', '.name': 'r_off', name: 'Old-Test', src: 'wan', proto: 'tcp', dest_port: '9999', target: 'ACCEPT', enabled: '0' },
		{ '.type': 'rule', '.name': 'r_bad', name: 'Ghost-Zone', src: 'ghost', proto: 'tcp', dest_port: '1234', target: 'ACCEPT' },
		{ '.type': 'redirect', '.name': 'rd_rdp', name: 'Office-RDP', src: 'wan', dest: 'lan', proto: 'tcp', src_dport: '3389', dest_ip: '192.168.10.50', dest_port: '3389' },
		{ '.type': 'redirect', '.name': 'rd_bad', name: 'Broken-DNAT', dest: 'lan', proto: 'tcp', src_dport: '8888', dest_ip: '192.168.10.88' },
		{ '.type': 'forwarding', '.name': 'f_bad', src: 'lan', dest: 'nonexistent' },
		{ '.type': 'include', '.name': 'inc1', path: '/etc/firewall.user', type: 'script' }
	];
	const ifaces = [
		{ interface: 'lan', up: true, proto: 'static', l3_device: 'br-lan', route: [] },
		{ interface: 'fm350', up: true, proto: 'fm350', l3_device: 'eth2', 'ipv4-address': [{ address: '100.64.0.2', mask: 24 }], route: [{ target: '0.0.0.0', mask: 0 }] }
	];

	const report = fwAudit.analyze(sections, ifaces);
	assert.equal(report.summary.health, 'danger');
	const codes = report.alerts.map((a) => a.code);
	assert.ok(codes.includes('wan-input-accept'));
	assert.ok(codes.includes('wan-forward-accept'));
	assert.ok(codes.includes('default-forward-accept'));
	assert.ok(codes.includes('unzoned-uplink'));
	assert.ok(codes.includes('router-admin-exposed'));
	assert.ok(codes.includes('forward-sensitive-port'));
	// Renamed "Allow-Ping" opening TCP 22 MUST NOT be hidden as housekeeping!
	assert.equal(report.exposures.standardRules.length, 0);
	assert.equal(report.exposures.toRouter.length, 2);
	assert.equal(report.unzonedUplinks.length, 1);
	assert.equal(report.unzonedUplinks[0].name, 'fm350');
	assert.equal(report.inactive.disabled.length, 1);
	assert.equal(report.inactive.ignored.length, 3);
	assert.equal(report.exposures.customIncludes.length, 1);
}

// 1c. Device-scoped local TUN rule (Open-Box `src='*' + device='openbox-tun' + direction='in'`) and `syn_flood='1'` alias
{
	const sections = [
		{ '.type': 'defaults', syn_flood: '1', input: 'REJECT', output: 'ACCEPT', forward: 'REJECT', flow_offloading: '1' },
		{ '.type': 'zone', '.name': 'z_lan', name: 'lan', network: ['lan'], input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' },
		{ '.type': 'zone', '.name': 'z_wan', name: 'wan', network: ['wan', 'wan6', 'fm350'], input: 'REJECT', output: 'ACCEPT', forward: 'DROP', masq: '1', mtu_fix: '1' },
		{ '.type': 'forwarding', '.name': 'f1', src: 'lan', dest: 'wan' },
		{ '.type': 'rule', '.name': 'openbox_tun_input', name: 'Open-Box TUN (input)', src: '*', device: 'openbox-tun', direction: 'in', proto: 'all', target: 'ACCEPT' },
		{ '.type': 'rule', '.name': 'allow_ping', name: 'Allow-Ping', src: 'wan', proto: 'icmp', target: 'ACCEPT' }
	];
	const ifaces = [
		{ interface: 'lan', up: true, proto: 'static', l3_device: 'br-lan', route: [] },
		{ interface: 'fm350', up: true, proto: 'static', l3_device: 'eth2', 'ipv4-address': [{ address: '10.110.84.73', mask: 24 }], route: [{ target: '0.0.0.0', mask: 0 }] }
	];
	const report = fwAudit.analyze(sections, ifaces);
	assert.equal(report.summary.health, 'safe');
	assert.equal(report.summary.synFlood, true);
	assert.equal(report.alerts.length, 0);
	assert.equal(report.exposures.toRouter.length, 0);

	// Conversely, if a device-scoped rule explicitly targets the live internet uplink `eth2`, it MUST still alert!
	sections.push({ '.type': 'rule', '.name': 'bad_eth2', name: 'Direct-ETH2-All', src: '*', device: 'eth2', direction: 'in', proto: 'all', target: 'ACCEPT' });
	const report2 = fwAudit.analyze(sections, ifaces);
	assert.equal(report2.summary.health, 'danger');
	assert.ok(report2.alerts.some((a) => a.code === 'router-admin-exposed'));
}

/* ==================== 2. nft-model.js Tests ==================== */

{
	const sampleRuleset = {
		nftables: [
			{ metainfo: { version: '1.1.1', json_schema_version: 1 } },
			{ table: { family: 'inet', name: 'fw4', handle: 1 } },
			{ table: { family: 'inet', name: 'sing-box', handle: 2 } },
			{ flowtable: { family: 'inet', name: 'ft', table: 'fw4', hook: 'ingress', prio: 0, dev: ['br-lan', 'eth2'], flags: ['offload'] } },
			{ set: { family: 'inet', name: 'lan_devices', table: 'fw4', type: 'ipv4_addr', elem: ['192.168.10.2', '192.168.10.3'] } },
			{ chain: { family: 'inet', table: 'fw4', name: 'input', type: 'filter', hook: 'input', prio: 0, policy: 'accept' } },
			{ chain: { family: 'inet', table: 'fw4', name: 'forward', type: 'filter', hook: 'forward', prio: 0, policy: 'drop' } },
			{ chain: { family: 'inet', table: 'fw4', name: 'input_wan', handle: 10 } },
			{ chain: { family: 'inet', table: 'fw4', name: 'srcnat', type: 'nat', hook: 'postrouting', prio: 100, policy: 'accept' } },
			{ chain: { family: 'inet', table: 'sing-box', name: 'prerouting', type: 'filter', hook: 'prerouting', prio: -150, policy: 'accept' } },
			{
				rule: {
					family: 'inet', table: 'fw4', chain: 'input', handle: 101,
					comment: '!fw4: Handle wan IPv4/IPv6 input traffic',
					expr: [
						{ match: { op: '==', left: { meta: { key: 'iifname' } }, right: 'eth2' } },
						{ counter: { packets: 4210, bytes: 512000 } },
						{ jump: { target: 'input_wan' } }
					]
				}
			},
			{
				rule: {
					family: 'inet', table: 'fw4', chain: 'input_wan', handle: 102,
					comment: '!fw4: Allow-Ping',
					expr: [
						{ match: { op: '==', left: { payload: { protocol: 'icmp', field: 'type' } }, right: 'echo-request' } },
						{ accept: null }
					]
				}
			},
			{
				rule: {
					family: 'inet', table: 'fw4', chain: 'forward', handle: 103,
					comment: '!fw4: Traffic offloading',
					expr: [
						{ match: { op: 'in', left: { ct: { key: 'state' } }, right: ['established', 'related'] } },
						{ flow: { op: 'add', flowtable: '@ft' } }
					]
				}
			},
			{
				rule: {
					family: 'inet', table: 'fw4', chain: 'srcnat', handle: 104,
					comment: '!fw4: Masquerade IPv4 wan traffic',
					expr: [
						{ match: { op: '==', left: { meta: { key: 'oifname' } }, right: 'eth2' } },
						{ masquerade: null }
					]
				}
			},
			{
				rule: {
					family: 'inet', table: 'sing-box', chain: 'prerouting', handle: 201,
					comment: 'sing-box tproxy',
					expr: [
						{ match: { op: '==', left: { meta: { key: 'l4proto' } }, right: { set: ['tcp', 'udp'] } } },
						{ mangle: { key: { meta: { key: 'mark' } }, value: 1 } },
						{ tproxy: { family: 'ip', port: 7895 } }
					]
				}
			}
		]
	};

	const parsed = nftModel.parseRuleset(sampleRuleset);
	assert.equal(parsed.totalTables, 2);
	assert.equal(parsed.totalRules, 5);
	// inet:fw4 sorted first
	assert.equal(parsed.tables[0].key, 'inet:fw4');
	assert.equal(parsed.tables[0].flowtables.length, 1);
	assert.equal(parsed.tables[0].sets.length, 1);
	assert.ok(parsed.tables[0].regularChains.input_wan);

	const inputRule = parsed.tables[0].baseChains.find((c) => c.name === 'input').rules[0];
	assert.equal(inputRule.commentTag, 'fw4');
	assert.equal(inputRule.comment, 'Handle wan IPv4/IPv6 input traffic');
	assert.equal(inputRule.verdict.kind, 'jump');
	assert.equal(inputRule.verdict.target, 'input_wan');
	assert.equal(inputRule.counter.packets, 4210);

	const fwdRule = parsed.tables[0].baseChains.find((c) => c.name === 'forward').rules[0];
	assert.equal(fwdRule.verdict.kind, 'offload');
	assert.equal(fwdRule.verdict.detail, '@ft');

	const tpRule = parsed.tableMap['inet:sing-box'].baseChains[0].rules[0];
	assert.equal(tpRule.verdict.kind, 'tproxy');
	assert.equal(tpRule.verdict.detail, ':7895');

	const stagesAll = nftModel.summarizeHooks(parsed.tables, 'all');
	assert.equal(stagesAll.prerouting.chains.length, 1);
	assert.equal(stagesAll.input.chains.length, 1);
	assert.equal(stagesAll.forward.hasDropPolicy, true);
	assert.equal(stagesAll.postrouting.chains.length, 1);

	const stagesFw4 = nftModel.summarizeHooks(parsed.tables, 'inet:fw4');
	assert.equal(stagesFw4.prerouting.chains.length, 0);
	assert.equal(stagesFw4.input.chains.length, 1);

	// 2b. Pipeline spotlight traversal sets (v2.9.0)
	assert.equal(typeof nftModel.getStageSpotlightSet, 'function', 'getStageSpotlightSet must be exported');
	const fwdSpot = nftModel.getStageSpotlightSet('forward');
	assert.deepEqual(fwdSpot.nodes, ['ingress', 'prerouting', 'forward', 'postrouting', 'egress']);
	assert.deepEqual(fwdSpot.conns, ['in-pre', 'pre-branch', 'branch-post', 'post-eg']);
	assert.equal(fwdSpot.nodes.includes('input'), false);
	assert.equal(fwdSpot.nodes.includes('local'), false);

	const inSpot = nftModel.getStageSpotlightSet('input');
	assert.deepEqual(inSpot.nodes, ['ingress', 'prerouting', 'input', 'local', 'output', 'postrouting', 'egress']);
	assert.deepEqual(inSpot.conns, ['in-pre', 'pre-branch', 'in-local', 'local-out', 'branch-post', 'post-eg']);
	assert.equal(inSpot.nodes.includes('forward'), false);

	const outSpot = nftModel.getStageSpotlightSet('output');
	assert.deepEqual(outSpot.nodes, inSpot.nodes);

	const preSpot = nftModel.getStageSpotlightSet('prerouting');
	assert.ok(preSpot.nodes.includes('input') && preSpot.nodes.includes('forward') && preSpot.nodes.includes('local'));
	assert.ok(preSpot.conns.includes('in-local') && preSpot.conns.includes('branch-post'));

	const unknownSpot = nftModel.getStageSpotlightSet('nonexistent');
	assert.deepEqual(unknownSpot, { nodes: [], conns: [] });
}

console.log('ALL ZWRT FIREWALL & NFTABLES MODEL TESTS PASSED');
