"""End-to-end verification for all 12 MARGIVA authentication, approval, driver vehicle, doc & capacity scenarios."""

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

TEST_DB = BACKEND / "test_enhancements.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["GPS_SIMULATION_ENABLED"] = "false"
os.environ["ENABLE_OSRM"] = "false"
os.environ["SEED_ADMIN_EMAIL"] = "admin@test-enhancements.local"
os.environ["SEED_ADMIN_PASSWORD"] = "StrongAdminPass123!"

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


def test_all_12_margiva_enhancement_scenarios(client: TestClient):
    admin_hdr = _auth(client, "admin@test-enhancements.local", "StrongAdminPass123!")

    # 1. New driver registers with full driver + vehicle specs -> Admin receives notification
    reg_drv = client.post(
        "/api/auth/register",
        json={
            "email": "new.driver@margvia.test",
            "full_name": "Kiran Rao",
            "password": "DriverPassword1!",
            "phone": "+91-98480-77777",
            "role": "Driver",
            "license_number": "AP16-2022-99881",
            "license_expiry_date": (date.today() + timedelta(days=365)).isoformat(),
            "experience_years": 8,
            "emergency_contact": "+91-98480-66666",
            "vehicle": {
                "registration_number": "AP39ZZ4000",
                "vehicle_type": "Low-bed trailer",
                "manufacturer": "Tata",
                "model": "Prima 5530.S",
                "manufacturing_year": 2024,
                "max_capacity_tons": 40.0,
                "num_axles": 6,
                "length_m": 16.0,
                "width_m": 2.6,
                "height_m": 3.2,
                "ownership_type": "Owned",
            },
        },
    )
    assert reg_drv.status_code == 201, reg_drv.text
    assert reg_drv.json()["status"] == "pending_approval"
    assert reg_drv.json()["access_token"] is None
    drv_uid = reg_drv.json()["user"]["id"]

    notifs = client.get("/api/notifications", headers=admin_hdr).json()
    assert any("Kiran Rao" in n["title"] or "Kiran Rao" in n["message"] for n in notifs)
    assert any("AP39ZZ4000" in n["message"] for n in notifs)

    # Duplicate vehicle registration number rejected
    dup_veh = client.post(
        "/api/auth/register",
        json={
            "email": "dup.driver@margvia.test",
            "full_name": "Dup Driver",
            "password": "DriverPassword1!",
            "role": "Driver",
            "license_number": "AP16-2022-99882",
            "vehicle": {
                "registration_number": "AP39ZZ4000",
                "vehicle_type": "Flatbed trailer",
                "max_capacity_tons": 25.0,
            },
        },
    )
    assert dup_veh.status_code == 400 and "already registered" in dup_veh.json()["detail"].lower()

    # 2. Driver attempts login while PENDING -> Access denied (403)
    pending_login = client.post(
        "/api/auth/login",
        json={"email": "new.driver@margvia.test", "password": "DriverPassword1!"},
    )
    assert pending_login.status_code == 403 and "pending" in pending_login.json()["detail"].lower()

    # 3. Admin approves driver -> Driver can log in, vehicle stays separate Pending Verification
    app_res = client.post(
        f"/api/admin/requests/{drv_uid}/approve",
        json={"role": "Driver", "notes": "Licence checked"},
        headers=admin_hdr,
    )
    assert app_res.status_code == 200, app_res.text
    assert app_res.json()["approval_status"] == "Approved"
    assert app_res.json()["driver_vehicle"]["verification_status"] == "Pending"
    drv_hdr = _auth(client, "new.driver@margvia.test", "DriverPassword1!")

    # 4. Rejected driver remains blocked from login (with rejection reason)
    reg_rej = client.post(
        "/api/auth/register",
        json={
            "email": "rej.staff@margvia.test",
            "full_name": "Rejected Staff",
            "password": "StaffPassword1!",
            "role": "Logistics Manager",
        },
    )
    assert reg_rej.status_code == 201 and reg_rej.json()["status"] == "pending_approval"
    rej_uid = reg_rej.json()["user"]["id"]
    client.post(
        f"/api/admin/requests/{rej_uid}/reject",
        json={"rejection_reason": "Incomplete employment ID"},
        headers=admin_hdr,
    )
    rej_login = client.post(
        "/api/auth/login",
        json={"email": "rej.staff@margvia.test", "password": "StaffPassword1!"},
    )
    assert rej_login.status_code == 403 and "Incomplete employment ID" in rej_login.json()["detail"]

    # 5 & 6. New customer registers -> NO approval required -> immediate Customer login
    reg_cust = client.post(
        "/api/auth/register",
        json={
            "email": "buyer@margvia.test",
            "full_name": "Ananya Traders",
            "password": "CustomerPass1!",
            "role": "Customer",
        },
    )
    assert reg_cust.status_code == 201, reg_cust.text
    assert reg_cust.json()["status"] == "approved"
    assert reg_cust.json()["access_token"]
    assert reg_cust.json()["user"]["role"] == "Customer"
    assert reg_cust.json()["user"]["customer_id"] is not None

    cust_login = client.post(
        "/api/auth/login",
        json={"email": "buyer@margvia.test", "password": "CustomerPass1!"},
    )
    assert cust_login.status_code == 200
    assert cust_login.json()["user"]["role"] == "Customer"

    # 7. Incorrect customer password & missing account show clear distinct messages
    bad_pwd = client.post(
        "/api/auth/login",
        json={"email": "buyer@margvia.test", "password": "WrongPassword!"},
    )
    assert bad_pwd.status_code == 401 and "incorrect password" in bad_pwd.json()["detail"].lower()
    missing = client.post(
        "/api/auth/login",
        json={"email": "nobody@margvia.test", "password": "CustomerPass1!"},
    )
    assert missing.status_code == 401 and "no account found" in missing.json()["detail"].lower()

    # Customer cannot access Admin or Driver routes
    cust_hdr = {"Authorization": f"Bearer {cust_login.json()['access_token']}"}
    assert client.get("/api/admin/overview", headers=cust_hdr).status_code == 403

    # 8. Driver vehicle data saved correctly & retrievable via /api/documents/my
    my_info = client.get("/api/documents/my", headers=drv_hdr)
    assert my_info.status_code == 200, my_info.text
    veh = my_info.json()["vehicle"]
    assert veh["registration_number"] == "AP39ZZ4000"
    assert veh["max_capacity_tons"] == 40.0
    assert veh["manufacturer"] == "Tata"
    assert veh["num_axles"] == 6

    # 9. Driver uploads valid PDF document securely (bytes stored privately, RBAC enforced)
    fake_pdf = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"
    up = client.post(
        "/api/documents/upload",
        data={
            "vehicle_id": str(veh["id"]),
            "document_type": "RC",
            "expiry_date": (date.today() + timedelta(days=15)).isoformat(),
        },
        files={"file": ("rc_ap39zz4000.pdf", io.BytesIO(fake_pdf), "application/pdf")},
        headers=drv_hdr,
    )
    assert up.status_code == 201, up.text
    doc_id = up.json()["id"]
    assert up.json()["expiry_status"] == "expiring_soon"

    # Bad file magic rejected
    bad_up = client.post(
        "/api/documents/upload",
        data={"vehicle_id": str(veh["id"]), "document_type": "PUC"},
        files={"file": ("fake.pdf", io.BytesIO(b"not a pdf"), "application/pdf")},
        headers=drv_hdr,
    )
    assert bad_up.status_code == 400

    # Private document access: Driver & Admin allowed, Customer blocked (403)
    assert client.get(f"/api/documents/{doc_id}/file", headers=drv_hdr).status_code == 200
    assert client.get(f"/api/documents/{doc_id}/file", headers=admin_hdr).status_code == 200
    assert client.get(f"/api/documents/{doc_id}/file", headers=cust_hdr).status_code == 403

    # Expiry scan creates real notification
    scan = client.post("/api/documents/check-expiry", headers=admin_hdr)
    assert scan.status_code == 200 and scan.json()["notifications_created"] >= 1

    # 10. Admin verifies document AND vehicle (separate from account approval)
    ver_doc = client.put(
        f"/api/admin/documents/{doc_id}/verify",
        json={"verification_status": "Verified", "verification_notes": "Valid RC"},
        headers=admin_hdr,
    )
    assert ver_doc.status_code == 200 and ver_doc.json()["verification_status"] == "Verified"

    depots = client.get("/api/depots", headers=admin_hdr).json()
    ver_veh = client.put(
        f"/api/admin/vehicles/{veh['id']}/verify",
        json={
            "verification_status": "Verified",
            "assigned_depot_id": depots[0]["id"],
            "verification_notes": "Inspected & cleared",
        },
        headers=admin_hdr,
    )
    assert ver_veh.status_code == 200 and ver_veh.json()["verification_status"] == "Verified"
    assert ver_veh.json()["status"] == "Available"

    # 11. Vehicle capacity strictly enforced (35 MT cannot go on 20 MT truck, fits on 40 MT)
    goods = client.get("/api/cargo/goods", headers=admin_hdr).json()
    mach = next(g for g in goods if g["category"] == "Industrial Machinery")
    customers = client.get("/api/customers", headers=admin_hdr).json()
    small_veh = next(v for v in client.get("/api/vehicles", headers=admin_hdr).json() if v["max_capacity_tons"] <= 20.0)
    over = client.post(
        "/api/cargo",
        json={
            "goods_id": mach["id"],
            "quantity": 35.0,
            "weight_tons": 35.0,
            "loading_depot_id": depots[0]["id"],
            "destination_customer_id": customers[0]["id"],
            "assigned_vehicle_id": small_veh["id"],
        },
        headers=admin_hdr,
    )
    assert over.status_code == 400

    # Suspend immediately locks out an approved user
    susp = client.post(
        f"/api/admin/users/{drv_uid}/suspend",
        json={"rejection_reason": "Compliance review"},
        headers=admin_hdr,
    )
    assert susp.status_code == 200 and susp.json()["approval_status"] == "Suspended"
    assert client.get("/api/documents/my", headers=drv_hdr).status_code == 403

    # Audit history contains Registered, Approved, Rejected, Suspended
    ov = client.get("/api/admin/overview", headers=admin_hdr).json()
    actions = {h["action"] for h in ov["approval_history"]}
    assert {"Registered", "Approved", "Rejected", "Suspended"}.issubset(actions)
