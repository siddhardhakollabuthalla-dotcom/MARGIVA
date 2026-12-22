"""End-to-end tests for Customer Portal, Manager phone login, Bookings, Billing, Expired-Doc & Maintenance blocks, Support & Audit."""

from __future__ import annotations

import io
import os
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
for p in (str(ROOT), str(BACKEND)):
    if p not in sys.path:
        sys.path.insert(0, p)

TEST_DB = BACKEND / "test_portal.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["GPS_SIMULATION_ENABLED"] = "false"
os.environ["ENABLE_OSRM"] = "false"
os.environ["SEED_ADMIN_EMAIL"] = "admin@portal.test"
os.environ["SEED_ADMIN_PASSWORD"] = "AdminPortal123!"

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


def _auth(client: TestClient, identifier: str, password: str) -> dict:
    r = client.post("/api/auth/login", json={"identifier": identifier, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_customer_manager_portals_and_dispatch_rules(client: TestClient):
    admin_hdr = _auth(client, "admin@portal.test", "AdminPortal123!")
    lm_hdr = _auth(client, "manager@fleetopt.local", "manager123")

    # 1. Customer registers with city/state/phone -> logs in by PHONE AND EMAIL
    reg = client.post(
        "/api/auth/register",
        json={
            "email": "shipper@portal.test",
            "full_name": "Meera Logistics",
            "phone": "+919848011223",
            "password": "ShipperPass1!",
            "role": "Customer",
            "address": "Plot 9, Industrial Area",
            "city": "Vijayawada",
            "state": "Andhra Pradesh",
        },
    )
    assert reg.status_code == 201 and reg.json()["status"] == "approved"
    cust_hdr = _auth(client, "+919848011223", "ShipperPass1!")

    # 2. Customer blocked from manager/admin endpoints
    assert client.get("/api/depots/network/summary", headers=cust_hdr).status_code == 403
    assert client.get("/api/portal/audit-logs", headers=cust_hdr).status_code == 403

    # 3. Smart vehicle recommendation (35 MT rejects <= 20 MT, recommends >= 35 MT)
    rec = client.get(
        "/api/portal/recommend-vehicles?weight_tons=35&pickup_lat=16.5&pickup_lng=80.65&delivery_lat=17.68&delivery_lng=83.21",
        headers=cust_hdr,
    )
    assert rec.status_code == 200
    by_type = {x["vehicle_type"]: x for x in rec.json()["recommendations"]}
    assert by_type["Standard truck"]["suitable"] is False
    assert by_type["Low-bed trailer"]["suitable"] is True
    assert rec.json()["distance_km"] > 0

    # 4. Customer tries booking 35 MT on Standard truck -> rejected (400)
    bad_bkg = client.post(
        "/api/portal/bookings",
        json={
            "pickup_address": "Vijayawada",
            "delivery_address": "Visakhapatnam",
            "cargo_description": "Turbine",
            "cargo_weight_tons": 35,
            "required_vehicle_type": "Standard truck",
        },
        headers=cust_hdr,
    )
    assert bad_bkg.status_code == 400

    # 5. Valid booking on Low-bed trailer -> auto-generates Pending Invoice
    ok_bkg = client.post(
        "/api/portal/bookings",
        json={
            "pickup_address": "Vijayawada",
            "pickup_lat": 16.5,
            "pickup_lng": 80.65,
            "delivery_address": "Visakhapatnam",
            "delivery_lat": 17.68,
            "delivery_lng": 83.21,
            "cargo_description": "Heavy Turbine",
            "cargo_weight_tons": 25,
            "required_vehicle_type": "Low-bed trailer",
        },
        headers=cust_hdr,
    )
    assert ok_bkg.status_code == 201, ok_bkg.text
    bkg_id = ok_bkg.json()["id"]
    invs = client.get("/api/portal/invoices", headers=cust_hdr).json()
    assert len(invs) == 1 and invs[0]["status"] == "Pending"

    # Customer dashboard summary reflects real DB counts
    csum = client.get("/api/portal/customer/summary", headers=cust_hdr).json()
    assert csum["total_bookings"] == 1 and csum["pending_invoices_count"] == 1

    # 6. Support ticket created
    tkt = client.post(
        "/api/portal/support",
        json={"booking_id": bkg_id, "category": "Shipment Issue", "subject": "Crane needed", "message": "Need crane at pickup"},
        headers=cust_hdr,
    )
    assert tkt.status_code == 201

    # 7. Upload EXPIRED mandatory Insurance doc on a vehicle -> dispatch MUST be blocked!
    depots = client.get("/api/depots", headers=lm_hdr).json()
    vehs = client.get("/api/vehicles", headers=lm_hdr).json()
    big_veh = next(v for v in vehs if v["max_capacity_tons"] >= 30 and v["status"] == "Available")
    fake_pdf = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"
    exp_doc = client.post(
        "/api/documents/upload",
        data={
            "vehicle_id": str(big_veh["id"]),
            "document_type": "Insurance",
            "expiry_date": (date.today() - timedelta(days=5)).isoformat(),
        },
        files={"file": ("ins.pdf", io.BytesIO(fake_pdf), "application/pdf")},
        headers=lm_hdr,
    )
    assert exp_doc.status_code == 201
    blocked_exp = client.put(
        f"/api/portal/bookings/{bkg_id}/assign",
        json={"depot_id": depots[0]["id"], "vehicle_id": big_veh["id"]},
        headers=lm_hdr,
    )
    assert blocked_exp.status_code == 400 and "expired" in blocked_exp.json()["detail"].lower()

    # 8. Log maintenance marking another vehicle Under Maintenance -> allocation blocked!
    clean_veh = next(v for v in vehs if v["id"] != big_veh["id"] and v["max_capacity_tons"] >= 25)
    mnt = client.post(
        "/api/portal/maintenance",
        json={
            "vehicle_id": clean_veh["id"],
            "service_type": "Brake Overhaul",
            "service_date": date.today().isoformat(),
            "expense": 18500,
            "downtime_hours": 12,
            "mark_under_maintenance": True,
        },
        headers=lm_hdr,
    )
    assert mnt.status_code == 201 and mnt.json()["vehicle_status"] == "Under Maintenance"
    blocked_mnt = client.put(
        f"/api/portal/bookings/{bkg_id}/assign",
        json={"depot_id": depots[0]["id"], "vehicle_id": clean_veh["id"]},
        headers=lm_hdr,
    )
    assert blocked_mnt.status_code == 400 and "maintenance" in blocked_mnt.json()["detail"].lower()

    # 9. Audit logs captured actions
    logs = client.get("/api/portal/audit-logs", headers=admin_hdr).json()
    actions = {l["action"] for l in logs}
    assert {"REGISTER", "LOGIN", "CREATE_BOOKING", "LOG_MAINTENANCE"}.issubset(actions)
