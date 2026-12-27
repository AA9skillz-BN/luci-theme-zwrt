#!/usr/bin/env python3
"""Deterministic CSS bundler & gzip precompressor for luci-theme-zwrt.

Concatenates and safely minifies the 13 modular CSS layers into a single
`htdocs/luci-static/zwrt/zwrt.min.css`, then emits deterministic gzip (-9, mtime=0)
sidecars for uhttpd zero-CPU static compression (`zwrt.min.css.gz`, `zw-ui.js.gz`,
`menu-zwrt.js.gz`).

Usage:
  python3 scripts/build_bundle.py          # build / refresh bundled & .gz assets
  python3 scripts/build_bundle.py --check  # verify committed assets are in sync
"""
import gzip
import io
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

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

CSS_DIR = ROOT / "htdocs/luci-static/zwrt/css"
BUNDLE_CSS = ROOT / "htdocs/luci-static/zwrt/zwrt.min.css"

GZIP_TARGETS = (
    ROOT / "htdocs/luci-static/zwrt/zwrt.min.css",
    ROOT / "htdocs/luci-static/zwrt/zw-ui.js",
    ROOT / "htdocs/luci-static/resources/menu-zwrt.js",
)


def safe_minify_css(src: str) -> str:
    """Safely minify CSS while preserving strings, data URIs, calc(), and custom props."""
    # Single-pass left-to-right scan: strip /* ... */ comments first so apostrophes inside
    # comments never swallow code, while protecting quoted strings ("..." / '...') intact.
    strings: list[str] = []

    def _strip_or_stash(match: re.Match) -> str:
        tok = match.group(0)
        if tok.startswith("/*"):
            return ""
        idx = len(strings)
        strings.append(tok)
        return f"__ZWSTR_{idx}__"

    text = re.sub(r'/\*[\s\S]*?\*/|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', _strip_or_stash, src)

    # Collapse whitespace runs to a single space.
    text = re.sub(r"\s+", " ", text)

    # Safe punctuation tightening (never touches +, -, *, / so calc() stays intact).
    text = re.sub(r"\s*([{};])\s*", r"\1", text)
    text = re.sub(r",\s+", ",", text)
    text = re.sub(r":\s+", ":", text)
    text = text.replace(";}", "}")

    text = text.strip()

    # Restore protected strings.
    def _restore_str(match: re.Match) -> str:
        return strings[int(match.group(1))]

    text = re.sub(r"__ZWSTR_(\d+)__", _restore_str, text)
    return text + "\n"


def build_css_bundle() -> bytes:
    parts = ["/* ZWRT Theme Bundled Stylesheet (generated from css/*.css — do not hand-edit) */"]
    for layer in CSS_LAYERS:
        layer_path = CSS_DIR / f"{layer}.css"
        if not layer_path.is_file():
            raise FileNotFoundError(f"Missing CSS layer: {layer_path}")
        raw = layer_path.read_text(encoding="utf-8")
        parts.append(safe_minify_css(raw).rstrip("\n"))
    bundled = "\n".join(parts) + "\n"
    # Sanity invariant: balanced braces outside strings/comments
    stripped = re.sub(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', "", bundled)
    if stripped.count("{") != stripped.count("}"):
        raise ValueError(
            f"Unbalanced CSS braces after minification: {{={stripped.count('{')} }}={stripped.count('}')}"
        )
    return bundled.encode("utf-8")


def gzip_deterministic(data: bytes) -> bytes:
    buf = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buf, compresslevel=9, mtime=0) as gz:
        gz.write(data)
    return buf.getvalue()


def main(argv: list[str]) -> int:
    check_only = "--check" in argv
    bundle_bytes = build_css_bundle()

    raw_total = sum((CSS_DIR / f"{layer}.css").stat().st_size for layer in CSS_LAYERS)

    if check_only:
        if not BUNDLE_CSS.is_file() or BUNDLE_CSS.read_bytes() != bundle_bytes:
            print(f"OUT OF SYNC: {BUNDLE_CSS.relative_to(ROOT)}", file=sys.stderr)
            return 1
        for src in GZIP_TARGETS:
            gz_path = src.with_name(src.name + ".gz")
            expected_gz = gzip_deterministic(src.read_bytes())
            if not gz_path.is_file() or gz_path.read_bytes() != expected_gz:
                print(f"OUT OF SYNC: {gz_path.relative_to(ROOT)}", file=sys.stderr)
                return 1
        print(
            f"OK: zwrt.min.css ({len(bundle_bytes)}B from {raw_total}B) "
            f"and {len(GZIP_TARGETS)} .gz sidecars are in sync."
        )
        return 0

    BUNDLE_CSS.write_bytes(bundle_bytes)
    stats = []
    for src in GZIP_TARGETS:
        raw = src.read_bytes()
        gz_bytes = gzip_deterministic(raw)
        gz_path = src.with_name(src.name + ".gz")
        gz_path.write_bytes(gz_bytes)
        stats.append(f"{src.name}: {len(raw)}B -> {len(gz_bytes)}B (.gz)")

    print(
        f"Bundled {len(CSS_LAYERS)} CSS layers ({raw_total}B -> {len(bundle_bytes)}B):\n  "
        + "\n  ".join(stats)
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
