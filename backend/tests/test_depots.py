"""End-to-end verification of all 12 MARGIVA Depot Registration & Management scenarios."""

from __future__ import annotations

import io
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
for p in (str(ROOT), str(BACKEND)):
    if p not in sys.path:
        sys.path.insert(0, p)

TEST_DB = BACKEND / "test_depots.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["GPS_SIMULATION_ENABLED"] = "false"
os.environ["ENABLE_OSRM"] = "false"
os.environ["SEED_ADMIN_EMAIL"] = "admin@depots.test"
os.environ["SEED_ADMIN_PASSWORD"] = "AdminDepots123!"

from app.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_database  # noqa: E402


@pytest.fixture(scope="module")
def client():
    if TEST_DB.exists():
        TEST_DB.unlink()
    with TestClient(app) as c:
        db = SessionLocal()
        try:
            seed_database(db, force_reset=True, include_demo=True)
        finally:
            db.close()
        yield c
    if TEST_DB.exists():
        try:
            TEST_DB.unlink()
        except Exception:
            pass


def _auth(client: TestClient, email: str, password: str) -> dict:
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _create_approved_depot_manager(client: TestClient, admin_hdr: dict, email: str, name: str) -> dict:
    reg = client.post(
        "/api/auth/register",
        json={"email": email, "full_name": name, "password": "MgrPassword1!", "role": "Depot Manager"},
    )
    assert reg.status_code == 201 and reg.json()["status"] == "pending_approval"
    uid = reg.json()["user"]["id"]
    app_r = client.post(f"/api/admin/requests/{uid}/approve", json={"role": "Depot Manager"}, headers=admin_hdr)
    assert app_r.status_code == 200
    return _auth(client, email, "MgrPassword1!")


