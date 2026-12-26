#!/usr/bin/env python3
"""Static integrity checks for benjaminsiciliano.com."""

from __future__ import annotations

from html.parser import HTMLParser
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent


class SiteHTMLValidator(HTMLParser):
    VOID_TAGS = {
        "area", "base", "br", "col", "embed", "hr", "img", "input",
        "link", "meta", "param", "source", "track", "wbr",
    }

    def __init__(self) -> None:
        super().__init__()
        self.stack: list[str] = []
        self.ids: list[str] = []
        self.bands: list[str] = []
        self.meta: dict[str, str] = {}
        self.local_refs: list[tuple[str, str]] = []
        self.external_urls: list[str] = []
        self.errors: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag not in self.VOID_TAGS:
            self.stack.append(tag)
        attr_map = dict(attrs)
        if tag == "meta":
            meta_key = attr_map.get("property") or attr_map.get("name")
            meta_val = attr_map.get("content")
            if meta_key and meta_val is not None:
                self.meta[meta_key] = meta_val
        el_id = attr_map.get("id")
        if el_id:
            if el_id in self.ids:
                self.errors.append(f"Duplicate id: #{el_id}")
            self.ids.append(el_id)

        band = attr_map.get("data-band")
        if band:
            self.bands.append(band)

        for key in ("href", "src"):
            val = attr_map.get(key)
            if not val:
                continue
            if val.startswith(("http://", "https://")):
                self.external_urls.append(val)
            elif val.startswith(("mailto:", "#")):
                continue
            else:
                self.local_refs.append((key, val))

    def handle_endtag(self, tag: str) -> None:
        if tag in self.VOID_TAGS:
            return
        if not self.stack or self.stack[-1] != tag:
            self.errors.append(f"Mismatched closing tag </{tag}> (stack: {self.stack[-3:]})")
            return
        self.stack.pop()


def main() -> int:
    errors: list[str] = []

    cname = ROOT / "CNAME"
    if not cname.exists() or cname.read_text(encoding="utf-8").strip() != "benjaminsiciliano.com":
        errors.append("CNAME missing or does not equal 'benjaminsiciliano.com'")

    index_path = ROOT / "index.html"
    if not index_path.exists():
        errors.append("index.html missing")
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    html = index_path.read_text(encoding="utf-8")
    parser = SiteHTMLValidator()
    parser.feed(html)
    if parser.stack:
        errors.append(f"Unclosed HTML tags: {parser.stack}")
    errors.extend(parser.errors)

    for key, ref in parser.local_refs:
        target = ROOT / ref.split("?", 1)[0].split("#", 1)[0]
        if not target.exists():
            errors.append(f"Broken local {key}: {ref}")

    required_ids = {"about", "work", "education", "research", "engineering", "contact", "theme-toggle"}
    missing_ids = required_ids - set(parser.ids)
    if missing_ids:
        errors.append(f"Missing required element IDs: {sorted(missing_ids)}")

    for key in ("og:title", "og:description", "og:image", "twitter:card", "twitter:title", "twitter:description", "twitter:image"):
        if not parser.meta.get(key):
            errors.append(f"Missing required meta tag: {key}")

    site_prefix = "https://benjaminsiciliano.com/"
    for key in ("og:image", "twitter:image"):
        url = parser.meta.get(key, "")
        if url.startswith(site_prefix):
            rel = url[len(site_prefix):].split("?", 1)[0]
            if not (ROOT / rel).exists():
                errors.append(f"Broken {key} target: {url}")

    dither_js = (ROOT / "js" / "dither.js").read_text(encoding="utf-8")
    for band in parser.bands:
        if not re.search(rf"(?:['\"]){re.escape(band)}(?:['\"])\s*:|\b{re.escape(band)}\s*:", dither_js):
            errors.append(f"data-band='{band}' has no renderer registered in js/dither.js")

    forbidden = [
        (r"formspree\.io", "Leftover Formspree URL"),
        (r"\(\d{3}\)\s*\d{3}-\d{4}", "Phone number detected in HTML"),
        (r"react-scripts", "Leftover CRA reference"),
        (r"Scientist\s*&amp;\s*AI Engineer|Scientist\s*&\s*AI Engineer", "Unwanted tagline found"),
        (r"B\.\s*Siciliano", "Abbreviated brand name found"),
        (r"\[source\]", "Unwanted [source] link label found"),
        (r"·", "Dot separator found in HTML"),
    ]
    for pattern, label in forbidden:
        if re.search(pattern, html, re.IGNORECASE):
            errors.append(label)

    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    print(
        f"OK: index.html valid ({len(parser.ids)} IDs, {len(parser.bands)} bands, "
        f"{len(parser.local_refs)} local assets, {len(parser.external_urls)} external links)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
