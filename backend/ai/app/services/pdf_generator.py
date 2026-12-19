"""Redacted incident report PDF (ReportLab).

URLs are defanged and never rendered as links. ReportLab has no complex-script
shaping, so Hindi/Bengali text is rendered in English with a note.
"""
from __future__ import annotations

import io
import re
from datetime import datetime, timezone
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

_URL = re.compile(r"(?i)\bhttps?://")


def defang(text: str) -> str:
    t = _URL.sub(lambda m: m.group(0).lower().replace("http", "hxxp"), text)
    return re.sub(r"(?i)\b([a-z0-9\-]+)\.(com|in|net|org|xyz|top|co|info|io|app|online|site|test|example|gov)\b", r"\1[.]\2", t)


def _latin(text: str) -> str:
    """Characters ReportLab's core fonts cannot shape are replaced, never silently dropped."""
    if all(ord(c) < 256 for c in text):
        return text
    return re.sub(r"[^\x00-\xff]+", "[…]", text) + " [non-Latin text omitted in PDF; see the FRAUDX app]"


def _p(text: str, style) -> Paragraph:
    return Paragraph(escape(_latin(defang(str(text)))), style)


def _ts(ms: int | None) -> str:
    if not ms:
        return "n/a"
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def build_incident_pdf(incident: dict, report: dict | None) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                            title="FRAUDX incident report", author="FRAUDX")
    ss = getSampleStyleSheet()
    body, h2, small = ss["BodyText"], ss["Heading2"], ParagraphStyle("small", parent=ss["BodyText"], fontSize=8, textColor=colors.grey)
    plan = incident.get("plan") or {}
    el = [Paragraph("FRAUDX incident report", ss["Title"]),
          _p(f"Incident ID: {incident['_id']}   Created: {_ts(incident.get('createdAt'))}   Status: {incident.get('status')}", body),
          _p("This document is redacted. Sensitive values were removed before analysis. Links are shown in a non-clickable, defanged form.", small),
          Spacer(1, 6)]

    if report:
        risk = report.get("risk", {})
        el += [Paragraph("Investigation summary", h2),
               _p(f"Investigation time: {_ts(report.get('generatedAt'))}   Status: {report.get('status')}", body),
               _p(f"Risk band: {risk.get('band')}   Score: {risk.get('score')}   Evidence coverage: {int(round((risk.get('coverage') or 0) * 100))}%   Policy: {risk.get('policyVersion')}", body),
               _p(report.get("classification", {}).get("summary", "") if report.get("classification", {}).get("language") == "en" else
                  "Summary available in the app in your chosen language.", body),
               _p("The risk score is an evidence-weighted index, not a probability of fraud.", small)]
        rows = [["Finding", "Source", "Verification", "Evidence"]]
        for f in report.get("findings", [])[:25]:
            if f.get("severity", 0) <= 0 and f.get("evidenceGroup") != "privacy":
                continue
            rows.append([_p(f.get("indicatorType", "").replace("_", " "), small), _p(f.get("sourceRef") or f.get("agent"), small),
                         _p(f.get("verification"), small), _p((f.get("excerpt") or f.get("explanation") or "")[:220], small)])
        if len(rows) > 1:
            t = Table(rows, colWidths=[38 * mm, 42 * mm, 22 * mm, 72 * mm], repeatRows=1)
            t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.25, colors.grey), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eeeeee")),
                                   ("VALIGN", (0, 0), (-1, -1), "TOP"), ("FONTSIZE", (0, 0), (-1, 0), 8)]))
            el += [Paragraph("Detected findings", h2), t]
        srcs = report.get("reputation", {}).get("sources", [])
        el.append(Paragraph("Evidence sources", h2))
        if srcs:
            for s in srcs:
                el.append(_p(f"{s.get('provider')}: {s.get('verdict')} ({s.get('status')}), observed {_ts(s.get('observedAt'))}. {s.get('attribution') or ''}", body))
        else:
            el.append(_p("No external reputation source returned a verdict for this investigation.", body))
        for m in report.get("relatedPatterns", [])[:5]:
            src = m.get("source") or {}
            el.append(_p(f"Reviewed pattern '{m.get('title')}' ({m.get('category')}), source: {src.get('title')} ({src.get('kind')})"
                         + (" - synthetic example" if m.get("synthetic") else ""), small))

    el.append(Paragraph("User-provided timeline", h2))
    tl = incident.get("timeline") or []
    el += [_p(f"{_ts(e['at'])}: {e['description']}", body) for e in tl] or [_p("No timeline entries.", body)]

    el.append(Paragraph("Recommended actions", h2))
    if plan.get("translated"):
        el.append(_p("Guidance is shown in English in this PDF; the localized version is available in the app.", small))
    for a in plan.get("immediateActions", []) + plan.get("recoveryChecklist", []):
        el.append(_p(f"- {a.get('textEn') or a.get('text')}", body))

    el.append(Paragraph("Official reporting resources", h2))
    from app.services.incident_response import OFFICIAL_RESOURCES
    for r in OFFICIAL_RESOURCES:
        el.append(Paragraph(escape(f"{r['name']}: {r['contact']}"), body))

    el.append(Paragraph("Limitations", h2))
    lims = list(dict.fromkeys((report or {}).get("limitations", []) + [
        "FRAUDX does not file complaints or contact anyone on your behalf and cannot guarantee recovery of money.",
        "This report is not a legal document and is not a determination of guilt of any person.",
    ]))
    el += [_p(f"- {l}", small) for l in lims[:12]]
    doc.build(el)
    return buf.getvalue()
