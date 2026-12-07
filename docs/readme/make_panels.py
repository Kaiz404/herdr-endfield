"""Writes every README panel in docs/readme/. Rerun after changing a panel:
python docs/readme/make_panels.py

Text is drawn as outlines of the bundled Endfield Wide face (Saira, OFL), so the
panels need no font where GitHub shows them. Every shape is original.
"""
import math
import random
import re
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
FONT = TTFont(ROOT / "skin/mods/endfield/fonts/EndfieldWide.ttf")
GLYPHS = FONT.getGlyphSet()
CMAP = FONT.getBestCmap()
UPM = FONT["head"].unitsPerEm

INK, INK2, PAPER, CANVAS = "#191919", "#262626", "#EEEDEC", "#E5E5E5"
YELLOW, PINK, GREEN, BLUE, ORANGE = "#FFFA00", "#FF1AAC", "#00FFA2", "#22A6F2", "#F97501"
MUTED, RULE, LIME, RED = "#8A8A8A", "#D9D9D9", "#B8F500", "#FF3B30"
W = 1760


def measure(s, size, track=0):
    return sum(GLYPHS[CMAP[ord(c)]].width for c in s) * size / UPM + track * max(len(s) - 1, 0)


def text(s, x, y, size, fill=INK, track=0, anchor="start", skew=0, bold=0):
    """One <path> with the outlines of s; y is the baseline."""
    width = measure(s, size, track)
    x -= {"start": 0, "middle": width / 2, "end": width}[anchor]
    pen = SVGPathPen(GLYPHS)
    k, pen_x = size / UPM, x
    for c in s:
        g = CMAP[ord(c)]
        GLYPHS[g].draw(TransformPen(pen, (k, 0, 0, -k, pen_x, y)))
        pen_x += GLYPHS[g].width * k + track
    shear = f' transform="translate({x:.1f} {y:.1f}) skewX({skew}) translate({-x:.1f} {-y:.1f})"' if skew else ""
    outline = f' stroke="{fill}" stroke-width="{bold}" stroke-linejoin="round"' if bold else ""
    d = re.sub(r"(\d+\.\d{2})\d+", r"\1", pen.getCommands())
    return f'<path d="{d}" fill="{fill}"{outline}{shear}/>'


def svg(w, h, body, defs=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
            f'{f"<defs>{defs}</defs>" if defs else ""}{body}</svg>\n')


def tribar(x, y, w, h):
    a, b = w * 0.55, w * 0.18
    return (f'<rect x="{x}" y="{y}" width="{a:.0f}" height="{h}" fill="{PINK}"/>'
            f'<rect x="{x + a:.0f}" y="{y}" width="{b:.0f}" height="{h}" fill="{GREEN}"/>'
            f'<rect x="{x + a + b:.0f}" y="{y}" width="{w - a - b:.0f}" height="{h}" fill="{YELLOW}"/>')


def hatch(id_, color, gap=14, width=4):
    return (f'<pattern id="{id_}" width="{gap}" height="{gap}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
            f'<rect width="{width}" height="{gap}" fill="{color}"/></pattern>')


def barcode(x, y, w, h, seed, color):
    rnd, out, px = random.Random(seed), [], x
    while px < x + w:
        bw = rnd.choice((2, 2, 3, 5))
        out.append(f'<rect x="{px}" y="{y}" width="{bw}" height="{h}" fill="{color}"/>')
        px += bw + rnd.choice((2, 3, 4))
    return "".join(out)


def play(x, y, s, color):
    return "".join(f'<path d="M{x + i * s * 0.9:.1f} {y}l{s * 0.8:.1f} {s / 2:.1f}l{-s * 0.8:.1f} {s / 2:.1f}z" fill="{color}"/>' for i in range(2))


def tick(x, y, s, color, width):
    return f'<path d="M{x} {y + s * 0.5}l{s * 0.35} {s * 0.35}l{s * 0.65} {-s * 0.75}" fill="none" stroke="{color}" stroke-width="{width}"/>'


