"""Incident response APIs and redacted PDF export."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response

from app.models.api import IncidentCreate, IncidentExport, IncidentPatch
from app.security.auth import Principal, current_user
from app.services.incident_response import build_plan, infer_scenarios
from app.services.pdf_generator import build_incident_pdf

router = APIRouter(prefix="/v1/incidents", tags=["incident response"])


async def _report(convex, user_id: str, scan_id: str | None) -> dict | None:
    if not scan_id:
        return None
    res = await convex.call("scans.reportForUser", {"userId": user_id, "scanId": scan_id})
    return res.get("report")


def _plan(body_scen: list[str], lang: str, report: dict | None, timeline: list[dict]) -> dict:
    findings = (report or {}).get("findings", [])
    scen = sorted(set(body_scen) | set(infer_scenarios(findings, (report or {}).get("privacy", {}).get("detectedTypes", []))))
    return build_plan(scen, lang, findings, timeline)


@router.post("", status_code=201)
async def create_incident(body: IncidentCreate, request: Request, principal: Principal = Depends(current_user)) -> dict:
    convex = request.app.state.convex
    gateway = request.app.state.gateway
    report = await _report(convex, principal.user_id, body.scanId)
    lang = body.language or (report or {}).get("classification", {}).get("language") or "en"
    timeline = [{"at": e.at, "description": gateway.redact(e.description).redacted_text} for e in body.timeline]
    plan = _plan(list(body.scenarios), lang, report, timeline)
    incident_id = await convex.call("incidents.createForUser", {
        "userId": principal.user_id, **({"scanId": body.scanId} if body.scanId else {}), "scenarios": plan["scenarios"],
        "language": plan["language"], "timeline": timeline, "plan": plan}, retries=0)
    return {"incidentId": incident_id, "plan": plan}


@router.get("/{incident_id}")
async def get_incident(incident_id: str, request: Request, principal: Principal = Depends(current_user)) -> dict:
    return await request.app.state.convex.call("incidents.getForUser", {"userId": principal.user_id, "incidentId": incident_id})


@router.patch("/{incident_id}")
async def update_incident(incident_id: str, body: IncidentPatch, request: Request, principal: Principal = Depends(current_user)) -> dict:
    convex = request.app.state.convex
    current = await convex.call("incidents.getForUser", {"userId": principal.user_id, "incidentId": incident_id})
    timeline = ([{"at": e.at, "description": request.app.state.gateway.redact(e.description).redacted_text} for e in body.timeline]
                if body.timeline is not None else current["timeline"])
    report = await _report(convex, principal.user_id, current.get("scanId"))
    plan = _plan(body.scenarios or current["scenarios"], body.language or current["language"], report, timeline)
    args = {"userId": principal.user_id, "incidentId": incident_id, "scenarios": plan["scenarios"], "timeline": timeline, "plan": plan, "language": plan["language"]}
    if body.status:
        args["status"] = body.status
    if body.completedSteps is not None:
        args["completedSteps"] = [k[:120] for k in body.completedSteps]
    return await convex.call("incidents.updateForUser", args)


@router.delete("/{incident_id}", status_code=204)
async def delete_incident(incident_id: str, request: Request, principal: Principal = Depends(current_user)) -> None:
    await request.app.state.convex.call("incidents.removeForUser", {"userId": principal.user_id, "incidentId": incident_id})


@router.post("/export")
async def export_incident(body: IncidentExport, request: Request, principal: Principal = Depends(current_user)) -> Response:
    request.app.state.limiter.check(f"pdf:{principal.user_id}", 10, 60)
    convex = request.app.state.convex
    incident = await convex.call("incidents.getForUser", {"userId": principal.user_id, "incidentId": body.incidentId})
    report = await _report(convex, principal.user_id, incident.get("scanId"))
    pdf = build_incident_pdf(incident, report)
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="noxis-incident-{body.incidentId[:12]}.pdf"', "Cache-Control": "no-store"})
