/* SPDX-License-Identifier: MIT */
/* ZWRT Firewall Security Audit Model (fw4 / UCI firewall + network.interface.dump) */

'use strict';
'require baseclass';

const SENSITIVE_PORTS = [
	{ port: 22,   name: 'SSH',    severity: 'critical' },
	{ port: 23,   name: 'Telnet', severity: 'critical' },
	{ port: 53,   name: 'DNS',    severity: 'warning'  },
	{ port: 80,   name: 'HTTP',   severity: 'critical' },
	{ port: 139,  name: 'NetBIOS',severity: 'critical' },
	{ port: 443,  name: 'HTTPS',  severity: 'warning'  },
	{ port: 445,  name: 'SMB',    severity: 'critical' },
	{ port: 3389, name: 'RDP',    severity: 'critical' },
	{ port: 5900, name: 'VNC',    severity: 'critical' },
	{ port: 8080, name: 'HTTP-Alt', severity: 'warning' }
];

const UPLINK_PROTOS = {
	dhcp: true,
	dhcpv6: true,
	pppoe: true,
	pptp: true,
	l2tp: true,
	wwan: true,
	qmi: true,
	ncm: true,
	mbim: true,
	modemmanager: true,
	fm350: true,
	'3g': true
};

const HOUSEKEEPING_PROTOS = {
	icmp: true,
	icmpv6: true,
	'ipv6-icmp': true,
	igmp: true,
	esp: true,
	ah: true
};

const ZONE_PALETTE = [
	'59, 130, 246',
	'139, 92, 246',
	'14, 165, 233',
	'20, 184, 166',
	'236, 72, 153',
	'245, 158, 11'
];

function toList(val) {
	if (val == null || val === '')
		return [];
	if (Array.isArray(val)) {
		const out = [];
		for (let i = 0; i < val.length; i++) {
			const parts = toList(val[i]);
			for (let j = 0; j < parts.length; j++)
				out.push(parts[j]);
		}
		return out;
	}
	return String(val).trim().split(/[\s,]+/).filter(Boolean);
}

function isEnabled(sec) {
	if (!sec) return false;
	const v = sec.enabled;
	if (v === undefined || v === null || v === '')
		return true;
	const s = String(v).trim().toLowerCase();
	return !(s === '0' || s === 'false' || s === 'no' || s === 'off');
}

function normPolicy(val, fallback) {
	const s = String(val || fallback || 'REJECT').trim().toUpperCase();
	if (s === 'ACCEPT' || s === 'DROP' || s === 'REJECT')
		return s;
	return fallback || 'REJECT';
}

function normTarget(val, fallback) {
	const s = String(val || fallback || '').trim().toUpperCase();
	return s || fallback || '';
}

function normProtos(raw, defaultList) {
	const list = toList(raw).map(function (p) { return p.toLowerCase(); });
	if (!list.length)
		return defaultList ? defaultList.slice() : ['tcp', 'udp'];
	if (list.indexOf('all') >= 0 || list.indexOf('any') >= 0 || list.indexOf('0') >= 0)
		return ['all'];
	return list;
}

function parsePortSpec(raw) {
	const tokens = toList(raw);
	const ranges = [];
	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i].replace(/^!/, '');
		const m = /^(\d+)(?:[-:](\d+))?$/.exec(tok);
		if (!m) continue;
		const a = parseInt(m[1], 10);
		const b = m[2] ? parseInt(m[2], 10) : a;
		if (a >= 0 && a <= 65535 && b >= 0 && b <= 65535)
			ranges.push({ from: Math.min(a, b), to: Math.max(a, b) });
	}
	return {
		raw: tokens.join(', '),
		any: tokens.length === 0,
		ranges: ranges
	};
}

