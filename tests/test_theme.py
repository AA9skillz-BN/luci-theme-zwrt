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
UCODE_LIB = os.environ.get("UCODE_LIB_DIR")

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
        self.assertIn("PKG_VERSION:=2.9.0", makefile)
        self.assertIn("+ucode-mod-fs", makefile)
        self.assertIn("+ucode-mod-uci", makefile)
        self.assertIn("Package/$(PKG_NAME)/prerm", makefile)
        self.assertIn("mediaurlbase", makefile)
        uci_defaults = (ROOT / "root/etc/uci-defaults/30_luci-theme-zwrt").read_text(encoding="utf-8")
        self.assertIn("zwrt.theme.density", uci_defaults)
        self.assertIn("zwrt.theme.aurora_motion", uci_defaults)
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
        self.assertIn("wp_commit", grant["write"]["ubus"]["luci.zwrt_theme"])
        self.assertIn("upload", grant["write"]["ubus"]["cgi-io"])
        self.assertNotIn("uci", grant["write"], "write.uci must be removed (all writes go via rpcd)")
        self.assertNotIn("/www/luci-static/zwrt/wallpapers/*", grant["write"].get("file", {}), "cgi-io must not write directly under /www")
        self.assertEqual(grant["write"]["file"].get("/tmp/zwrt-wp-stage.bin"), ["write"])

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
            self.assertTrue((dest / "www/luci-static/zwrt/manifest.webmanifest").is_file())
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
        self.assertIn("background-color:#fff", dark_css)
        self.assertIn("background-color: white", dark_css)

        manifest = json.loads((ROOT / "htdocs/luci-static/zwrt/manifest.webmanifest").read_text(encoding="utf-8"))
        purposes = [ic.get("purpose") for ic in manifest.get("icons", [])]
        self.assertIn("any", purposes, "manifest must declare dedicated purpose='any' icon")
        self.assertIn("maskable", purposes, "manifest must declare dedicated purpose='maskable' icon")
        self.assertNotIn("any maskable", purposes, "do not combine 'any maskable' in one manifest icon entry")

        self.assertIn('[data-amoled="true"]', tokens_css)
        self.assertIn("#000000", tokens_css)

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
        for token in ("zw-mobile-dock", "zw-cmd-clear", "zw-cmd-foot", 'aria-controls="zw-cmd-list"', 'aria-expanded="false"'):
            self.assertIn(token, footer_ut)
        self.assertNotIn('aria-expanded="true"', footer_ut)

        # Static musl POSIX ERE & security hygiene across all .uc and .ut files
        for rel in (
            "root/usr/share/ucode/luci/zwrt/config.uc",
            "root/usr/share/rpcd/ucode/zwrt-theme.uc",
            "ucode/template/themes/zwrt/header.ut",
            "ucode/template/themes/zwrt/sysauth.ut",
            "ucode/template/themes/zwrt/footer.ut",
        ):
            src_txt = (ROOT / rel).read_text(encoding="utf-8")
            self.assertNotRegex(src_txt, r"/[^/\n]*\\[bsdw]", f"{rel} must not use GNU regex escapes on musl")
            if rel.endswith(".uc"):
                self.assertNotRegex(src_txt, r"\bfinally\b", f"{rel} must not use try/finally (unsupported in ucode)")
        self.assertIn("safeJson(", header_ut)
        self.assertIn("data-amoled", header_ut)
        self.assertIn("charAt(0) !== '/'", header_ut)
        self.assertIn("entityencode(field.name", sysauth_ut)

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
        self.assertIn("env(safe-area-inset-top", resp_css)
        self.assertIn("env(safe-area-inset-left", resp_css)
        self.assertIn("env(safe-area-inset-right", resp_css)
        self.assertNotIn("blur(min(", resp_css, "blur(min(...)) is unsupported in CSS filters")
        self.assertIn("min-height: 48px", resp_css)

        fw_js = (ROOT / "htdocs/luci-static/resources/view/zwrt/firewall.js").read_text(encoding="utf-8")
        self.assertIn("zw-fw-overview-v1", fw_js)
        self.assertIn("safeSessionStorage", fw_js)
        self.assertIn("isConnected", fw_js)
        self.assertIn("防火墙配置加载失败", fw_js)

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
        self.assertIn("getStageSpotlightSet", nft_flow_js)
        self.assertIn("has-spotlight", nft_flow_js)
        self.assertIn("is-spot", nft_flow_js)
        fw_css = (ROOT / "htdocs/luci-static/zwrt/css/firewall.css").read_text(encoding="utf-8")
        self.assertIn(".zw-nft-pipeline.has-spotlight", fw_css)
        self.assertIn(".is-spot", fw_css)

        # v2.5.0 polish contracts: optical hairline, pill switches, accordion, breadcrumbs, ⌘K accents, preview card
        self.assertIn("--zw-view-accent-line:", tokens_css)
        self.assertIn("--zw-radius-view: 18px;", tokens_css)
        self.assertIn(".zw-breadcrumb", container_css)
        self.assertIn('.cbi-checkbox > input[type="checkbox"]', components_css)
        self.assertIn(".zw-submenu-wrap", nav_css)
        bg_css = (ROOT / "htdocs/luci-static/zwrt/css/background.css").read_text(encoding="utf-8")
        self.assertIn("zw-aurora-drift-a", bg_css)
        self.assertIn('data-aurora-motion="off"', bg_css)
        self.assertIn(':root[data-amoled="true"] .zw-backdrop-aurora', bg_css)
        login_css = (ROOT / "htdocs/luci-static/zwrt/css/login.css").read_text(encoding="utf-8")
        self.assertIn("color: var(--zw-accent-contrast);", login_css)
        self.assertIn("zw-shake", login_css)
        self.assertIn("env(safe-area-inset-top", login_css)
        self.assertNotIn("blur(42px)", login_css, "login card blur must be reduced <=24px for mobile GPUs")
        self.assertIn("blur(20px)", login_css)
        self.assertIn("requestAnimationFrame", ui_js)
        self.assertIn("setTimeout", nft_flow_js)
        for kw in ("zwrt-ota", "zwrt-files", "zwrt-pbr", "zwrt-behav", "zwrt-turboacc", "zwrt-fancontrol", "amoled", "aurora_motion", "safeSessionStorage", "hashchange"):
            self.assertIn(kw, menu_js, f"menu-zwrt.js missing {kw}")
        self.assertIn("ui.menu.load().then(", menu_js)
        self.assertIn(").catch(", menu_js)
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
        self.assertIn("from 'luci.zwrt.config'", rpcd_src_chk)
        self.assertNotIn("0755", rpcd_src_chk, "use decimal 493 instead of legacy octal 0755")
        self.assertIn("PKG_VERSION:=2.9.0", (ROOT / "Makefile").read_text(encoding="utf-8"))
        self.assertIn("window.location.hash === '#hot'", menu_js)
        self.assertIn("initBackToTop", ui_js)
        settings_js = (ROOT / "htdocs/luci-static/resources/view/zwrt/settings.js").read_text(encoding="utf-8")
        self.assertIn("zw-preview-card", settings_js)
        self.assertIn("aurora_motion", settings_js)
        self.assertIn("/tmp/zwrt-wp-stage.bin", settings_js)
        self.assertIn("wp_commit", settings_js)
        self.assertNotIn("/www/luci-static/zwrt/wallpapers/' + safeName", settings_js)
        self.assertNotIn("window.confirm(", settings_js, "use LuCI ui.showModal instead of blocking window.confirm")
        self.assertIn("512", settings_js)
        self.assertIn("amoled", settings_js)
        self.assertIn("window.zwTheme.setMode", settings_js)
        self.assertIn("window.zwrtConfig.wallpaper_enabled", settings_js)
        self.assertIn("timeout: 60000", settings_js)
        wp_css = (ROOT / "htdocs/luci-static/zwrt/css/wallpaper.css").read_text(encoding="utf-8")
        self.assertIn(".zw-preview-card", wp_css)
        self.assertIn(".zw-pref-grid", wp_css)

        # v2.9.0 semantic easing tokens, scoped ambient-motion off, and restrained tilt glare
        for tok in (
            "--zw-ease:",
            "--zw-ease-snap:",
            "--zw-ease-smooth:",
            "--zw-ease-spring:",
            "--zw-ease-exit:",
            "--zw-dur-fast: 120ms;",
            "--zw-dur-med: 240ms;",
            "--zw-dur-spring: 300ms;",
            "--zw-dur-exit: 160ms;",
        ):
            self.assertIn(tok, tokens_css, f"tokens.css missing {tok}")
        for tok in ("--zw-ease-snap", "--zw-ease-smooth", "--zw-ease-spring", "[data-zw-tilt]", "--zw-glare-x", "--zw-glare-y"):
            self.assertIn(tok, components_css, f"components.css missing {tok}")
        self.assertIn(':root[data-aurora-motion="off"] [data-zw-tilt]', components_css)
        self.assertIn("@media (pointer: coarse)", components_css)
        # Ensure base.css keeps 0.01ms wildcard transition kill strictly inside prefers-reduced-motion (never aurora-motion="off")
        self.assertNotIn("data-aurora-motion", base_css, "data-aurora-motion must not kill global functional CSS transitions in base.css")
        tilt_section = components_css.split("[data-zw-tilt]", 1)[1]
        self.assertNotIn("backdrop-filter", tilt_section, "tilt glare layer must never use backdrop-filter")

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
	// RF-5: throwing sessionStorage getter must NOT crash loadCachedMenu / saveCachedMenu
	assert.strictEqual(typeof mod.loadCachedMenu, 'function');
	assert.strictEqual(typeof mod.saveCachedMenu, 'function');
	assert.strictEqual(mod.loadCachedMenu(), null);
	assert.doesNotThrow(() => mod.saveCachedMenu({{ children: {{}} }}, 'sig1'));

	// RF-5: throwing sessionStorage getter must NOT crash firewall.js readFwCache / writeFwCache
	const fwSrc = fs.readFileSync('{ROOT / "htdocs/luci-static/resources/view/zwrt/firewall.js"}', 'utf8').replace(/^'require .*';$/gm, '');
	const fwView = {{ extend: (o) => o }};
	const fwMod = new Function('view', 'uci', 'rpc', 'dom', 'fwAudit', fwSrc)(fwView, {{}}, rpc, {{}}, {{}});
	assert.strictEqual(typeof fwMod.readFwCache, 'function');
	assert.strictEqual(typeof fwMod.writeFwCache, 'function');
	assert.strictEqual(fwMod.readFwCache(), null);
	assert.doesNotThrow(() => fwMod.writeFwCache([], []));

	// RF-5: header.ut zwWpUtil.stamp() must NOT corrupt external https:// presigned URLs
	const hdrSrc = fs.readFileSync('{ROOT / "ucode/template/themes/zwrt/header.ut"}', 'utf8');
	const mStamp = hdrSrc.match(/stamp:\\s*function\\s*\\(url\\)\\s*\\{{[\\s\\S]*?\\n\\t\\t\\t\\t\\}},/);
	assert.ok(mStamp, 'stamp() found in header.ut');
	const wpUtil = new Function('return {{ version: () => "12345", ' + mStamp[0].slice(0, -1) + ' }}')();
	const extUrl = 'https://s3.example.com/bg.jpg?X-Amz-Signature=deadbeef';
	assert.strictEqual(wpUtil.stamp(extUrl), extUrl, 'external https URL must not be stamped');
	assert.strictEqual(wpUtil.stamp('//cdn.example.com/a.jpg'), '//cdn.example.com/a.jpg', 'protocol-relative URL must not be stamped');
	assert.strictEqual(wpUtil.stamp('/luci-static/zwrt/wallpapers/a.jpg?v=1'), '/luci-static/zwrt/wallpapers/a.jpg?v=1&_zwv=12345');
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

    @unittest.skipUnless(NODE, "node runtime required")
    def test_zwrt_motion_scheduler_and_tilt_in_node(self):
        fw_js = (ROOT / "htdocs/luci-static/resources/view/zwrt/firewall.js").read_text(encoding="utf-8")
        self.assertEqual(
            fw_js.count("'data-zw-tilt': 'subtle'"),
            4,
            "firewall.js must add data-zw-tilt='subtle' to all 4 static .zw-fw-kpi cards",
        )
        script = r"""
const fs = require('fs');
const assert = require('assert');
const uiSrc = fs.readFileSync(__UI_JS_PATH__, 'utf8');

function makeSandbox(opts) {
	opts = opts || {};
	const docListeners = {};
	const winListeners = {};
	const mqlMap = {};
	let ioInstances = [];
	let moInstances = [];
	let rafQueue = [];

	function makeMql(query) {
		const mql = {
			media: query,
			matches: !!(opts.media && opts.media[query]),
			_listeners: [],
			addEventListener(ev, fn) { if (ev === 'change') this._listeners.push(fn); },
			removeEventListener(ev, fn) { this._listeners = this._listeners.filter((f) => f !== fn); },
			_set(val) {
				this.matches = !!val;
				this._listeners.slice().forEach((fn) => fn({ matches: this.matches, media: query }));
			}
		};
		mqlMap[query] = mql;
		return mql;
	}

	const rootAttrs = Object.assign({}, opts.rootAttrs || {});
	const documentElement = {
		getAttribute(k) { return Object.prototype.hasOwnProperty.call(rootAttrs, k) ? rootAttrs[k] : null; },
		setAttribute(k, v) { rootAttrs[k] = String(v); },
		removeAttribute(k) { delete rootAttrs[k]; },
		scrollTop: 0
	};

	const document = {
		readyState: 'complete',
		visibilityState: opts.hidden ? 'hidden' : 'visible',
		documentElement,
		body: {
			classList: { toggle() {}, add() {}, remove() {} },
			appendChild() {}
		},
		getElementById() { return null; },
		querySelectorAll() { return []; },
		addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
		removeEventListener(ev, fn) { docListeners[ev] = (docListeners[ev] || []).filter((f) => f !== fn); },
		_dispatch(ev) { (docListeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); }
	};

	const window = {
		document,
		devicePixelRatio: opts.dpr || 2,
		scrollY: 0,
		setTimeout,
		clearTimeout,
		requestAnimationFrame(fn) {
			const id = rafQueue.length + 1;
			rafQueue.push({ id, fn, cancelled: false });
			return id;
		},
		cancelAnimationFrame(id) {
			const item = rafQueue.find((r) => r.id === id);
			if (item) item.cancelled = true;
		},
		addEventListener(ev, fn) { (winListeners[ev] = winListeners[ev] || []).push(fn); },
		removeEventListener(ev, fn) { winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn); }
	};

	if (!opts.noMatchMedia) {
		window.matchMedia = (q) => mqlMap[q] || makeMql(q);
	}
	if (!opts.noIO) {
		window.IntersectionObserver = class {
			constructor(cb) {
				this.cb = cb;
				this.disconnected = false;
				this.targets = [];
				ioInstances.push(this);
			}
			observe(el) { this.targets.push(el); }
			disconnect() { this.disconnected = true; }
			_trigger(isIntersecting) {
				if (!this.disconnected) this.cb([{ isIntersecting, target: this.targets[0] }]);
			}
		};
	}
	if (!opts.noMO) {
		window.MutationObserver = class {
			constructor(cb) {
				this.cb = cb;
				this.disconnected = false;
				moInstances.push(this);
			}
			observe(target, cfg) { this.target = target; this.cfg = cfg; }
			disconnect() { this.disconnected = true; }
			_trigger(records) {
				if (!this.disconnected) this.cb(records || [{ type: 'attributes', attributeName: 'data-aurora-motion' }]);
			}
		};
	}

	const fn = new Function(
		'window', 'document', 'IntersectionObserver', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame',
		uiSrc
	);
	fn(window, document, window.IntersectionObserver, window.MutationObserver, window.requestAnimationFrame, window.cancelAnimationFrame);

	return {
		window,
		document,
		mqlMap,
		ioInstances,
		moInstances,
		flushRaf() {
			const q = rafQueue.slice();
			rafQueue = [];
			q.forEach((item) => { if (!item.cancelled) item.fn(16); });
		}
	};
}

function makeEl() {
	const listeners = {};
	const classes = new Set();
	const styleProps = {};
	const attrs = {};
	return {
		nodeType: 1,
		isConnected: true,
		_listeners: listeners,
		style: {
			transform: '',
			setProperty(k, v) { styleProps[k] = v; },
			removeProperty(k) { delete styleProps[k]; },
			getPropertyValue(k) { return styleProps[k] || ''; }
		},
		classList: {
			add(c) { classes.add(c); },
			remove(c) { classes.delete(c); },
			contains(c) { return classes.has(c); },
			toggle(c, f) { if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (f) classes.add(c); else classes.delete(c); }
		},
		getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
		setAttribute(k, v) { attrs[k] = String(v); },
		getBoundingClientRect() { return { left: 100, top: 100, width: 200, height: 100 }; },
		addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
		removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); },
		_fire(ev, payload) { (listeners[ev] || []).slice().forEach((fn) => fn(payload || {})); }
	};
}

// 1. Desktop normal profile
{
	const sb = makeSandbox({ dpr: 2 });
	const m = sb.window.zwrtMotion;
	assert.ok(m, 'window.zwrtMotion must be defined');
	const p = m.getProfile();
	assert.strictEqual(p.reduced, false);
	assert.strictEqual(p.auroraOff, false);
	assert.strictEqual(p.ambientOff, false);
	assert.strictEqual(p.coarse, false);
	assert.strictEqual(p.fps, 60);
	assert.strictEqual(p.maxDpr, 2);
	assert.strictEqual(p.densityScale, 1);
	assert.strictEqual(p.allowTilt, true);

	// 2. observe() lifecycle: IO + visibility + pause + lowPower + aurora-motion + destroy
	const el = makeEl();
	const states = [];
	const handle = m.observe(el, (st) => states.push(st), { lowPower: false });
	assert.strictEqual(handle.getState().active, true);
	const io = sb.ioInstances[sb.ioInstances.length - 1];
	io._trigger(false);
	assert.strictEqual(handle.getState().active, false);
	assert.strictEqual(handle.getState().inView, false);
	io._trigger(true);
	assert.strictEqual(handle.getState().active, true);

	sb.document.visibilityState = 'hidden';
	sb.document._dispatch('visibilitychange');
	assert.strictEqual(handle.getState().active, false);
	sb.document.visibilityState = 'visible';
	sb.document._dispatch('visibilitychange');
	assert.strictEqual(handle.getState().active, true);

	handle.setPaused(true);
	assert.strictEqual(handle.getState().active, false);
	handle.setPaused(false);
	assert.strictEqual(handle.getState().active, true);

	handle.setLowPower(true);
	assert.strictEqual(handle.getState().active, false);
	handle.setLowPower(false);
	assert.strictEqual(handle.getState().active, true);

	sb.document.documentElement.setAttribute('data-aurora-motion', 'off');
	const rootMo = sb.moInstances.find((o) => o.target === sb.document.documentElement);
	assert.ok(rootMo, 'observe() must watch data-aurora-motion on documentElement');
	rootMo._trigger();
	assert.strictEqual(handle.getState().auroraOff, true);
	assert.strictEqual(handle.getState().ambientOff, true);
	assert.strictEqual(handle.getState().reduced, false, 'aurora-motion=off must NOT set OS reduced=true');
	assert.strictEqual(handle.getState().active, false);

	const countBeforeDestroy = states.length;
	handle.destroy();
	assert.strictEqual(io.disconnected, true);
	assert.strictEqual(rootMo.disconnected, true);
	sb.document.visibilityState = 'hidden';
	sb.document._dispatch('visibilitychange');
	assert.strictEqual(states.length, countBeforeDestroy, 'destroy() must stop all callbacks');
}

// 3. Touch coarse profile
{
	const sb = makeSandbox({ dpr: 3, media: { '(pointer: coarse)': true } });
	const p = sb.window.zwrtMotion.getProfile();
	assert.strictEqual(p.coarse, true);
	assert.strictEqual(p.fps, 24);
	assert.strictEqual(p.maxDpr, 1);
	assert.strictEqual(p.densityScale, 0.4);
	assert.strictEqual(p.allowTilt, false);
}

// 4. RF-1: Missing IntersectionObserver, MutationObserver, matchMedia must never throw
{
	const sb = makeSandbox({ noIO: true, noMO: true, noMatchMedia: true });
	const el = makeEl();
	const handle = sb.window.zwrtMotion.observe(el, () => {});
	assert.strictEqual(handle.getState().inView, true);
	assert.strictEqual(handle.getState().active, true);
	assert.doesNotThrow(() => handle.destroy());
}

// 5. bindTilt desktop mouse vs touch vs auroraOff + pointerleave/destroy reset
{
	const sb = makeSandbox({ dpr: 2 });
	const el = makeEl();
	const tilt = sb.window.zwrtMotion.bindTilt(el, { maxDeg: 3, perspective: 900 });
	el._fire('pointermove', { pointerType: 'mouse', clientX: 300, clientY: 100 });
	sb.flushRaf();
	assert.ok(el.style.transform.includes('perspective(900px)'), 'must apply perspective transform');
	assert.ok(el.style.transform.includes('rotateX(') && el.style.transform.includes('rotateY('));
	const mX = el.style.transform.match(/rotateX\(([-\d.]+)deg\)/);
	const mY = el.style.transform.match(/rotateY\(([-\d.]+)deg\)/);
	assert.ok(mX && Math.abs(parseFloat(mX[1])) <= 3.01, 'rotateX within ±3deg');
	assert.ok(mY && Math.abs(parseFloat(mY[1])) <= 3.01, 'rotateY within ±3deg');
	assert.ok(el.style.getPropertyValue('--zw-glare-x').endsWith('%'));
	assert.ok(el.classList.contains('zw-tilt-active'));

	el._fire('pointerleave', {});
	assert.strictEqual(el.style.transform, '');
	assert.strictEqual(el.classList.contains('zw-tilt-active'), false);

	// Touch pointer event must be ignored
	el._fire('pointermove', { pointerType: 'touch', clientX: 300, clientY: 100 });
	sb.flushRaf();
	assert.strictEqual(el.style.transform, '');

	// auroraOff must suppress tilt
	sb.document.documentElement.setAttribute('data-aurora-motion', 'off');
	el._fire('pointermove', { pointerType: 'mouse', clientX: 300, clientY: 100 });
	sb.flushRaf();
	assert.strictEqual(el.style.transform, '');

	tilt.destroy();
	assert.strictEqual((el._listeners.pointermove || []).length, 0);
}

console.log('ZWRT_MOTION_OK');
""".replace("__UI_JS_PATH__", json.dumps(str(ROOT / "htdocs/luci-static/zwrt/zw-ui.js")))
        res = subprocess.run([NODE, "-e", script], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
        self.assertIn("ZWRT_MOTION_OK", res.stdout)

        # Important #6 (part A): nft-flow pipeline pointerover onto empty gap / disabled node must clear spotlight
        nft_script = r"""
const fs = require('fs');
const assert = require('assert');
const modelSrc = fs.readFileSync(__MODEL_JS__, 'utf8').replace(/^'require .*';$/gm, '');
const flowSrc = fs.readFileSync(__FLOW_JS__, 'utf8').replace(/^'require .*';$/gm, '');
const baseclass = { extend: (o) => o };
const nftModel = new Function('baseclass', modelSrc)(baseclass);

function makeDomNode(tag, attrs, children) {
	const classes = new Set();
	const listeners = {};
	const attrMap = {};
	const node = {
		tagName: String(tag || 'DIV').toUpperCase(),
		_attrs: attrMap,
		_listeners: listeners,
		_children: [],
		parentNode: null,
		style: {},
		classList: {
			add(...cs) { cs.forEach((c) => c && classes.add(c)); },
			remove(...cs) { cs.forEach((c) => classes.delete(c)); },
			contains(c) { return classes.has(c); },
			toggle(c, f) { if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (f) classes.add(c); else classes.delete(c); }
		},
		getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrMap, k) ? attrMap[k] : null; },
		setAttribute(k, v) { attrMap[k] = String(v); },
		addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
		removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); },
		appendChild(ch) { if (ch && typeof ch === 'object') { ch.parentNode = node; node._children.push(ch); } return ch; },
		insertBefore(ch, ref) { return node.appendChild(ch); },
		removeChild(ch) { node._children = node._children.filter((x) => x !== ch); },
		get firstChild() { return node._children[0] || null; },
		contains(t) { return t === node || node._children.some((c) => c.contains && c.contains(t)); },
		closest(sel) {
			let cur = node;
			while (cur) {
				if (sel === '.zw-nft-node.is-active' && cur.classList.contains('zw-nft-node') && cur.classList.contains('is-active')) return cur;
				cur = cur.parentNode;
			}
			return null;
		},
		querySelectorAll(sel) {
			const res = [];
			function walk(n) {
				for (const c of n._children) {
					if (sel === '[data-stage-id]' && c.getAttribute('data-stage-id') != null) res.push(c);
					else if (sel === '[data-conn-id]' && c.getAttribute('data-conn-id') != null) res.push(c);
					else if (sel === '.is-spot' && c.classList.contains('is-spot')) res.push(c);
					else if (sel === '.zw-nft-pipeline' && c.classList.contains('zw-nft-pipeline')) res.push(c);
					else if (sel === '.zw-nft-node.is-active' && c.classList.contains('zw-nft-node') && c.classList.contains('is-active')) res.push(c);
					else if (sel === '.zw-nft-local-pill' && c.classList.contains('zw-nft-local-pill')) res.push(c);
					walk(c);
				}
			}
			walk(node);
			return res;
		},
		_fire(ev, payload) { (listeners[ev] || []).slice().forEach((fn) => fn.call(node, payload || {})); }
	};
	if (attrs) {
		for (const [k, v] of Object.entries(attrs)) {
			if (v == null) continue;
			if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
			else if (k === 'click' && typeof v === 'function') node.addEventListener('click', v);
			else attrMap[k] = String(v);
		}
	}
	if (Array.isArray(children)) {
		const addCh = (arr) => {
			for (const ch of arr) {
				if (Array.isArray(ch)) addCh(ch);
				else if (ch && typeof ch === 'object') node.appendChild(ch);
			}
		};
		addCh(children);
	}
	return node;
}

const E = (tag, attrs, children) => makeDomNode(tag, attrs, children);
const dom = {
	content(target, el) {
		target._children = [];
		const addAll = (x) => {
			if (Array.isArray(x)) x.forEach(addAll);
			else if (x && typeof x === 'object') target.appendChild(x);
		};
		addAll(el);
	}
};
const sampleNft = { nftables: [
	{ table: { family: 'inet', name: 'fw4' } },
	{ chain: { family: 'inet', table: 'fw4', name: 'forward', type: 'filter', hook: 'forward', prio: 0, policy: 'drop' } },
	{ chain: { family: 'inet', table: 'fw4', name: 'input', type: 'filter', hook: 'input', prio: 0, policy: 'accept' } }
] };
const rpc = { declare: () => () => Promise.resolve({ stdout: JSON.stringify(sampleNft) }) };
const fakeDoc = {
	activeElement: null,
	body: makeDomNode('BODY'),
	getElementById() { return null; },
	createElement(tag) { return makeDomNode(tag); }
};
const fakeLs = { getItem: () => null, setItem() {} };
const nftFlow = new Function('baseclass', 'dom', 'rpc', 'nftModel', 'E', 'document', 'window', 'localStorage', 'setTimeout', 'clearTimeout', flowSrc)(
	baseclass, dom, rpc, nftModel, E, fakeDoc, { localStorage: fakeLs, setTimeout, clearTimeout }, fakeLs, setTimeout, clearTimeout
);

const host = makeDomNode('DIV');
const ctrl = nftFlow.createController({ fetchRuleset: () => Promise.resolve(sampleNft) });
Promise.resolve(ctrl.mount(host)).then(() => {
	const pipe = host.querySelectorAll('.zw-nft-pipeline')[0];
	assert.ok(pipe, 'pipeline rendered');
	const activeNodes = pipe.querySelectorAll('.zw-nft-node.is-active');
	const fwdNode = activeNodes.find((n) => n.getAttribute('data-stage-id') === 'forward');
	const localPill = pipe.querySelectorAll('.zw-nft-local-pill')[0];
	assert.ok(fwdNode && localPill);

	// Hover forward -> spotlight activates
	pipe._fire('pointerover', { target: fwdNode });
	assert.strictEqual(pipe.classList.contains('has-spotlight'), true);

	// Move pointer onto non-active local pill / empty pipeline whitespace -> spotlight MUST clear!
	pipe._fire('pointerover', { target: localPill });
	assert.strictEqual(pipe.classList.contains('has-spotlight'), false, 'moving pointer onto non-active element must clear spotlight');

	// Hover again, then move onto pipeline background itself
	pipe._fire('pointerover', { target: fwdNode });
	assert.strictEqual(pipe.classList.contains('has-spotlight'), true);
	pipe._fire('pointerover', { target: pipe });
	assert.strictEqual(pipe.classList.contains('has-spotlight'), false, 'moving pointer onto empty gap must clear spotlight');

	console.log('NFT_SPOTLIGHT_GAP_OK');
}).catch((err) => { console.error(err); process.exit(1); });
""".replace("__MODEL_JS__", json.dumps(str(ROOT / "htdocs/luci-static/resources/zwrt-theme/nft-model.js"))).replace(
            "__FLOW_JS__", json.dumps(str(ROOT / "htdocs/luci-static/resources/zwrt-theme/nft-flow.js"))
        )
        nft_res = subprocess.run([NODE, "-e", nft_script], capture_output=True, text=True)
        self.assertEqual(nft_res.returncode, 0, nft_res.stderr + nft_res.stdout)
        self.assertIn("NFT_SPOTLIGHT_GAP_OK", nft_res.stdout)

    def test_build_bundle_minifier_handles_apostrophe_in_comment(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("build_bundle", ROOT / "scripts/build_bundle.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        sample = '/* don\'t break quoted strings */\n.a { content: "/* keep */"; color: red; }\n/* another \' quote */ .b { margin: 0; }\n'
        out = mod.safe_minify_css(sample)
        self.assertEqual(out, '.a{content:"/* keep */";color:red}.b{margin:0}\n')

    @unittest.skipUnless(UCODE, "ucode runtime required")
    def test_ucode_modules_and_templates_compile(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            mock_dir = tmp_dir / "mock_uc"
            (mock_dir / "luci").mkdir(parents=True)
            cfg_file = tmp_dir / "zwrt.uci"
            cfg_file.write_text("config zwrt 'theme'\n", encoding="utf-8")

            # Compile real config.uc and zwrt-theme.uc WITHOUT stripping imports
            cfg_src = (ROOT / "root/usr/share/ucode/luci/zwrt/config.uc").read_text(encoding="utf-8")
            self.assertNotIn("export function", cfg_src)
            rpcd_src = (ROOT / "root/usr/share/rpcd/ucode/zwrt-theme.uc").read_text(encoding="utf-8")
            self.assertNotIn("export function", rpcd_src)

            (mock_dir / "uci.uc").write_text(
                """'use strict';
let store = { zwrt: { theme: { '.type': 'zwrt', mode: 'system', accent: 'blue' } } };
function cursor() {
	return {
		get_all: (p, s) => (store[p] && store[p][s]) ? store[p][s] : {},
		get: (p, s, o) => {
			if (!store[p] || !store[p][s]) return null;
			return o == null ? store[p][s]['.type'] : store[p][s][o];
		},
		set: (p, s, o, v) => {
			if (!store[p]) store[p] = {};
			if (!store[p][s]) store[p][s] = {};
			if (v == null) store[p][s]['.type'] = o;
			else store[p][s][o] = v;
			return true;
		},
		commit: () => true
	};
}
export { cursor };
""",
                encoding="utf-8",
            )
            (mock_dir / "luci/core.uc").write_text(
                "'use strict';\nfunction getuid() { return 1000; }\nfunction getspnam() { return null; }\nexport { getuid, getspnam };\n",
                encoding="utf-8",
            )

            # 1) Telemetry test with mock fs.uc (verifying 8-col CPU sum excludes cols 9-10 guest/guest_nice & musl [ \t]+)
            tel_mock = tmp_dir / "tel_mock"
            tel_mock.mkdir()
            (tel_mock / "uci.uc").write_text((mock_dir / "uci.uc").read_text(encoding="utf-8"), encoding="utf-8")
            (tel_mock / "fs.uc").write_text(
                """'use strict';
function readfile(p) {
	if (p == '/proc/loadavg') return '0.24 0.18 0.12 1/90 42\\n';
	if (p == '/proc/meminfo') return 'MemTotal:       100000 kB\\nMemAvailable:    62000 kB\\n';
	if (p == '/proc/stat') return 'cpu  100 10 50 800 20 0 0 0 500 500\\ncpu0 50 5 25 400 10 0 0 0 250 250\\n';
	if (p == '/sys/class/hwmon/hwmon0/temp1_input') return '49200\\n';
	return null;
}
function lsdir(p) { return p == '/sys/class/hwmon' ? ['hwmon0'] : []; }
function stat(p) { return null; }
function lstat(p) { return null; }
function mkdir(p) { return true; }
function unlink(p) { return true; }
function rename(a, b) { return true; }
function open(p, m) { return null; }
export { stat, lstat, lsdir, mkdir, unlink, rename, open, readfile };
""",
                encoding="utf-8",
            )
            tel_harness = tmp_dir / "run_tel.uc"
            tel_harness.write_text(
                f"'use strict';\nlet fn = loadfile('{ROOT / 'root/usr/share/rpcd/ucode/zwrt-theme.uc'}', {{ raw_mode: true }});\nlet mod = fn();\nprint(sprintf('%J\\n', mod['luci.zwrt_theme'].telemetry.call()));\n",
                encoding="utf-8",
            )
            tel_res = subprocess.run(
                [UCODE, "-L", str(tel_mock), "-L", str(ROOT / "root/usr/share/ucode"), str(tel_harness)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(tel_res.returncode, 0, f"telemetry mock run: {tel_res.stderr}{tel_res.stdout}")
            tel_data = json.loads(tel_res.stdout)
            self.assertTrue(tel_data["ok"])
            self.assertEqual(tel_data["load1"], "0.24")
            self.assertEqual(tel_data["mem_pct"], 38)
            self.assertEqual(tel_data["temp_c"], 49)
            self.assertEqual(tel_data["cpu_total"], 980, "must sum cols 1..8 only and exclude cols 9..10 guest/guest_nice")
            self.assertEqual(tel_data["cpu_idle"], 820)

            # 2) Real fs.so behavioral tests: config validators, save URL precedence, wp_commit magic/symlink/size, template XSS
            uc_cmd_base = [UCODE, "-L", str(mock_dir), "-L", str(ROOT / "root/usr/share/ucode")]
            if UCODE_LIB:
                uc_cmd_base += ["-L", UCODE_LIB]

            wp_dir = tmp_dir / "wallpapers"
            wp_dir.mkdir()
            stage_file = tmp_dir / "zwrt-wp-stage.bin"
            symlink_target = tmp_dir / "secret.txt"
            symlink_target.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32)

            beh_harness = tmp_dir / "run_beh.uc"
            beh_harness.write_text(
                f"""'use strict';
import * as cfgMod from 'luci.zwrt.config';
let fn = loadfile('{ROOT / 'root/usr/share/rpcd/ucode/zwrt-theme.uc'}', {{ raw_mode: true }});
let m = fn()['luci.zwrt_theme'];

let blurBad = cfgMod.clampBlur('abc');
let blurEmpty = cfgMod.clampBlur('');
let modeAmoled = cfgMod.validMode('amoled');
let urlBrace = cfgMod.validCustomUrl('https://a.test/{{x}}');
let urlTab = cfgMod.validCustomUrl('https://a.test/a\\tb');

// save precedence: pc_url must clear pc_wallpaper even if both sent
let savePrec = m.save.call({{ args: {{ mode: 'amoled', pc_url: 'https://a.test/1.jpg', pc_wallpaper: 'old.jpg' }} }});
// save invalid/overlong non-empty URL must return invalid_url
let longUrl = 'https://a.test/';
for (let i = 0; i < 510; i++) longUrl += 'a';
let saveBadUrl = m.save.call({{ args: {{ pc_url: longUrl }} }});
let saveBadUrl2 = m.save.call({{ args: {{ mobile_url: 'javascript:alert(1)' }} }});

print(sprintf('%J\\n', {{ blurBad, blurEmpty, modeAmoled, urlBrace, urlTab, savePrec, saveBadUrl, saveBadUrl2 }}));
""",
                encoding="utf-8",
            )
            env_beh = dict(
                os.environ,
                ZWRT_THEME_WP_DIR=str(wp_dir),
                ZWRT_THEME_STAGE_FILE=str(stage_file),
                ZWRT_THEME_CONFIG_FILE=str(cfg_file),
            )
            beh_res = subprocess.run(uc_cmd_base + [str(beh_harness)], capture_output=True, text=True, env=env_beh)
            self.assertEqual(beh_res.returncode, 0, f"beh run: {beh_res.stderr}{beh_res.stdout}")
            beh = json.loads(beh_res.stdout)
            self.assertEqual(beh["blurBad"], "14")
            self.assertEqual(beh["blurEmpty"], "14")
            self.assertEqual(beh["modeAmoled"], "amoled")
            self.assertEqual(beh["urlBrace"], "")
            self.assertEqual(beh["urlTab"], "")
            self.assertTrue(beh["savePrec"]["ok"])
            self.assertEqual(beh["savePrec"]["config"]["mode"], "amoled")
            self.assertEqual(beh["savePrec"]["config"]["pc_url"], "https://a.test/1.jpg")
            self.assertEqual(beh["savePrec"]["config"]["pc_wallpaper"], "")
            self.assertFalse(beh["saveBadUrl"]["ok"])
            self.assertEqual(beh["saveBadUrl"]["error"], "invalid_url")
            self.assertFalse(beh["saveBadUrl2"]["ok"])
            self.assertEqual(beh["saveBadUrl2"]["error"], "invalid_url")

            # 3) wp_commit tests: valid PNG, forged SVG/HTML, symlink, >12MB
            commit_harness = tmp_dir / "run_commit.uc"
            commit_harness.write_text(
                f"""'use strict';
let fn = loadfile('{ROOT / 'root/usr/share/rpcd/ucode/zwrt-theme.uc'}', {{ raw_mode: true }});
let m = fn()['luci.zwrt_theme'];
let name = getenv('TEST_WP_NAME');
let target = getenv('TEST_WP_TARGET') || '';
print(sprintf('%J\\n', m.wp_commit.call({{ args: {{ name, target }} }})));
""",
                encoding="utf-8",
            )
            # 3a: valid PNG
            stage_file.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x01" * 24)
            r_png = subprocess.run(
                uc_cmd_base + [str(commit_harness)],
                capture_output=True,
                text=True,
                env=dict(env_beh, TEST_WP_NAME="ok.png", TEST_WP_TARGET="pc"),
            )
            self.assertEqual(r_png.returncode, 0, r_png.stderr + r_png.stdout)
            j_png = json.loads(r_png.stdout)
            self.assertTrue(j_png["ok"], j_png)
            self.assertTrue((wp_dir / "ok.png").is_file())
            self.assertFalse(stage_file.exists(), "stage file must be unlinked after commit")

            # 3b: forged SVG masquerading as .png
            stage_file.write_bytes(b"<svg onload=alert(1)></svg>")
            r_svg = subprocess.run(
                uc_cmd_base + [str(commit_harness)],
                capture_output=True,
                text=True,
                env=dict(env_beh, TEST_WP_NAME="evil.png"),
            )
            self.assertEqual(r_svg.returncode, 0, r_svg.stderr + r_svg.stdout)
            j_svg = json.loads(r_svg.stdout)
            self.assertFalse(j_svg["ok"])
            self.assertEqual(j_svg["error"], "invalid_image_magic")
            self.assertFalse((wp_dir / "evil.png").exists())
            self.assertFalse(stage_file.exists(), "stage file must be unlinked on error")

            # 3c: symlink stage file rejected via lstat
            stage_file.symlink_to(symlink_target)
            r_sym = subprocess.run(
                uc_cmd_base + [str(commit_harness)],
                capture_output=True,
                text=True,
                env=dict(env_beh, TEST_WP_NAME="sym.png"),
            )
            self.assertEqual(r_sym.returncode, 0, r_sym.stderr + r_sym.stdout)
            j_sym = json.loads(r_sym.stdout)
            self.assertFalse(j_sym["ok"])
            self.assertEqual(j_sym["error"], "invalid_stage_type")
            self.assertFalse((wp_dir / "sym.png").exists())
            self.assertFalse(stage_file.is_symlink(), "symlink stage file must be unlinked")

            # 3d: >12MB stage file rejected
            with open(stage_file, "wb") as f:
                f.write(b"\x89PNG\r\n\x1a\n")
                f.seek(12 * 1024 * 1024 + 64)
                f.write(b"\x00")
            r_big = subprocess.run(
                uc_cmd_base + [str(commit_harness)],
                capture_output=True,
                text=True,
                env=dict(env_beh, TEST_WP_NAME="big.png"),
            )
            self.assertEqual(r_big.returncode, 0, r_big.stderr + r_big.stdout)
            j_big = json.loads(r_big.stdout)
            self.assertFalse(j_big["ok"])
            self.assertEqual(j_big["error"], "file_too_large")
            self.assertFalse((wp_dir / "big.png").exists())
            self.assertFalse(stage_file.exists())

            # 4) Render header.ut & sysauth.ut with malicious hostname / lang / auth_fields (real imports!)
            tpl_harness = tmp_dir / "run_tpl.uc"
            tpl_harness.write_text(
                f"""'use strict';
function htmlEsc(s) {{
	s = '' + (s ?? '');
	s = replace(s, /&/g, '&amp;');
	s = replace(s, /</g, '&lt;');
	s = replace(s, />/g, '&gt;');
	s = replace(s, /"/g, '&quot;');
	s = replace(s, /'/g, '&#39;');
	return s;
}}
let scope = {{
	ubus: {{ call: () => ({{ hostname: '</script><script>alert(1)</script>' }}) }},
	http: {{ prepare_content: () => {{}} }},
	ctx: {{ request_path: ['admin', 'status'], path: ['admin', 'status'] }},
	dispatcher: {{
		lang: 'en"><script>x</script>',
		build_url: (...a) => '/' + join('/', a),
		lookup: () => null
	}},
	dispatched: {{ title: 'Overview' }},
	media: '/luci-static/zwrt',
	resource: '/luci-static/resources',
	blank_page: false,
	css: null,
	version: {{ distname: 'OpenWrt', distversion: '24.10' }},
	_: (s) => s,
	striptags: (s) => replace('' + (s ?? ''), /<[^>]*>/g, ''),
	entityencode: (s) => htmlEsc(s),
	fuser: null,
	duser: 'root',
	auth_message: null,
	auth_plugin: null,
	auth_html: null,
	auth_assets: null,
	luci_magic: 'tok123',
	auth_fields: [{{ name: 'otp"><script>y</script>', label: 'OTP', type: 'text', placeholder: '" onmouseover="alert(1)' }}],
	include: () => ''
}};
let hdrHtml = render('{ROOT / 'ucode/template/themes/zwrt/header.ut'}', scope);
let authHtml = render('{ROOT / 'ucode/template/themes/zwrt/sysauth.ut'}', scope);
let ftrHtml = render('{ROOT / 'ucode/template/themes/zwrt/footer.ut'}', scope);
print(sprintf('%J\\n', {{ hdrHtml, authHtml, ftrHtml }}));
""",
                encoding="utf-8",
            )
            tpl_res = subprocess.run(uc_cmd_base + [str(tpl_harness)], capture_output=True, text=True, env=env_beh)
            self.assertEqual(tpl_res.returncode, 0, f"template render: {tpl_res.stderr}{tpl_res.stdout}")
            tpl_out = json.loads(tpl_res.stdout)
            self.assertNotIn("</script><script>alert(1)", tpl_out["hdrHtml"], "header.ut must escape </script> inside JSON")
            self.assertNotIn('lang="en"><script>', tpl_out["hdrHtml"], "header.ut must escape dispatcher.lang")
            self.assertNotIn('name="otp"><script>', tpl_out["authHtml"], "sysauth.ut must escape field.name")
            self.assertNotIn('placeholder="" onmouseover=', tpl_out["authHtml"], "sysauth.ut must escape field.placeholder")
            self.assertIn('aria-expanded="false"', tpl_out["ftrHtml"])


if __name__ == "__main__":
    unittest.main()