def contours(x, y, w, h, seed, color):
    """Topographic lines: closed loops around a few peaks, each radius wobbled by low sines."""
    rnd, paths = random.Random(seed), []
    for _ in range(5):
        cx, cy = x + rnd.uniform(0, w), y + rnd.uniform(0, h)
        phases = [rnd.uniform(0, 6.3) for _ in range(3)]
        for r in range(26, 420, 30):
            pts = []
            for i in range(73):
                t = i / 72 * 2 * math.pi
                wob = 1 + 0.18 * math.sin(2 * t + phases[0]) + 0.1 * math.sin(3 * t + phases[1] + r / 90) + 0.06 * math.sin(5 * t + phases[2])
                pts.append(f"{cx + r * 1.3 * wob * math.cos(t):.0f} {cy + r * wob * math.sin(t):.0f}")
            paths.append("M" + "L".join(pts) + "z")
    return f'<path d="{"".join(paths)}" fill="none" stroke="{color}" stroke-width="3"/>'


def layout_schematic():
    raw = (ROOT / "skin/layouts/endfield.svg").read_text(encoding="utf-8")
    return re.sub(r"^.*?<svg[^>]*>|</svg>\s*$", "", raw, flags=re.S)


ICONS = {
    "download": '<path d="M0 -26v34M-14 -6l14 14l14-14M-24 14v12h48v-12" fill="none" stroke="#fff" stroke-width="6"/>',
    "grid": '<path d="M-24 -24h20v20h-20zM4 -24h20v20h-20zM-24 4h20v20h-20zM4 4h20v20h-20z" fill="none" stroke="#fff" stroke-width="5"/>',
    "layers": '<path d="M0 -24l26 12l-26 12l-26-12zM-26 2l26 12l26-12M-26 14l26 12l26-12" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>',
    "diamond": '<path d="M0 -24l24 24l-24 24l-24-24z" fill="#fff"/><path d="M0 -10l10 10l-10 10l-10-10z" fill="#191919"/>',
}


def section(num, title, icon):
    defs = hatch("h", "#E9E400", 16, 5)
    body = (
        f'<path d="M0 0h340l20 46H0z" fill="{INK2}"/><rect x="22" y="18" width="11" height="11" fill="{YELLOW}"/>'
        + text(f"FIELD MANUAL // {num}", 50, 32, 17, "#F2F2F2", 3)
        + f'<rect x="0" y="56" width="{W}" height="2" fill="{RULE}"/><rect x="{W - 120}" y="48" width="120" height="8" fill="#C8C8C8"/>'
        + f'<rect x="0" y="64" width="116" height="120" fill="{INK}"/><g transform="translate(58 124)">{ICONS[icon]}</g>'
        + f'<path d="M116 72H{W - 32}l32 32V184H116z" fill="{YELLOW}"/>'
        + f'<path d="M{W * 0.62:.0f} 72H{W - 32}l32 32V184H{W * 0.62:.0f}z" fill="url(#h)"/>'
        + f'<rect x="116" y="184" width="600" height="12" fill="{INK}"/>'
        + text("//" + title, 150, 150, 64, INK, 1, skew=-12, bold=2.5)
        + text("SECTION", W - 58, 108, 17, INK, 5, "end")
        + text(num, W - 58, 158, 40, INK, 0, "end", bold=1)
    )
    return svg(W, 196, body, defs)


def sub(title, note):
    body = (
        f'<rect width="{W}" height="92" fill="#E4E5E0"/><rect width="10" height="92" fill="{INK}"/>'
        + f'<path d="M34 30l8 8l-8 8l-8-8z" fill="{INK}"/>'
        + text(title, 62, 56, 30, INK, 2, bold=0.8)
        + text(note, W - 32, 54, 15, MUTED, 4, "end")
        + f'<rect x="0" y="88" width="{W}" height="4" fill="{INK}"/><rect x="0" y="88" width="160" height="4" fill="{YELLOW}"/>'
    )
    return svg(W, 92, body)


def chip(label):
    body = (f'<path d="M0 0h212l12 12v40H0z" fill="{YELLOW}"/><rect x="0" y="0" width="8" height="52" fill="{INK}"/>'
            + text(label, 26, 34, 17, INK, 2.5, bold=0.6) + f'<rect x="200" y="40" width="12" height="4" fill="{INK}"/>')
    return svg(224, 52, body)


