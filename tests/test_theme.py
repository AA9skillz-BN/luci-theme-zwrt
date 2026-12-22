"""Automated regression tests for standalone luci-theme-zwrt package."""
import gzip
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
UCODE = os.environ.get("UCODE_TEST_BIN") or shutil.which("ucode")

CSS_LAYERS = (
    "tokens",
    "base",
    "layout",
    "navigation",
    "container",
    "components",
    "background",
    "wallpaper",
    "dark",
    "firewall",
    "icons",
    "responsive",
    "login",
)


class ZwrtThemePackageTests(unittest.TestCase):
    def test_makefile_assets_acl_menu_and_screenshots(self):
        makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
        self.assertIn("PKG_NAME:=luci-theme-zwrt", makefile)
        for token in (
            "/etc/config/zwrt",
            "30_luci-theme-zwrt",
            "zwrt-theme.uc",
            "config.uc",
            "menu-zwrt.js",
            "settings.js",
            "firewall.js",
            "fw-audit.js",
            "nft-model.js",
            "nft-flow.js",
            "zw-ui.js",
            "zw-ui.js.gz",
            "zwrt.min.css",
            "zwrt.min.css.gz",
            "menu-zwrt.js.gz",
            "favicon.svg",
        ):
            self.assertIn(token, makefile)

        for layer in CSS_LAYERS:
            self.assertTrue((ROOT / f"htdocs/luci-static/zwrt/css/{layer}.css").is_file(), layer)
            self.assertIn(layer, makefile)

        menu = json.loads((ROOT / "root/usr/share/luci/menu.d/luci-theme-zwrt.json").read_text(encoding="utf-8"))
        entry = menu["admin/system/zwrt"]
        self.assertEqual(entry["action"]["type"], "view")
        self.assertEqual(entry["action"]["path"], "zwrt/settings")
        self.assertEqual(entry["depends"]["acl"], ["luci-theme-zwrt"])

        fw_entry = menu["admin/network/firewall/overview"]
        self.assertEqual(fw_entry["order"], 5)
        self.assertEqual(fw_entry["action"]["type"], "view")
        self.assertEqual(fw_entry["action"]["path"], "zwrt/firewall")
        self.assertEqual(fw_entry["depends"]["acl"], ["luci-app-firewall"])

        acl = json.loads((ROOT / "root/usr/share/rpcd/acl.d/luci-theme-zwrt.json").read_text(encoding="utf-8"))
        grant = acl["luci-theme-zwrt"]
        self.assertIn("wp_list", grant["read"]["ubus"]["luci.zwrt_theme"])
        self.assertIn("save", grant["write"]["ubus"]["luci.zwrt_theme"])
        self.assertIn("upload", grant["write"]["ubus"]["cgi-io"])
        self.assertIn("write", grant["write"]["file"]["/www/luci-static/zwrt/wallpapers/*"])

        for png in (ROOT / "docs/screenshots").glob("*.png"):
            self.assertTrue(png.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), f"corrupt PNG header: {png.name}")

    @unittest.skipUnless(shutil.which("make"), "GNU make required")
    def test_openwrt_buildpackage_make_install_executes_cleanly(self):
        """Simulate OpenWrt's $(eval $(call BuildPackage,...)) double-expansion on Makefile install."""
        rules_mk = (
            "INCLUDE_DIR:=$(TOPDIR)/include\n"
            "BUILD_DIR:=$(TOPDIR)/build\n"
            "INSTALL_DIR:=install -d -m0755\n"
            "INSTALL_DATA:=install -m0644\n"
            "INSTALL_CONF:=install -m0600\n"
            "INSTALL_BIN:=install -m0755\n"
        )
        package_mk = (
            "PKG_BUILD_DIR:=$(BUILD_DIR)/$(PKG_NAME)-$(PKG_VERSION)\n"
            "define BuildPackage\n"
            "  .PHONY: ci-install\n"
            "  ci-install:\n"
            "\t$(call Build/Prepare)\n"
            "\t$(call Build/Compile)\n"
            "\tmkdir -p $(DEST_ROOT)\n"
            "\t$(call Package/$(1)/install,$(DEST_ROOT))\n"
            "endef\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            top = Path(tmp)
            (top / "include").mkdir()
            (top / "rules.mk").write_text(rules_mk, encoding="utf-8")
            (top / "include/package.mk").write_text(package_mk, encoding="utf-8")
            dest = top / "rootfs"
            res = subprocess.run(
                ["make", "--no-print-directory", f"TOPDIR={top}", f"DEST_ROOT={dest}", "ci-install"],
                cwd=ROOT,
                capture_output=True,
                text=True,
            )
            self.assertEqual(res.returncode, 0, f"make install failed:\n{res.stdout}\n{res.stderr}")
            for layer in CSS_LAYERS:
                installed = dest / f"www/luci-static/zwrt/css/{layer}.css"
                source = ROOT / f"htdocs/luci-static/zwrt/css/{layer}.css"
                self.assertTrue(installed.is_file(), f"missing installed CSS layer: {layer}.css")
                self.assertEqual(installed.read_bytes(), source.read_bytes(), layer)
            self.assertTrue((dest / "www/luci-static/zwrt/wallpapers").is_dir())
            self.assertTrue((dest / "www/luci-static/zwrt/zwrt.min.css").is_file())
            self.assertTrue((dest / "www/luci-static/zwrt/zwrt.min.css.gz").is_file())
            self.assertTrue((dest / "www/luci-static/zwrt/zw-ui.js.gz").is_file())
            self.assertTrue((dest / "www/luci-static/resources/menu-zwrt.js").is_file())
            self.assertTrue((dest / "www/luci-static/resources/menu-zwrt.js.gz").is_file())
            self.assertTrue((dest / "www/luci-static/resources/view/zwrt/settings.js").is_file())
            self.assertTrue((dest / "www/luci-static/resources/view/zwrt/firewall.js").is_file())
            self.assertTrue((dest / "www/luci-static/resources/zwrt-theme/fw-audit.js").is_file())
            self.assertTrue((dest / "www/luci-static/resources/zwrt-theme/nft-model.js").is_file())
            self.assertTrue((dest / "www/luci-static/resources/zwrt-theme/nft-flow.js").is_file())
            uci_def = dest / "etc/uci-defaults/30_luci-theme-zwrt"
            self.assertTrue(uci_def.is_file())
            if os.name != "nt":
                self.assertTrue(uci_def.stat().st_mode & 0o111)

    def test_single_container_bridge_and_frontend_invariants(self):
        container_css = (ROOT / "htdocs/luci-static/zwrt/css/container.css").read_text(encoding="utf-8")
        m = re.search(r"^\.zw-view\s*\{([^}]*)\}", container_css, flags=re.M | re.S)
        self.assertIsNotNone(m)
        self.assertNotIn("backdrop-filter", m.group(1))
        self.assertNotRegex(m.group(1), r"overflow\s*:\s*(hidden|clip)")

        tokens_css = (ROOT / "htdocs/luci-static/zwrt/css/tokens.css").read_text(encoding="utf-8")
        for token in (
            "--surface:",
            "--surface-sunken:",
            "--hairline:",
            "--brand:",
            "--success:",
            "--warning:",
            "--danger:",
            "--radius-base:",
            'data-accent="teal"',
            'data-accent="violet"',
            'data-accent="emerald"',
            'data-accent="amber"',
        ):
            self.assertIn(token, tokens_css)

        components_css = (ROOT / "htdocs/luci-static/zwrt/css/components.css").read_text(encoding="utf-8")
        self.assertIn(".cbi-tooltip:empty", components_css)
        self.assertIn(".cbi-tooltip-container:hover > .cbi-tooltip", components_css)
        self.assertIn("visibility: hidden;", components_css)
        self.assertIn(".btn.cbi-button-apply", components_css)
        # Closed .cbi-dropdown > ul:not(.dropdown) contract (LuCI ui.js omits .preview until opened)
        self.assertIn(".cbi-dropdown > ul:not(.dropdown) > li[display]", components_css)
        self.assertIn(".cbi-dropdown[empty] > ul:not(.dropdown)", components_css)
        self.assertIn(".cbi-dropdown > .more", components_css)
        self.assertIn(".cbi-dropdown[open] > ul.dropdown > li.focus", components_css)
        self.assertIn(".cbi-dropdown[multiple][open] > ul.dropdown > li > form", components_css)
        self.assertIn(".cbi-dropdown[open] > ul.dropdown > li .hide-open", components_css)
        self.assertIn(".cbi-dropdown[open] > ul.dropdown > li div.hide-close", components_css)
        self.assertIn("input.cbi-section-filter", components_css)
        # Never override LuCI ui.js dynamic maxHeight on open dropdowns
        self.assertNotIn("max-height: min(340px, 55vh) !important", components_css)
        # Never force .cbi-dropdown or .cbi-dynlist into generic field flex wrapper
        self.assertIn(":not(.cbi-dropdown):not(.cbi-dynlist)", components_css)
        # Interfaces & Firewall layout contracts
        self.assertIn(".zone-forwards", components_css)
        self.assertIn(".zonebadge.zonebadge-empty", components_css)
        self.assertIn(".ifacebox-head[style*=\"--zone-color-rgb\"]", components_css)
        self.assertIn("div.table > .tr.placeholder", components_css)
        m_iface = re.search(r"^\.ifacebox\s*\{([^}]*)\}", components_css, flags=re.M | re.S)
        self.assertIsNotNone(m_iface)
        self.assertIn("overflow: visible", m_iface.group(1))

        dark_css = (ROOT / "htdocs/luci-static/zwrt/css/dark.css").read_text(encoding="utf-8")
        self.assertIn('.zonebadge[style*="--zone-color-rgb"]', dark_css)
        self.assertIn('.ifacebox-head[style*="--zone-color-rgb"]', dark_css)

        header_ut = (ROOT / "ucode/template/themes/zwrt/header.ut").read_text(encoding="utf-8")
        self.assertIn("data-darkmode", header_ut)
        self.assertIn("/zwrt.min.css?v={{ ZWRT_ASSET_REV }}", header_ut)
        self.assertEqual(header_ut.count('rel="stylesheet"'), 2, "header.ut should load single bundled zwrt.min.css (+ optional dispatched.css)")

        # Verify bundled CSS and precompressed .gz sidecars are in sync and valid
        bundle_chk = subprocess.run(
            ["python3", str(ROOT / "scripts/build_bundle.py"), "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        self.assertEqual(bundle_chk.returncode, 0, bundle_chk.stdout + bundle_chk.stderr)
        for rel in (
            "htdocs/luci-static/zwrt/zwrt.min.css",
            "htdocs/luci-static/zwrt/zw-ui.js",
            "htdocs/luci-static/resources/menu-zwrt.js",
        ):
            raw = (ROOT / rel).read_bytes()
            gz = (ROOT / (rel + ".gz")).read_bytes()
            self.assertEqual(gzip.decompress(gz), raw, f"gzip mismatch: {rel}.gz")
            self.assertLess(len(gz), len(raw), f"gzip should compress {rel}")

        sysauth_ut = (ROOT / "ucode/template/themes/zwrt/sysauth.ut").read_text(encoding="utf-8")
        self.assertIn("luci_magic", sysauth_ut)
        self.assertNotIn(".disabled = true", sysauth_ut)

        menu_js = (ROOT / "htdocs/luci-static/resources/menu-zwrt.js").read_text(encoding="utf-8")
        self.assertIn("rootNode", menu_js)
        self.assertIn("i >= 2", menu_js)
        self.assertIn("zw-menu-tree-v1", menu_js)
        self.assertIn("_cmdInited", menu_js)
        for token in (
            "zw-pins-v1",
            "zw-recent-v1",
            "zw-density",
            "renderMobileDock",
            "renderPinned",
            "buildQuickActions",
            "aria-activedescendant",
            "trapTab",
            "_cmdOpener",
        ):
            self.assertIn(token, menu_js)

        ui_js = (ROOT / "htdocs/luci-static/zwrt/zw-ui.js").read_text(encoding="utf-8")
        for token in ("zw-sticky-actions", "zw-has-unsaved", "zw-unsaved-pill", "uci-changes"):
            self.assertIn(token, ui_js)

        for token in ("zw-density", "zw-pinned-wrap", "zw-density-toggle"):
            self.assertIn(token, header_ut)

        footer_ut = (ROOT / "ucode/template/themes/zwrt/footer.ut").read_text(encoding="utf-8")
        for token in ("zw-mobile-dock", "zw-cmd-clear", "zw-cmd-foot", 'aria-controls="zw-cmd-list"'):
            self.assertIn(token, footer_ut)

        self.assertIn('data-density="compact"', tokens_css)
        for v15_token in (
            "--zw-btn-shadow:",
            "--zw-btn-primary-bg:",
            "--zw-input-shadow:",
            "--zw-focus-ring:",
            "HarmonyOS Sans SC",
            "JetBrains Mono",
        ):
            self.assertIn(v15_token, tokens_css)
        base_css = (ROOT / "htdocs/luci-static/zwrt/css/base.css").read_text(encoding="utf-8")
        self.assertIn("tabular-nums slashed-zero", base_css)
        self.assertIn("text-wrap: balance", base_css)
        self.assertIn("font-variant-numeric: tabular-nums", components_css)
        self.assertIn("--zw-row-hover:", tokens_css)
        self.assertIn("@media (hover: hover)", components_css)
        self.assertIn("inset 2px 0 0 var(--zw-accent)", components_css)
        self.assertTrue((ROOT / "design-system/zwrt-theme/MASTER.md").is_file())
        icons_css = (ROOT / "htdocs/luci-static/zwrt/css/icons.css").read_text(encoding="utf-8")
        self.assertIn('img[src*="/icons/"]', icons_css)
        self.assertIn("width=%2224%22%20height=%2224%22", icons_css)
        self.assertNotIn('img[src$="/icons/', icons_css)
        base_css = (ROOT / "htdocs/luci-static/zwrt/css/base.css").read_text(encoding="utf-8")
        self.assertIn("scroll-padding-bottom", base_css)
        self.assertIn("prefers-reduced-motion", base_css)
        self.assertIn(".zw-sticky-actions", container_css)
        self.assertIn(".zw-unsaved-pill", container_css)
        nav_css = (ROOT / "htdocs/luci-static/zwrt/css/navigation.css").read_text(encoding="utf-8")
        self.assertIn(".zw-pinned-wrap", nav_css)
        self.assertIn(".zw-pin-btn", nav_css)
        resp_css = (ROOT / "htdocs/luci-static/zwrt/css/responsive.css").read_text(encoding="utf-8")
        self.assertIn(".zw-mobile-dock", resp_css)
        self.assertIn("env(safe-area-inset-bottom", resp_css)
        self.assertIn("min-height: 48px", resp_css)

        fw_js = (ROOT / "htdocs/luci-static/resources/view/zwrt/firewall.js").read_text(encoding="utf-8")
        self.assertIn("zw-fw-overview-v1", fw_js)
        self.assertIn("typeof sessionStorage", fw_js)

        res = subprocess.run(["sh", "-n", str(ROOT / "root/etc/uci-defaults/30_luci-theme-zwrt")], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)

        if NODE:
            for rel in (
                "htdocs/luci-static/resources/menu-zwrt.js",
                "htdocs/luci-static/zwrt/zw-ui.js",
                "htdocs/luci-static/resources/view/zwrt/settings.js",
                "htdocs/luci-static/resources/view/zwrt/firewall.js",
                "htdocs/luci-static/resources/zwrt-theme/fw-audit.js",
                "htdocs/luci-static/resources/zwrt-theme/nft-model.js",
                "htdocs/luci-static/resources/zwrt-theme/nft-flow.js",
            ):
                js_res = subprocess.run([NODE, "--check", str(ROOT / rel)], capture_output=True, text=True)
                self.assertEqual(js_res.returncode, 0, f"{rel}: {js_res.stderr}")

            fw_test = subprocess.run([NODE, str(ROOT / "tests/test_firewall_models.mjs")], capture_output=True, text=True)
            self.assertEqual(fw_test.returncode, 0, f"test_firewall_models.mjs:\n{fw_test.stdout}\n{fw_test.stderr}")

        icons_css = (ROOT / "htdocs/luci-static/zwrt/css/icons.css").read_text(encoding="utf-8")
        self.assertIn(':root[data-theme="dark"] img[src*="/icons/ethernet.svg"]', icons_css)
        self.assertIn('img[src*="/icons/signal-075-100.svg"]', icons_css)
        self.assertNotIn("currentColor", icons_css)

        nft_flow_js = (ROOT / "htdocs/luci-static/resources/zwrt-theme/nft-flow.js").read_text(encoding="utf-8")
        self.assertIn("['--terse', '--json', 'list', 'ruleset']", nft_flow_js)

        # v2.5.0 polish contracts: optical hairline, pill switches, accordion, breadcrumbs, ⌘K accents, preview card
        self.assertIn("--zw-view-accent-line:", tokens_css)
        self.assertIn("--zw-radius-view: 18px;", tokens_css)
        self.assertIn(".zw-breadcrumb", container_css)
        self.assertIn('.cbi-checkbox > input[type="checkbox"]', components_css)
        self.assertIn(".zw-submenu-wrap", nav_css)
        bg_css = (ROOT / "htdocs/luci-static/zwrt/css/background.css").read_text(encoding="utf-8")
        self.assertIn("zw-aurora-drift-a", bg_css)
        self.assertIn('data-aurora-motion="off"', bg_css)
        login_css = (ROOT / "htdocs/luci-static/zwrt/css/login.css").read_text(encoding="utf-8")
        self.assertIn("color: var(--zw-accent-contrast);", login_css)
        self.assertIn("zw-shake", login_css)
        layout_css = (ROOT / "htdocs/luci-static/zwrt/css/layout.css").read_text(encoding="utf-8")
        self.assertIn(".zw-tel-fill", layout_css)
        self.assertIn(".zw-tel-spark-wrap", layout_css)
        self.assertIn(".zw-tel-spark-line", layout_css)
        self.assertIn(".zw-tel-spark-dot", layout_css)
        self.assertIn("prefers-reduced-motion", layout_css)
        self.assertIn(".zw-backtop", layout_css)
        self.assertIn(".zw-cmd-accents", layout_css)
        self.assertIn("zw-cmd-in", layout_css)
        self.assertIn("zw-breadcrumb", header_ut)
        self.assertIn("zw-tel-fill", header_ut)
        self.assertIn("zw-tel-spark", header_ut)
        self.assertIn("zw-tel-spark-area", header_ut)
        self.assertIn("zw-tel-spark-line", header_ut)
        self.assertIn("zw-tel-spark-dot", header_ut)
        self.assertIn("zw-backtop", footer_ut)
        self.assertIn("zw-cmd-accents", footer_ut)
        self.assertIn("renderBreadcrumb", menu_js)
        self.assertIn("ACCENT_META", menu_js)
        self.assertIn("setAccent", menu_js)
        self.assertIn("triggerDashQuickAction", menu_js)
        self.assertIn("zwrt:quick-action", menu_js)
        self.assertIn("zw-wifi", menu_js)
        self.assertIn("zw-led", menu_js)
        self.assertIn("zw-redial", menu_js)
        self.assertIn("maybePromptWizard", menu_js)
        self.assertIn("zw-wizard-checked", menu_js)
        self.assertIn("zwrt-wizard.modal", menu_js)
        self.assertIn("zwrt-ai.drawer", menu_js)
        self.assertIn("zwrt-store", menu_js)
        self.assertIn("system/zwrt-fix", menu_js)
        self.assertIn('[class*="zst-"]', menu_js)
        self.assertIn('[class*="zfx-"]', menu_js)
        self.assertIn("admin-zwrt-store", menu_js)
        self.assertIn("zw-tel-hist-v1", menu_js)
        self.assertIn("buildTelemetrySpark", menu_js)
        self.assertIn("stepTelemetryHistory", menu_js)
        self.assertIn("zw-tel-spark-line", menu_js)
        self.assertIn("cpu_total", menu_js)
        self.assertIn("cpu_idle", menu_js)
        rpcd_src_chk = (ROOT / "root/usr/share/rpcd/ucode/zwrt-theme.uc").read_text(encoding="utf-8")
        self.assertIn("cpu_total", rpcd_src_chk)
        self.assertIn("cpu_idle", rpcd_src_chk)
        self.assertNotIn("(?:", rpcd_src_chk)
        self.assertIn("PKG_VERSION:=2.7.0", (ROOT / "Makefile").read_text(encoding="utf-8"))
        self.assertIn("initBackToTop", ui_js)
        settings_js = (ROOT / "htdocs/luci-static/resources/view/zwrt/settings.js").read_text(encoding="utf-8")
        self.assertIn("zw-preview-card", settings_js)
        self.assertIn("aurora_motion", settings_js)
        wp_css = (ROOT / "htdocs/luci-static/zwrt/css/wallpaper.css").read_text(encoding="utf-8")
        self.assertIn(".zw-preview-card", wp_css)
        self.assertIn(".zw-pref-grid", wp_css)

    @unittest.skipUnless(NODE, "node runtime required")
    def test_telemetry_sparkline_logic_in_node(self):
        script = f"""
const fs = require('fs');
const assert = require('assert');
const src = fs.readFileSync('{ROOT / "htdocs/luci-static/resources/menu-zwrt.js"}', 'utf8');
const baseclass = {{ extend: (o) => o }};
const ui = {{}};
const rpc = {{ declare: () => () => Promise.resolve({{}}) }};
const mod = new Function('baseclass', 'ui', 'rpc', src)(baseclass, ui, rpc);

assert.strictEqual(typeof mod.buildTelemetrySpark, 'function');
assert.strictEqual(typeof mod.stepTelemetryHistory, 'function');
assert.strictEqual(typeof mod.loadTelemetryStore, 'function');
assert.strictEqual(typeof mod.saveTelemetryStore, 'function');

// 0 samples
const s0 = mod.buildTelemetrySpark([], 180, 20);
assert.strictEqual(s0.hasPoint, false);
assert.strictEqual(s0.lineD, '');

// 1 sample -> horizontal baseline
const s1 = mod.buildTelemetrySpark([{{ ts: 1000, v: 40 }}], 180, 20);
assert.strictEqual(s1.hasPoint, true);
assert.strictEqual(s1.lastX, 180);
assert.ok(s1.lineD.startsWith('M0,') && s1.lineD.includes('L180,'));
assert.ok(s1.areaD.endsWith('Z'));

// Multi-sample boundary inset check (0%, 50%, 100%)
const s3 = mod.buildTelemetrySpark([{{ ts: 1, v: 0 }}, {{ ts: 2, v: 50 }}, {{ ts: 3, v: 100 }}], 180, 20);
assert.strictEqual(s3.hasPoint, true);
assert.ok(s3.lineD.startsWith('M') && s3.areaD.endsWith('Z'));
assert.ok(s3.lastY >= 2.4 && s3.lastY <= 17.6, 'lastY out of inset bounds: ' + s3.lastY);
for (const m of s3.lineD.matchAll(/[ML]([0-9.]+),([0-9.]+)/g)) {{
	const y = Number(m[2]);
	assert.ok(y >= 2.4 && y <= 17.6, 'Y clipped: ' + y);
}}

// CPU delta, fallback on tick 1, stale pruning (>300s), cap at 16
let st = {{ prevCpu: null, samples: [{{ ts: 1000, v: 99 }}] }};
const t1 = mod.stepTelemetryHistory(st, {{ load1: '0.50', mem_pct: 40, cpu_total: 1000, cpu_idle: 800 }}, 400000);
assert.strictEqual(t1.cpuPct, null);
assert.strictEqual(st.samples.length, 1, 'stale sample >300s should be pruned');
assert.strictEqual(st.samples[0].v, 25);

const t2 = mod.stepTelemetryHistory(st, {{ load1: '0.60', mem_pct: 42, cpu_total: 1200, cpu_idle: 900 }}, 408000);
assert.strictEqual(t2.cpuPct, 50);
assert.strictEqual(st.samples.length, 2);
assert.strictEqual(st.samples[1].v, 50);

for (let i = 0; i < 20; i++) {{
	mod.stepTelemetryHistory(st, {{ load1: '0.20', mem_pct: 30, cpu_total: 1300 + i * 100, cpu_idle: 950 + i * 80 }}, 416000 + i * 8000);
}}
assert.strictEqual(st.samples.length, 16);

// Review Focus #4: unavailable / corrupted sessionStorage degrades cleanly
const brokenStorage = {{
	getItem: () => {{ throw new Error('SecurityError'); }},
	setItem: () => {{ throw new Error('QuotaExceededError'); }}
}};
const loadedBroken = mod.loadTelemetryStore(brokenStorage, 500000);
assert.deepStrictEqual(loadedBroken, {{ prevCpu: null, samples: [] }});
assert.doesNotThrow(() => mod.saveTelemetryStore(brokenStorage, st));

const corruptStorage = {{
	getItem: () => '{{not-valid-json',
	setItem: () => {{}}
}};
const loadedCorrupt = mod.loadTelemetryStore(corruptStorage, 500000);
assert.deepStrictEqual(loadedCorrupt, {{ prevCpu: null, samples: [] }});

const nanStorage = {{
	getItem: () => JSON.stringify({{ prevCpu: 'bad', samples: [{{ ts: 499000, v: 'NaN' }}, {{ ts: 499500, v: 42 }}] }}),
	setItem: () => {{}}
}};
const loadedNan = mod.loadTelemetryStore(nanStorage, 500000);
assert.strictEqual(loadedNan.prevCpu, null);
assert.strictEqual(loadedNan.samples.length, 1);
assert.strictEqual(loadedNan.samples[0].v, 42);

// Review Focus #4 (Critical #2): throwing sessionStorage getter must NOT abort initTelemetry()
let scheduledTimeout = 0;
let scheduledInterval = 0;
const fakeDom = {{
	'zw-telemetry': {{ hidden: true, classList: {{ toggle: () => {{}} }}, setAttribute: () => {{}} }},
	'zw-tel-text': {{ textContent: '' }},
	'zw-tel-fill': {{ style: {{}} }},
	'zw-tel-spark-line': {{ setAttribute: () => {{}} }},
	'zw-tel-spark-area': {{ setAttribute: () => {{}} }},
	'zw-tel-spark-dot': {{ setAttribute: () => {{}}, style: {{}} }}
}};
globalThis.window = {{
	setTimeout: () => {{ scheduledTimeout++; }},
	setInterval: () => {{ scheduledInterval++; }}
}};
globalThis.document = {{
	hidden: false,
	getElementById: (id) => fakeDom[id] || null,
	addEventListener: () => {{}}
}};
Object.defineProperty(globalThis, 'sessionStorage', {{
	configurable: true,
	get() {{ throw new Error('SecurityError: storage blocked'); }}
}});
try {{
	assert.doesNotThrow(() => mod.initTelemetry());
	assert.strictEqual(scheduledTimeout, 1, 'initTelemetry must still schedule initial tick');
	assert.strictEqual(scheduledInterval, 1, 'initTelemetry must still schedule polling interval');
}} finally {{
	delete globalThis.sessionStorage;
	delete globalThis.window;
	delete globalThis.document;
}}

console.log('THEME_SPARK_OK');
"""
        res = subprocess.run([NODE, "-e", script], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
        self.assertIn("THEME_SPARK_OK", res.stdout)

    @unittest.skipUnless(UCODE, "ucode runtime required")
    def test_ucode_modules_and_templates_compile(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)

            cfg_src = (ROOT / "root/usr/share/ucode/luci/zwrt/config.uc").read_text(encoding="utf-8")
            self.assertNotIn("export function", cfg_src)
            (tmp_dir / "zwrt_cfg_test.uc").write_text(
                re.sub(r"^\s*import .*?;$", "", cfg_src, flags=re.M),
                encoding="utf-8",
            )
            res = subprocess.run(
                [UCODE, "-L", str(tmp_dir), "-e", "import * as m from 'zwrt_cfg_test';"],
                capture_output=True,
                text=True,
            )
            self.assertEqual(res.returncode, 0, f"config.uc: {res.stderr}{res.stdout}")

            rpcd_src = (ROOT / "root/usr/share/rpcd/ucode/zwrt-theme.uc").read_text(encoding="utf-8")
            self.assertNotIn("export function", rpcd_src)
            rpcd_target = tmp_dir / "zwrt-theme.uc"
            rpcd_target.write_text(re.sub(r"^\s*import .*?;$", "", rpcd_src, flags=re.M), encoding="utf-8")
            res = subprocess.run([UCODE, "-c", str(rpcd_target)], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, f"zwrt-theme.uc: {res.stderr}{res.stdout}")

            # Execute telemetry() against mock fs.uc / uci.uc (no fs.so needed)
            mock_dir = tmp_dir / "mock_uc"
            mock_dir.mkdir()
            (mock_dir / "fs.uc").write_text(
                """'use strict';
function readfile(p) {
	if (p == '/proc/loadavg') return '0.24 0.18 0.12 1/90 42\\n';
	if (p == '/proc/meminfo') return 'MemTotal:       100000 kB\\nMemAvailable:    62000 kB\\n';
	if (p == '/proc/stat') return 'cpu  100 10 50 800 20 0 0 0 0 0\\ncpu0 50 5 25 400 10 0 0 0 0 0\\n';
	if (p == '/sys/class/hwmon/hwmon0/temp1_input') return '49200\\n';
	return null;
}
function lsdir(p) { return p == '/sys/class/hwmon' ? ['hwmon0'] : []; }
function stat(p) { return null; }
function mkdir(p) { return true; }
function unlink(p) { return true; }
function open(p, m) { return null; }
export { stat, lsdir, mkdir, unlink, open, readfile };
""",
                encoding="utf-8",
            )
            (mock_dir / "uci.uc").write_text(
                "'use strict';\nfunction cursor() { return { get_all: () => ({}), get: () => null, set: () => true, commit: () => true }; }\nexport { cursor };\n",
                encoding="utf-8",
            )
            tel_harness = tmp_dir / "run_tel.uc"
            tel_harness.write_text(
                f"'use strict';\nlet fn = loadfile('{ROOT / 'root/usr/share/rpcd/ucode/zwrt-theme.uc'}', {{ raw_mode: true }});\nlet mod = fn();\nprint(sprintf('%J\\n', mod['luci.zwrt_theme'].telemetry.call()));\n",
                encoding="utf-8",
            )
            tel_res = subprocess.run([UCODE, "-L", str(mock_dir), str(tel_harness)], capture_output=True, text=True)
            self.assertEqual(tel_res.returncode, 0, f"telemetry mock run: {tel_res.stderr}{tel_res.stdout}")
            tel_data = json.loads(tel_res.stdout)
            self.assertTrue(tel_data["ok"])
            self.assertEqual(tel_data["load1"], "0.24")
            self.assertEqual(tel_data["mem_pct"], 38)
            self.assertEqual(tel_data["temp_c"], 49)
            self.assertEqual(tel_data["cpu_total"], 980)
            self.assertEqual(tel_data["cpu_idle"], 820)

            for rel in (
                "ucode/template/themes/zwrt/header.ut",
                "ucode/template/themes/zwrt/footer.ut",
                "ucode/template/themes/zwrt/sysauth.ut",
            ):
                src = (ROOT / rel).read_text(encoding="utf-8")
                html_pos = src.find("<")
                if html_pos != -1:
                    self.assertNotRegex(src[html_pos:], r"^\s*import\s+", f"{rel}: import after HTML")
                target = tmp_dir / Path(rel).name
                target.write_text(re.sub(r"^\s*import .*?;$", "", src, flags=re.M), encoding="utf-8")
                res = subprocess.run([UCODE, "-T", "-c", str(target)], capture_output=True, text=True)
                self.assertEqual(res.returncode, 0, f"{rel}: {res.stderr}{res.stdout}")


if __name__ == "__main__":
    unittest.main()