function findSensitivePorts(protos, portSpec) {
	const carriesL4 = protos.some(function (p) {
		return p === 'all' || p === 'tcp' || p === 'udp' || p === 'tcpudp';
	});
	if (!carriesL4)
		return [];

	if (portSpec.any) {
		return [{ port: 0, name: '全部端口', severity: 'critical' }];
	}

	const hits = [];
	const seen = {};
	for (let i = 0; i < SENSITIVE_PORTS.length; i++) {
		const sp = SENSITIVE_PORTS[i];
		for (let j = 0; j < portSpec.ranges.length; j++) {
			const r = portSpec.ranges[j];
			if (sp.port >= r.from && sp.port <= r.to && !seen[sp.port]) {
				seen[sp.port] = true;
				hits.push(sp);
			}
		}
	}
	return hits;
}

function isHousekeepingRule(rule, protos, portSpec) {
	if (findSensitivePorts(protos, portSpec).length > 0)
		return false;

	if (protos.every(function (p) { return !!HOUSEKEEPING_PROTOS[p]; }))
		return true;

	const isUdpOnly = (protos.length === 1 && protos[0] === 'udp');
	if (isUdpOnly && !portSpec.any && portSpec.ranges.length > 0) {
		const allStdUdp = portSpec.ranges.every(function (r) {
			return r.from === r.to && (r.from === 68 || r.from === 546 || r.from === 500 || r.from === 4500);
		});
		if (allStdUdp)
			return true;
	}

	return false;
}

function hasDefaultRoute(iface) {
	const routes = Array.isArray(iface && iface.route) ? iface.route : [];
	for (let i = 0; i < routes.length; i++) {
		const rt = routes[i];
		if (!rt) continue;
		if ((rt.target === '0.0.0.0' || rt.target === '::') && Number(rt.mask) === 0)
			return true;
	}
	return false;
}

function collectIps(iface) {
	const ips = [];
	const v4 = Array.isArray(iface && iface['ipv4-address']) ? iface['ipv4-address'] : [];
	const v6 = Array.isArray(iface && iface['ipv6-address']) ? iface['ipv6-address'] : [];
	for (let i = 0; i < v4.length; i++) {
		if (v4[i] && v4[i].address)
			ips.push(v4[i].address + (v4[i].mask != null ? '/' + v4[i].mask : ''));
	}
	for (let i = 0; i < v6.length; i++) {
		if (v6[i] && v6[i].address && !/^fe80:/i.test(v6[i].address))
			ips.push(v6[i].address + (v6[i].mask != null ? '/' + v6[i].mask : ''));
	}
	return ips;
}

function deviceMatchesPattern(devName, pattern) {
	if (!devName || !pattern) return false;
	const p = String(pattern).trim();
	if (p === devName) return true;
	if (p.endsWith('+') || p.endsWith('*')) {
		const prefix = p.slice(0, -1);
		return prefix.length > 0 && devName.indexOf(prefix) === 0;
	}
	return false;
}

function zoneColorRgb(name, isInternet) {
	const n = String(name || '').toLowerCase();
	if (n === 'lan' || n.indexOf('lan') === 0) return '16, 185, 129';
	if (isInternet || n === 'wan' || n.indexOf('wan') === 0) return '239, 68, 68';
	if (n.indexOf('guest') >= 0 || n.indexOf('iot') >= 0 || n.indexOf('dmz') >= 0) return '245, 158, 11';
	if (n.indexOf('vpn') >= 0 || n.indexOf('wg') >= 0 || n.indexOf('tail') >= 0 || n.indexOf('tun') >= 0) return '99, 102, 241';
	if (n.indexOf('docker') >= 0) return '14, 165, 233';
	let hash = 0;
	for (let i = 0; i < n.length; i++)
		hash = ((hash << 5) - hash + n.charCodeAt(i)) | 0;
	return ZONE_PALETTE[Math.abs(hash) % ZONE_PALETTE.length];
}

function formatPortLabel(protos, portSpec) {
	const pStr = protos.join('/').toUpperCase();
	if (portSpec.any)
		return pStr === 'ALL' ? '全部协议 / 全部端口' : (pStr + ' 全部端口');
	return pStr + ' ' + portSpec.raw;
}

function ruleLabel(sec, fallbackPrefix) {
	if (sec && sec.name && String(sec.name).trim())
		return String(sec.name).trim();
	return fallbackPrefix + (sec && sec['.name'] ? ' (' + sec['.name'] + ')' : '');
}