def button(label, accent, w):
    body = (f'<rect width="{w}" height="72" fill="{INK2}"/><rect width="10" height="72" fill="{accent}"/>'
            + f'<rect x="{w - 6}" y="0" width="6" height="72" fill="{INK}"/>'
            + f'<rect x="28" y="31" width="10" height="10" fill="{accent}"/>'
            + text(label, 54, 45, 20, "#F2F2F2", 3)
            + f'<rect x="10" y="66" width="{w - 16}" height="6" fill="{INK}"/>')
    return svg(w, 72, body)


def banner(kicker, title, tag, art):
    defs = (f'<clipPath id="r"><path d="M820 0H{W}V380H660z"/></clipPath>'
            f'<linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#3A3A3A"/><stop offset="1" stop-color="#DADADA"/></linearGradient>')
    outline = text("ENDFIELD", 1740, 360, 210, "none", 0, "end").replace('fill="none"', f'fill="none" stroke="{INK}" stroke-opacity=".35" stroke-width="3"')
    body = (
        f'<rect width="{W}" height="380" fill="#151515"/><g clip-path="url(#r)"><rect width="{W}" height="380" fill="url(#g)"/>{outline}{art}</g>'
        + f'<path d="M800 0h22L682 380h-22z" fill="{YELLOW}"/>'
        + side_tribar(380)
        + text(kicker, 60, 70, 18, "#9A9A9A", 6)
        + text(title, 56, 186, 92, "#FFFFFF", 0, bold=2)
        + f'<rect x="60" y="236" width="{measure(tag, 22, 4) + 40:.0f}" height="44" fill="{YELLOW}"/>' + text(tag, 80, 267, 22, INK, 4, bold=0.6)
        + f'<rect x="60" y="312" width="220" height="4" fill="{YELLOW}"/><rect x="292" y="312" width="40" height="4" fill="#6A6A6A"/>'
    )
    return svg(W, 380, body, defs)


def side_tribar(h):
    return f'<rect width="12" height="{h / 3:.0f}" fill="{PINK}"/><rect y="{h / 3:.0f}" width="12" height="{h / 3:.0f}" fill="{GREEN}"/><rect y="{2 * h / 3:.0f}" width="12" height="{h / 3:.0f}" fill="{YELLOW}"/>'


def squad_card(x, y, s):
    """A drawn squad sidebar for the banner: rows of chip, label and status."""
    rows, out = [("working", "CLAUDE", "Refactor auth middleware"), ("blocked", "CODEX", "Run migration 0042"),
                 ("done", "CURSOR", "Check index usage"), ("working", "CLAUDE", "Image pipeline to AVIF")], []
    out.append(f'<g transform="translate({x} {y}) scale({s})"><rect width="420" height="290" fill="{PAPER}"/><rect width="420" height="4" fill="{INK}"/>')
    out.append(text("// SQUADS", 18, 34, 15, INK, 2) + text("03/04 ACTIVE", 402, 34, 11, MUTED, 2, "end"))
    for i, (st, prog, task) in enumerate(rows):
        ry = 54 + i * 58
        ring = YELLOW if st == "blocked" else "#FFFFFF"
        out.append(f'<rect x="0" y="{ry}" width="420" height="54" fill="{"#F7F6F2" if st != "blocked" else "#FFFDE0"}"/>')
        out.append(f'<circle cx="34" cy="{ry + 27}" r="17" fill="{INK}" stroke="{ring}" stroke-width="3"/>')
        out.append(text(prog, 62, ry + 22, 11, INK, 2) + text(task, 62, ry + 42, 12, "#444", 0))
        if st == "working":
            out.append(play(352, ry + 12, 9, INK))
        elif st == "blocked":
            out.append(f'<rect x="336" y="{ry + 10}" width="70" height="18" rx="9" fill="{YELLOW}"/>' + text("INPUT", 371, ry + 24, 10, INK, 1, "middle"))
        else:
            out.append(f'<circle cx="372" cy="{ry + 19}" r="9" fill="{LIME}"/>' + tick(367, ry + 14, 10, INK, 2.4))
        for b in range(8):
            out.append(f'<rect x="{338 + b * 8}" y="{ry + 36}" width="6" height="7" fill="{INK if b < 3 + i else "#CFCFCF"}"/>')
    out.append("</g>")
    return "".join(out)