def test_all_12_depot_registration_and_management_scenarios(client: TestClient):
    admin_hdr = _auth(client, "admin@depots.test", "AdminDepots123!")
    lm_hdr = _auth(client, "manager@fleetopt.local", "manager123")
    dm1_hdr = _create_approved_depot_manager(client, admin_hdr, "dm1@depots.test", "Depot Mgr One")
    dm2_hdr = _create_approved_depot_manager(client, admin_hdr, "dm2@depots.test", "Depot Mgr Two")

    # 1 & 3. Depot Manager registers a new depot -> auto code + PENDING status
    payload = {
        "name": "Nellore Port Freight Hub",
        "depot_type": "Regional Depot",
        "description": "Port-linked steel & machinery hub",
        "year_established": 2024,
        "state": "Andhra Pradesh",
        "district": "Nellore",
        "city": "Nellore",
        "address": "Krishnapatnam Port Road, Plot 14",
        "pincode": "524344",
        "latitude": 14.2501,
        "longitude": 80.1234,
        "contact_phone": "+91-98480-55555",
        "contact_email": "nellore@depots.test",
        "loading_capacity_tons": 300,
        "infrastructure_details": {
            "total_area": 5.5,
            "area_unit": "acres",
            "loading_bays": 8,
            "parking_capacity": 25,
            "storage_capacity_mt": 1200,
            "weighbridge": True,
            "fuel_station": True,
            "maintenance_facility": False,
        },
        "operational_capacity": {
            "daily_loading_mt": 300,
            "daily_unloading_mt": 280,
            "supported_vehicle_categories": ["Heavy-duty truck", "Low-bed trailer"],
        },
    }
    r1 = client.post("/api/depots/register", json=payload, headers=dm1_hdr)
    assert r1.status_code == 201, r1.text
    d1 = r1.json()
    assert d1["code"].startswith("DEP-")
    assert d1["approval_status"] == "Pending"

    # 2. Duplicate depot registration detected & flagged for review
    r_dup = client.post("/api/depots/register", json=payload, headers=dm1_hdr)
    assert r_dup.status_code == 201
    assert len(r_dup.json()["possible_duplicates"]) >= 1
    dup_id = r_dup.json()["id"]

    # 4. Logistics Manager receives notification
    lm_notifs = client.get("/api/notifications", headers=lm_hdr).json()
    assert any("Nellore Port Freight Hub" in n["title"] for n in lm_notifs)

    # Upload depot document privately
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"
    doc_up = client.post(
        f"/api/depots/{d1['id']}/documents",
        data={"document_type": "Ownership / Lease Document"},
        files={"file": ("lease.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        headers=dm1_hdr,
    )
    assert doc_up.status_code == 201, doc_up.text
    doc_id = doc_up.json()["id"]
    assert client.get(f"/api/depots/{d1['id']}/documents/{doc_id}/file", headers=dm1_hdr).status_code == 200

    # 5. Depot Manager CANNOT approve their own depot (403)
    self_app = client.post(f"/api/depots/{d1['id']}/approve", json={}, headers=dm1_hdr)
    assert self_app.status_code == 403

    # 10. Unauthorized Depot Manager CANNOT access another manager's depot or docs (403)
    assert client.get(f"/api/depots/{d1['id']}", headers=dm2_hdr).status_code == 403
    assert client.put(f"/api/depots/{d1['id']}", json={"description": "Hacked"}, headers=dm2_hdr).status_code == 403
    assert client.get(f"/api/depots/{d1['id']}/documents/{doc_id}/file", headers=dm2_hdr).status_code == 403
    assert client.get("/api/depots/my", headers=dm2_hdr).json() == []

    # 6 & 7. Logistics Manager approves depot -> appears in network summary as Approved
    app_d = client.post(f"/api/depots/{d1['id']}/approve", json={"reason": "Site verified"}, headers=lm_hdr)
    assert app_d.status_code == 200 and app_d.json()["approval_status"] == "Approved"
    net = client.get("/api/depots/network/summary", headers=lm_hdr).json()
    assert any(x["id"] == d1["id"] and x["approval_status"] == "Approved" for x in net["depots"])

    # 8. Reject duplicate requires reason and stores rejection_reason
    bad_rej = client.post(f"/api/depots/{dup_id}/reject", json={"reason": ""}, headers=lm_hdr)
    assert bad_rej.status_code == 400
    rej = client.post(f"/api/depots/{dup_id}/reject", json={"reason": "Duplicate submission"}, headers=lm_hdr)
    assert rej.status_code == 200
    assert rej.json()["approval_status"] == "Rejected"
    assert rej.json()["rejection_reason"] == "Duplicate submission"

    # 9. Depot Manager can edit non-critical details without reverification; critical edit triggers Pending
    e1 = client.put(f"/api/depots/{d1['id']}", json={"description": "Updated description"}, headers=dm1_hdr)
    assert e1.status_code == 200 and e1.json()["reverification_triggered"] is False
    assert e1.json()["approval_status"] == "Approved"
    e2 = client.put(f"/api/depots/{d1['id']}", json={"loading_capacity_tons": 450}, headers=dm1_hdr)
    assert e2.status_code == 200 and e2.json()["reverification_triggered"] is True
    assert e2.json()["approval_status"] == "Pending"

    # 11. Optimization excludes Pending / Rejected depots
    opt = client.post("/api/optimization/run", json={"objective": "min_distance", "apply_routes": False}, headers=lm_hdr)
    assert opt.status_code == 200
    used_depot_ids = {r["depot_id"] for r in opt.json()["routes"]}
    assert d1["id"] not in used_depot_ids and dup_id not in used_depot_ids

    # Re-approve d1, then test 12. Vehicle transferred atomically (belongs to ONLY one depot)
    assert client.post(f"/api/depots/{d1['id']}/approve", json={}, headers=lm_hdr).status_code == 200
    veh = client.get("/api/vehicles", headers=lm_hdr).json()[0]
    old_depot_id = veh["assigned_depot_id"]
    tr = client.post(
        f"/api/depots/{d1['id']}/transfer-vehicle",
        json={"vehicle_id": veh["id"], "reason": "Rebalance hub"},
        headers=lm_hdr,
    )
    assert tr.status_code == 200 and tr.json()["assigned_depot_id"] == d1["id"]
    # Verify old depot no longer counts this vehicle
    old_vehs = client.get(f"/api/depots/{old_depot_id}/vehicles", headers=lm_hdr).json()
    new_vehs = client.get(f"/api/depots/{d1['id']}/vehicles", headers=lm_hdr).json()
    assert all(v["id"] != veh["id"] for v in old_vehs)
    assert any(v["id"] == veh["id"] for v in new_vehs)