function analyze(uciSections, networkInterfaces) {
	const sections = Array.isArray(uciSections) ? uciSections : [];
	const rawIfaces = Array.isArray(networkInterfaces) ? networkInterfaces : [];

	const defaultsSec = sections.find(function (s) { return s && s['.type'] === 'defaults'; }) || {};
	const synRaw = defaultsSec.synflood_protect != null
		? defaultsSec.synflood_protect
		: (defaultsSec.syn_flood != null ? defaultsSec.syn_flood : '0');
	const defaults = {
		input: normPolicy(defaultsSec.input, 'ACCEPT'),
		output: normPolicy(defaultsSec.output, 'ACCEPT'),
		forward: normPolicy(defaultsSec.forward, 'REJECT'),
		synFlood: String(synRaw) === '1',
		flowOffload: String(defaultsSec.flow_offloading_hw || '0') === '1'
			? 'hw'
			: (String(defaultsSec.flow_offloading || '0') === '1' ? 'sw' : 'none'),
		dropInvalid: String(defaultsSec.drop_invalid || '0') === '1'
	};

	const ifaceMap = {};
	const liveIfaces = [];
	for (let i = 0; i < rawIfaces.length; i++) {
		const raw = rawIfaces[i];
		if (!raw || !raw.interface) continue;
		const info = {
			name: String(raw.interface),
			up: !!raw.up,
			proto: String(raw.proto || '').toLowerCase(),
			device: String(raw.l3_device || raw.device || ''),
			rawDevice: String(raw.device || ''),
			ips: collectIps(raw),
			hasDefaultRoute: hasDefaultRoute(raw)
		};
		ifaceMap[info.name] = info;
		liveIfaces.push(info);
	}

	const zoneSecs = sections.filter(function (s) { return s && s['.type'] === 'zone' && s.name; });
	const zones = [];
	const zoneByName = {};
	const coveredIfaces = {};

	for (let i = 0; i < zoneSecs.length; i++) {
		const zs = zoneSecs[i];
		const zName = String(zs.name).trim();
		const netNames = toList(zs.network);
		const devPatterns = toList(zs.device);
		const masq = String(zs.masq || '0') === '1';
		const masq6 = String(zs.masq6 || '0') === '1';
		const mtuFix = String(zs.mtu_fix || '0') === '1';

		const networks = [];
		let hasUplinkRoute = false;
		for (let j = 0; j < netNames.length; j++) {
			const netName = netNames[j];
			coveredIfaces[netName] = zName;
			const rt = ifaceMap[netName] || null;
			if (rt && rt.hasDefaultRoute)
				hasUplinkRoute = true;
			networks.push({
				name: netName,
				up: rt ? rt.up : false,
				known: !!rt,
				proto: rt ? rt.proto : '',
				device: rt ? rt.device : '',
				ips: rt ? rt.ips : [],
				hasDefaultRoute: rt ? rt.hasDefaultRoute : false
			});
		}

		// Also mark interfaces matched via zone `device` option
		if (devPatterns.length > 0) {
			for (let j = 0; j < liveIfaces.length; j++) {
				const li = liveIfaces[j];
				const matched = devPatterns.some(function (pat) {
					return deviceMatchesPattern(li.device, pat) || deviceMatchesPattern(li.rawDevice, pat);
				});
				if (matched) {
					coveredIfaces[li.name] = zName;
					if (li.hasDefaultRoute)
						hasUplinkRoute = true;
				}
			}
		}

		const isInternet = masq || masq6 || /^wan($|[0-9_-])/i.test(zName) || hasUplinkRoute;
		const zone = {
			id: zs['.name'] || zName,
			name: zName,
			isInternet: isInternet,
			input: normPolicy(zs.input, defaults.input),
			output: normPolicy(zs.output, defaults.output),
			forward: normPolicy(zs.forward, defaults.forward),
			masq: masq,
			masq6: masq6,
			mtuFix: mtuFix,
			devices: devPatterns,
			networks: networks,
			forwardTo: [],
			forwardFrom: [],
			colorRgb: zoneColorRgb(zName, isInternet)
		};
		zones.push(zone);
		zoneByName[zName] = zone;
	}

	// Detect active unzoned interfaces
	const unzonedUplinks = [];
	const unzonedOther = [];
	for (let i = 0; i < liveIfaces.length; i++) {
		const li = liveIfaces[i];
		if (!li.up || li.name === 'loopback' || li.device === 'lo')
			continue;
		if (coveredIfaces[li.name])
			continue;
		const looksLikeUplink = li.hasDefaultRoute
			|| !!UPLINK_PROTOS[li.proto]
			|| /^(wan|wwan|fm350|lte|5g|modem)/i.test(li.name);
		if (looksLikeUplink)
			unzonedUplinks.push(li);
		else
			unzonedOther.push(li);
	}

	const disabled = [];
	const ignored = [];
	const alerts = [];

	// Process forwardings
	const fwdSecs = sections.filter(function (s) { return s && s['.type'] === 'forwarding'; });
	for (let i = 0; i < fwdSecs.length; i++) {
		const f = fwdSecs[i];
		const label = ruleLabel(f, (f.src || '?') + ' → ' + (f.dest || '?'));
		if (!isEnabled(f)) {
			disabled.push({
				kind: 'forwarding',
				kindLabel: '区域转发',
				name: label,
				detail: (f.src || '*') + ' → ' + (f.dest || '*'),
				tab: 'zones',
				sectionId: f['.name'] || ''
			});
			continue;
		}
		if (!f.src || !f.dest || !zoneByName[f.src] || !zoneByName[f.dest]) {
			const missing = [];
			if (!f.src || !zoneByName[f.src]) missing.push('源区域 ' + (f.src || '(空)'));
			if (!f.dest || !zoneByName[f.dest]) missing.push('目标区域 ' + (f.dest || '(空)'));
			ignored.push({
				kind: 'forwarding',
				kindLabel: '区域转发',
				name: label,
				reason: '引用了不存在的防火墙区域：' + missing.join('、'),
				tab: 'zones',
				sectionId: f['.name'] || ''
			});
			continue;
		}
		if (zoneByName[f.src].forwardTo.indexOf(f.dest) < 0)
			zoneByName[f.src].forwardTo.push(f.dest);
		if (zoneByName[f.dest].forwardFrom.indexOf(f.src) < 0)
			zoneByName[f.dest].forwardFrom.push(f.src);
	}

	// Zone & default policy risk checks
	if (defaults.forward === 'ACCEPT') {
		alerts.push({
			severity: 'warning',
			code: 'default-forward-accept',
			title: '全局默认转发策略为 ACCEPT',
			detail: '未显式配置的区域间流量默认将被放行，建议将常规设置中的「转发」调整为 REJECT 或 DROP。',
			target: 'defaults.forward',
			tab: 'zones'
		});
	}

	for (let i = 0; i < zones.length; i++) {
		const z = zones[i];
		if (!z.isInternet) continue;
		if (z.input === 'ACCEPT') {
			alerts.push({
				severity: 'critical',
				code: 'wan-input-accept',
				title: '外网区域「' + z.name + '」入站策略为 ACCEPT',
				detail: '公网可直接访问路由器本机所有监听服务（SSH、LuCI Web、DNS 等），极易遭暴力破解与入侵，请立即改为 REJECT 或 DROP。',
				target: 'zone:' + z.name,
				tab: 'zones'
			});
		}
		if (z.forward === 'ACCEPT') {
			alerts.push({
				severity: 'warning',
				code: 'wan-forward-accept',
				title: '外网区域「' + z.name + '」转发策略为 ACCEPT',
				detail: '允许来自外网区域的数据包尝试转发至其他区域，建议收紧为 REJECT 或 DROP。',
				target: 'zone:' + z.name,
				tab: 'zones'
			});
		}
	}

	for (let i = 0; i < unzonedUplinks.length; i++) {
		const ui = unzonedUplinks[i];
		alerts.push({
			severity: 'critical',
			code: 'unzoned-uplink',
			title: '活跃外网接口「' + ui.name + '」未绑定防火墙区域',
			detail: '接口 ' + ui.name + (ui.device ? ' (' + ui.device + ')' : '') + ' 已上线' + (ui.hasDefaultRoute ? '并承载默认路由' : '') + '，但未加入 wan 等外网区域，将退回到全局默认策略（当前入站 ' + defaults.input + '）且不会执行 NAT 伪装。',
			target: 'iface:' + ui.name,
			tab: 'zones'
		});
	}

	// Build set of internet-facing L3/L2 devices for device-scoped rule evaluation (e.g. Open-Box TUN device='openbox-tun')
	const internetDevices = [];
	const internetDevSeen = {};
	function addInetDev(d) {
		if (!d || internetDevSeen[d]) return;
		internetDevSeen[d] = true;
		internetDevices.push(d);
	}
	for (let i = 0; i < zones.length; i++) {
		const z = zones[i];
		if (!z.isInternet) continue;
		for (let j = 0; j < z.networks.length; j++) {
			addInetDev(z.networks[j].device);
		}
		for (let j = 0; j < z.devices.length; j++) {
			addInetDev(z.devices[j]);
		}
	}
	for (let i = 0; i < unzonedUplinks.length; i++) {
		addInetDev(unzonedUplinks[i].device);
		addInetDev(unzonedUplinks[i].rawDevice);
	}

	function ruleDeviceHitsInternet(rule) {
		const devs = toList(rule.device);
		if (!devs.length) return null; // Not device-scoped
		const dir = String(rule.direction || 'in').trim().toLowerCase();
		if (dir === 'out') return null; // Output device constraint does not restrict ingress
		for (let i = 0; i < devs.length; i++) {
			const d = devs[i];
			for (let j = 0; j < internetDevices.length; j++) {
				if (deviceMatchesPattern(d, internetDevices[j]) || deviceMatchesPattern(internetDevices[j], d))
					return true;
			}
			if (/^(wan|wwan|ppp|lte|5g)/i.test(d))
				return true;
		}
		return false;
	}

	// Process traffic rules (UCI rule)
	const userRouterRules = [];
	const standardRouterRules = [];
	const ruleSecs = sections.filter(function (s) { return s && s['.type'] === 'rule'; });

	for (let i = 0; i < ruleSecs.length; i++) {
		const r = ruleSecs[i];
		const name = ruleLabel(r, '通信规则');
		if (!isEnabled(r)) {
			disabled.push({
				kind: 'rule',
				kindLabel: '通信规则',
				name: name,
				detail: (r.src || '本机') + ' → ' + (r.dest || '路由器本机') + (r.dest_port ? ' :' + toList(r.dest_port).join(',') : ''),
				tab: 'rules',
				sectionId: r['.name'] || ''
			});
			continue;
		}

		// Validate zone references
		const badZones = [];
		if (r.src && r.src !== '*' && !zoneByName[r.src])
			badZones.push('源区域 ' + r.src);
		if (r.dest && r.dest !== '*' && !zoneByName[r.dest])
			badZones.push('目标区域 ' + r.dest);
		if (badZones.length > 0) {
			ignored.push({
				kind: 'rule',
				kindLabel: '通信规则',
				name: name,
				reason: 'fw4 将忽略此规则（' + badZones.join('、') + ' 不存在）',
				tab: 'rules',
				sectionId: r['.name'] || ''
			});
			continue;
		}

		const target = normTarget(r.target, 'ACCEPT');
		if (target !== 'ACCEPT')
			continue;

		const srcZone = r.src ? zoneByName[r.src] : null;
		const devInternet = ruleDeviceHitsInternet(r);
		const fromInternet = (devInternet !== null)
			? devInternet
			: ((r.src === '*') || !!(srcZone && srcZone.isInternet));
		const toRouter = !r.dest;

		if (fromInternet && toRouter) {
			const portSpec = parsePortSpec(r.dest_port);
			const defaultProtos = portSpec.any ? ['all'] : ['tcp', 'udp'];
			const protos = normProtos(r.proto, defaultProtos);
			const sensitive = findSensitivePorts(protos, portSpec);
			const housekeeping = isHousekeepingRule(r, protos, portSpec);

			const item = {
				id: r['.name'] || '',
				name: name,
				src: r.src || '*',
				family: r.family || 'any',
				protos: protos,
				portSpec: portSpec,
				portLabel: formatPortLabel(protos, portSpec),
				srcIp: toList(r.src_ip).join(', '),
				sensitive: sensitive,
				housekeeping: housekeeping,
				tab: 'rules'
			};

			if (housekeeping) {
				standardRouterRules.push(item);
			} else {
				userRouterRules.push(item);
				if (sensitive.length > 0) {
					const hasCrit = sensitive.some(function (s) { return s.severity === 'critical'; });
					const portNames = sensitive.map(function (s) {
						return s.port ? (s.name + '/' + s.port) : s.name;
					}).join('、');
					alerts.push({
						severity: hasCrit ? 'critical' : 'warning',
						code: 'router-admin-exposed',
						title: '路由器本机敏感服务暴露到公网（' + portNames + '）',
						detail: '规则「' + name + '」允许来自 ' + (r.src === '*' ? '任意区域' : '外网区域 ' + r.src) + ' 的流量访问本机 ' + item.portLabel + (item.srcIp ? '（限制源 IP：' + item.srcIp + '）' : '（未限制来源 IP）') + '。',
						target: 'rule:' + name,
						tab: 'rules'
					});
				}
			}
		}
	}

	// Process port forwards (UCI redirect)
	const forwards = [];
	const redirSecs = sections.filter(function (s) { return s && s['.type'] === 'redirect'; });

	for (let i = 0; i < redirSecs.length; i++) {
		const rd = redirSecs[i];
		const name = ruleLabel(rd, '端口转发');
		const target = normTarget(rd.target, 'DNAT');

		if (!isEnabled(rd)) {
			disabled.push({
				kind: 'redirect',
				kindLabel: target === 'SNAT' ? 'NAT 规则' : '端口转发',
				name: name,
				detail: (rd.src_dport ? ':' + rd.src_dport : '') + (rd.dest_ip ? ' → ' + rd.dest_ip + (rd.dest_port ? ':' + rd.dest_port : '') : ''),
				tab: target === 'SNAT' ? 'snats' : 'forwards',
				sectionId: rd['.name'] || ''
			});
			continue;
		}

		if (target === 'SNAT') {
			if (!rd.dest || !zoneByName[rd.dest] || !rd.src_dip) {
				ignored.push({
					kind: 'redirect',
					kindLabel: 'NAT 规则',
					name: name,
					reason: 'SNAT 缺少有效目标区域或源重写地址（src_dip），fw4 将跳过',
					tab: 'snats',
					sectionId: rd['.name'] || ''
				});
			}
			continue;
		}

		// DNAT validation
		const problems = [];
		if (!rd.src) problems.push('未设置源区域');
		else if (rd.src !== '*' && !zoneByName[rd.src]) problems.push('源区域 ' + rd.src + ' 不存在');
		if (rd.dest && !zoneByName[rd.dest]) problems.push('目标区域 ' + rd.dest + ' 不存在');
		if (!rd.dest_ip && !rd.dest_port) problems.push('缺少目标内网 IP 与端口');

		if (problems.length > 0) {
			ignored.push({
				kind: 'redirect',
				kindLabel: '端口转发',
				name: name,
				reason: 'fw4 将忽略此转发（' + problems.join('、') + '）',
				tab: 'forwards',
				sectionId: rd['.name'] || ''
			});
			continue;
		}

		const srcZone = rd.src ? zoneByName[rd.src] : null;
		const fromInternet = (rd.src === '*') || !!(srcZone && srcZone.isInternet);
		if (!fromInternet)
			continue;

		const protos = normProtos(rd.proto, ['tcp', 'udp']);
		const extPortSpec = parsePortSpec(rd.src_dport);
		const intPortRaw = rd.dest_port ? toList(rd.dest_port).join(', ') : extPortSpec.raw;
		const intPortSpec = parsePortSpec(intPortRaw);
		const sensitive = findSensitivePorts(protos, intPortSpec).length > 0
			? findSensitivePorts(protos, intPortSpec)
			: findSensitivePorts(protos, extPortSpec);

		const fwdItem = {
			id: rd['.name'] || '',
			name: name,
			src: rd.src,
			dest: rd.dest || '',
			protos: protos,
			extPort: extPortSpec.any ? '全部端口' : extPortSpec.raw,
			destIp: rd.dest_ip || '路由器本机',
			destPort: intPortRaw || (extPortSpec.any ? '同外部端口' : extPortSpec.raw),
			reflection: String(rd.reflection !== undefined ? rd.reflection : '1') !== '0',
			srcIp: toList(rd.src_ip).join(', '),
			sensitive: sensitive,
			tab: 'forwards'
		};
		forwards.push(fwdItem);

		if (sensitive.length > 0) {
			const crit = sensitive.some(function (s) {
				return s.port === 0 || s.port === 23 || s.port === 139 || s.port === 445 || s.port === 3389 || s.port === 5900;
			});
			const pNames = sensitive.map(function (s) {
				return s.port ? (s.name + '/' + s.port) : s.name;
			}).join('、');
			alerts.push({
				severity: crit ? 'critical' : 'warning',
				code: 'forward-sensitive-port',
				title: '公网端口转发暴露敏感内网服务（' + pNames + '）',
				detail: '转发「' + name + '」将 ' + rd.src + ' :' + fwdItem.extPort + ' 映射至内网 ' + fwdItem.destIp + (fwdItem.destPort ? ':' + fwdItem.destPort : '') + '，请确认目标主机已加固认证。',
				target: 'redirect:' + name,
				tab: 'forwards'
			});
		}
	}

	// Process custom includes
	const customIncludes = [];
	const incSecs = sections.filter(function (s) { return s && s['.type'] === 'include'; });
	for (let i = 0; i < incSecs.length; i++) {
		const inc = incSecs[i];
		if (!isEnabled(inc)) {
			disabled.push({
				kind: 'include',
				kindLabel: '自定义脚本',
				name: inc.path || ruleLabel(inc, '自定义包含'),
				detail: inc.type || 'script',
				tab: 'custom',
				sectionId: inc['.name'] || ''
			});
			continue;
		}
		if (inc.path) {
			customIncludes.push({
				path: String(inc.path),
				type: String(inc.type || 'script'),
				position: String(inc.position || '')
			});
		}
	}

	// Sort alerts: critical first, then warning
	const sevOrder = { critical: 0, warning: 1, info: 2 };
	alerts.sort(function (a, b) {
		return (sevOrder[a.severity] || 9) - (sevOrder[b.severity] || 9);
	});

	const critCount = alerts.filter(function (a) { return a.severity === 'critical'; }).length;
	const warnCount = alerts.filter(function (a) { return a.severity === 'warning'; }).length;
	const health = critCount > 0 ? 'danger' : (warnCount > 0 ? 'warn' : 'safe');

	return {
		defaults: defaults,
		summary: {
			health: health,
			criticalCount: critCount,
			warningCount: warnCount,
			zoneCount: zones.length,
			internetZoneCount: zones.filter(function (z) { return z.isInternet; }).length,
			openRouterCount: userRouterRules.length,
			standardRuleCount: standardRouterRules.length,
			forwardCount: forwards.length,
			disabledCount: disabled.length,
			ignoredCount: ignored.length,
			unzonedUplinkCount: unzonedUplinks.length,
			flowOffload: defaults.flowOffload,
			synFlood: defaults.synFlood
		},
		alerts: alerts,
		exposures: {
			toRouter: userRouterRules,
			standardRules: standardRouterRules,
			forwards: forwards,
			customIncludes: customIncludes
		},
		zones: zones,
		unzonedUplinks: unzonedUplinks,
		unzonedOther: unzonedOther,
		inactive: {
			disabled: disabled,
			ignored: ignored
		}
	};
}

return baseclass.extend({
	analyze: analyze,
	parsePortSpec: parsePortSpec,
	findSensitivePorts: findSensitivePorts,
	toList: toList
});