def terminal_card(x, y, s):
    lines = ["$ claude", "> refactor the auth middleware", "  Read  src/auth/session.ts", "  Edit  src/auth/middleware.ts", "  Bash  npm test", "  42 passed, 0 failed"]
    out = [f'<g transform="translate({x} {y}) scale({s})"><rect width="420" height="250" fill="{INK}"/><rect width="420" height="30" fill="#2A2A2A"/>',
           f'<rect width="4" height="250" fill="{YELLOW}"/>', text("CLAUDE // OPUS 5.5  HIGH", 18, 20, 11, "#F2F2F2", 2)]
    for i, line in enumerate(lines):
        out.append(text(line, 20, 64 + i * 30, 13, GREEN if i == 5 else ("#F2F2F2" if i < 2 else "#A9A9A3")))
    out.append("</g>")
    return "".join(out)


def sticker(kind, x, y, rot):
    """Original die-cut stickers drawn from the skin's own status vocabulary."""
    cut = 'stroke="#FFFFFF" stroke-width="10" stroke-linejoin="round" paint-order="stroke" filter="url(#ds)"'
    if kind == "needs-input":
        inner = (f'<path d="M-150 -60h300v120h-300z" fill="{YELLOW}" {cut}/>'
                 f'<path d="M-150 -60h300v120h-300z" fill="url(#hz)"/>'
                 f'<rect x="-132" y="-42" width="84" height="84" fill="{INK}"/>' + text("!", -90, 30, 72, YELLOW, 0, "middle", bold=2)
                 + f'<rect x="-34" y="-34" width="170" height="68" fill="{YELLOW}"/>'
                 + text("NEEDS", -26, -4, 26, INK, 3, bold=1) + text("INPUT", -26, 26, 26, INK, 3, bold=1))
    elif kind == "finished":
        tw = measure("FINISHED", 30, 2)
        left, right = -tw / 2 - 70, tw / 2 + 34
        inner = (f'<rect x="{left:.0f}" y="-50" width="{right - left:.0f}" height="100" rx="50" fill="{LIME}" {cut}/>'
                 f'<circle cx="{left + 50:.0f}" cy="0" r="32" fill="{INK}"/>' + tick(left + 32, -18, 36, LIME, 7)
                 + text("FINISHED", left + 94, 12, 30, INK, 2, bold=1))
    elif kind == "generating":
        tw = measure("GENERATING", 26, 2)
        left, right = -tw / 2 - 80, tw / 2 + 30
        inner = (f'<path d="M{left:.0f} -46H{right:.0f}l28 46l-28 46H{left:.0f}z" fill="{INK}" {cut}/>' + play(left + 22, -20, 40, YELLOW)
                 + text("GENERATING", left + 104, 11, 26, "#FFFFFF", 2, bold=0.8))
    else:
        inner = (f'<circle r="104" fill="{PAPER}" {cut}/><circle r="88" fill="none" stroke="{INK}" stroke-width="3" stroke-dasharray="6 6"/>'
                 + text("FIELD", 0, -14, 24, INK, 3, "middle", bold=1) + text("TESTED", 0, 20, 24, INK, 3, "middle", bold=1)
                 + f'<rect x="-46" y="38" width="92" height="8" fill="{PINK}"/><rect x="-46" y="38" width="30" height="8" fill="{GREEN}"/><rect x="16" y="38" width="30" height="8" fill="{YELLOW}"/>')
    return f'<g transform="translate({x} {y}) rotate({rot})">{inner}</g>'


STICKER_DEFS = hatch("hz", "#00000018", 22, 7) + '<filter id="ds" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="8" stdDeviation="9" flood-opacity=".28"/></filter>'


def hero():
    w, h = 2000, 1500
    defs = (STICKER_DEFS + '<clipPath id="yb"><rect x="70" y="70" width="1780" height="900"/></clipPath>'
            + '<filter id="sh" x="-10%" y="-10%" width="130%" height="130%"><feDropShadow dx="0" dy="30" stdDeviation="30" flood-opacity=".35"/></filter>'
            + hatch("hh", "#00000010", 26, 9))
    title_w = measure("ENDFIELD FOR HERDR", 132)
    body = (
        f'<rect width="{w}" height="{h}" fill="#FFFFFF"/>'
        + f'<rect x="70" y="70" width="1780" height="900" fill="{YELLOW}"/>'
        + f'<g clip-path="url(#yb)">{contours(70, 70, 1780, 900, 7, "#FFFFFF")}</g>'
        + f'<path d="M1960 40L1240 1180l-120-70L1840 -40z" fill="#FFFFFF" opacity=".9"/>'
        + f'<g transform="translate(210 170) rotate(-4)" filter="url(#sh)"><g transform="scale(4.1)">{layout_schematic()}</g></g>'
        + sticker("needs-input", 1560, 330, 8) + sticker("generating", 1500, 800, -6) + sticker("finished", 330, 960, -5)
        + sticker("field-tested", 1790, 1050, 12)
        + play(520, 1080, 64, "#B5B5B5") + play(630, 1080, 64, "#B5B5B5")
        + f'<path d="M80 1190v-60h40v20h-20v40z" fill="#B5B5B5"/>'
        + f'<rect x="70" y="1200" width="1860" height="110" fill="{YELLOW}"/>'
        + text("ENDFIELD FOR HERDR", 112, 1300, 132, INK, -2, bold=4)
        + f'<path d="M{112 + title_w + 10:.0f} 1330v-40h20v60h-40v-20z" fill="#B5B5B5"/>'
        + "".join(f'<circle cx="{1300 + c * 44}" cy="{1080 + r * 40}" r="7" fill="#BDBDBD"/>' for c in range(6) for r in range(3))
        + text("YOUR CODING AGENTS, AS A SQUAD OF OPERATORS", 112, 1376, 40, INK, 1, bold=1)
        + tribar(112, 1396, 300, 10)
        + f'<rect x="70" y="1428" width="1860" height="5" fill="#A0A0A0"/>'
        + text("AN UNOFFICIAL ARKNIGHTS: ENDFIELD FAN LAYOUT FOR THE HERDR DESKTOP APP", 112, 1474, 20, MUTED, 3)
        + barcode(1640, 1446, 240, 34, 3, INK)
    )
    return svg(w, h, body, defs)


def stickers():
    defs = STICKER_DEFS
    body = (sticker("generating", 220, 120, -4) + sticker("needs-input", 640, 120, 3) + sticker("finished", 1080, 118, -3)
            + sticker("field-tested", 1520, 120, 9))
    return svg(W, 240, body, defs)


def divider():
    body = (f'<rect y="26" width="{W}" height="3" fill="{MUTED}"/><rect x="0" y="20" width="220" height="15" fill="{YELLOW}"/>'
            + "".join(f'<rect x="{250 + i * 22}" y="20" width="12" height="15" fill="{MUTED}"/>' for i in range(4))
            + f'<path d="M{W - 40} 14l14 14l-14 14l-14-14z" fill="{INK}"/>')
    return svg(W, 56, body)


def signoff():
    defs = hatch("sz", YELLOW, 40, 16)
    body = (
        f'<rect y="12" width="{W}" height="200" fill="#1E1E1E"/><rect x="12" y="24" width="156" height="176" fill="url(#sz)"/>'
        + text("END OF TRANSMISSIO", 222, 102, 44, "#FFFFFF", 8, bold=1)
        + f'<rect x="{222 + measure("END OF TRANSMISSIO", 44, 8) + 4:.0f}" y="58" width="50" height="56" fill="{YELLOW}"/>'
        + text("N", 222 + measure("END OF TRANSMISSIO", 44, 8) + 29, 102, 44, INK, 0, "middle", bold=1)
        + text("ENDFIELD FOR HERDR // SEE YOU IN THE FIELD, ENDMINISTRATOR.", 222, 152, 17, "#8A8A8A", 5)
        + barcode(1494, 68, 210, 52, 11, "#E8E8E8")
        + f'<rect x="{1702 - measure("SIGNAL CLOSED", 17, 4) - 22:.0f}" y="152" width="10" height="10" fill="{YELLOW}"/>' + text("SIGNAL CLOSED", 1702, 164, 17, YELLOW, 4, "end", bold=0.6)
        + tribar(168, 204, W - 180, 8)
    )
    return svg(W, 224, body, defs)


def footer():
    body = (f'<rect width="{W}" height="192" fill="{INK}"/><rect x="0" y="0" width="{W}" height="6" fill="{YELLOW}"/>'
            + f'<rect x="580" y="54" width="600" height="84" fill="none" stroke="#F4F4F2" stroke-width="3"/>'
            + text("[ REPORT A BUG ]", 880, 110, 34, "#F4F4F2", 6, "middle", bold=0.8)
            + text("ISSUES // GITHUB", 60, 104, 16, "#6C6D68", 5) + text("RETURN TO BASE", W - 60, 104, 16, "#6C6D68", 5, "end"))
    return svg(W, 192, body)


def windows_art():
    return squad_card(900, 46, 0.95) + terminal_card(1330, 110, 0.88)


def setup_art():
    lines = ["node scripts/install.mjs", "herdr-app do layout.switch --name endfield", "node scripts/fetch-operators.mjs --accept"]
    out = [f'<g transform="translate(1000 64)"><rect width="700" height="250" fill="{INK}"/><rect width="700" height="34" fill="#2A2A2A"/>',
           f'<rect width="6" height="250" fill="{YELLOW}"/>', text("TERMINAL // HERDR-ENDFIELD", 22, 23, 13, "#F2F2F2", 3)]
    for i, line in enumerate(lines):
        out.append(text("$", 24, 90 + i * 52, 18, YELLOW) + text(line, 50, 90 + i * 52, 18, "#F2F2F2"))
    out.append(tick(24, 210, 18, GREEN, 3) + text("LAYOUT ENDFIELD ACTIVE", 54, 226, 15, GREEN, 3) + "</g>")
    return "".join(out)


PANELS = {
    "hero": hero,
    "stickers": stickers,
    "section-01-start": lambda: section("01", "QUICK START", "download"),
    "section-02-features": lambda: section("02", "FIELD KIT", "grid"),
    "section-03-extras": lambda: section("03", "EXTRAS", "layers"),
    "section-04-credits": lambda: section("04", "CREDITS", "diamond"),
    "sub-sidebar": lambda: sub("SQUAD SIDEBAR", "SIDEBAR // LEFT"),
    "sub-panels": lambda: sub("PANELS & PANES", "WORK AREA // CENTRE"),
    "sub-command": lambda: sub("COMMAND", "DISPATCH // REPORT // COMMS"),
    "sub-docs": lambda: sub("FIELD MANUALS", "DOCS // MORE"),
    "banner-install": lambda: banner("DEPLOY 01 / HERDR LAYOUT", "Install", "NODE 18+ / GIT / HERDR", setup_art()),
    "banner-squad": lambda: banner("FIELD OPS / ENDFIELD", "Squads", "ONE SQUAD PER SPACE", windows_art()),
    "divider": divider,
    "signoff": signoff,
    "footer": footer,
    "button-license": lambda: button("MIT LICENSE", GREEN, 270),
    "button-herdr": lambda: button("FOR HERDR", BLUE, 250),
    "button-setup": lambda: button("SETUP GUIDE", YELLOW, 280),
    "button-bug": lambda: button("REPORT A BUG", ORANGE, 300),
    **{f"chip-{k}": (lambda label=k: chip(label.upper().replace("-", " "))) for k in
       ("install", "switch", "portraits", "undo", "statusline", "prompt", "made-by", "inspired-by", "license", "legal")},
}

if __name__ == "__main__":
    for name, make in PANELS.items():
        (OUT / f"{name}.svg").write_text(make(), encoding="utf-8")
    print(f"wrote {len(PANELS)} panels to {OUT.relative_to(ROOT)}")
