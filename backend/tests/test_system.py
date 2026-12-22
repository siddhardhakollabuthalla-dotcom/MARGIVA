"""Automated tests for Optimization Engine, Business Rules & FastAPI REST APIs."""

from __future__ import annotations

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

# Use isolated temporary SQLite database for deterministic testing
TEST_DB = ROOT / "backend" / "test_fleetopt.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["GPS_SIMULATION_ENABLED"] = "false"
os.environ["ENABLE_OSRM"] = "false"
os.environ["SEED_ADMIN_EMAIL"] = "siddhardhakollabuthalla@gmail.com"
os.environ["SEED_ADMIN_PASSWORD"] = "TestAdminPass123!"

from app.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_database  # noqa: E402
from optimization.cargo_redistribution import plan_cargo_redistribution  # noqa: E402
from optimization.constraints import (  # noqa: E402
    check_vehicle_capacity,
    is_vehicle_compatible_with_goods,
)
from optimization.distance_matrix import DistanceMatrixService, astar_shortest_path, dijkstra_shortest_path  # noqa: E402
from optimization.emergency_recovery import identify_replacement_candidates  # noqa: E402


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


def _login(client: TestClient, email: str, password: str) -> dict:
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_shortest_path_algorithms_agree():
    graph = {
        0: [(1, 4.0), (2, 2.0)],
        1: [(0, 4.0), (3, 5.0)],
        2: [(0, 2.0), (1, 1.0), (3, 8.0)],
        3: [(1, 5.0), (2, 8.0)],
    }
    coords = {0: (16.5, 80.6), 1: (16.51, 80.62), 2: (16.505, 80.605), 3: (16.53, 80.65)}
    d_dij, p_dij = dijkstra_shortest_path(graph, 0, 3)
    d_ast, p_ast = astar_shortest_path(graph, coords, 0, 3)
    assert abs(d_dij - 8.0) < 1e-6
    assert abs(d_ast - 8.0) < 1e-6
    assert p_dij == [0, 2, 1, 3]
    assert p_ast == [0, 2, 1, 3]


def test_compatibility_and_capacity_constraints():
    assert is_vehicle_compatible_with_goods("Low-bed trailer", "Industrial Machinery") is True
    assert is_vehicle_compatible_with_goods("General freight truck", "Industrial Machinery") is False
    ok, rem = check_vehicle_capacity(30.0, 18.0, 10.0)
    assert ok is True and rem == 2.0
    ok2, _ = check_vehicle_capacity(30.0, 18.0, 15.0)
    assert ok2 is False


def test_candidate_ranking_prefers_sufficient_capacity_over_nearest():
    broken = {"id": 1, "registration_number": "AP39TA5699", "latitude": 16.46, "longitude": 80.58}
    cargo = [{"id": 10, "goods_name": "Cement", "goods_category": "Cement", "weight_tons": 20.0}]
    vehicles = [
        {"id": 1, "registration_number": "AP39TA5699", "vehicle_type": "High-bed trailer", "status": "Breakdown", "latitude": 16.46, "longitude": 80.58, "max_capacity_tons": 30, "current_cargo_tons": 20},
        {"id": 2, "registration_number": "AP39TP6580", "vehicle_type": "High-bed trailer", "status": "Available", "latitude": 16.48, "longitude": 80.58, "max_capacity_tons": 20, "current_cargo_tons": 10},  # ~3km, 10t free
        {"id": 3, "registration_number": "AP31AB1234", "vehicle_type": "High-bed trailer", "status": "Available", "latitude": 16.50, "longitude": 80.58, "max_capacity_tons": 35, "current_cargo_tons": 10},  # ~5km, 25t free
        {"id": 4, "registration_number": "AP07TX8820", "vehicle_type": "High-bed trailer", "status": "Under Maintenance", "latitude": 16.461, "longitude": 80.581, "max_capacity_tons": 40, "current_cargo_tons": 0},
    ]
    res = identify_replacement_candidates(broken, cargo, vehicles, DistanceMatrixService(enable_osrm=False))
    assert res["single_truck_feasible"] is True
    # Best candidate MUST be AP31AB1234 (sufficient capacity), NOT closer AP39TP6580
    assert res["candidates"][0]["registration_number"] == "AP31AB1234"
    # Maintenance vehicle MUST be excluded
    assert all(c["registration_number"] != "AP07TX8820" for c in res["candidates"])


def test_multi_truck_split_redistribution_conserves_cargo():
    broken = {"id": 1, "registration_number": "AP39TA5699"}
    cargo = [{"id": 1, "cargo_code": "C1", "goods_name": "Cement", "goods_category": "Cement", "weight_tons": 20.0, "destination_customer_id": 5}]
    candidates = [
        {"vehicle_id": 2, "registration_number": "TRK-A", "vehicle_type": "High-bed trailer", "distance_km": 4.0, "max_capacity_tons": 30.0, "current_cargo_tons": 18.0, "free_capacity_tons": 12.0, "can_take_full_load": False, "can_take_partial_load": True},
        {"vehicle_id": 3, "registration_number": "TRK-B", "vehicle_type": "High-bed trailer", "distance_km": 6.0, "max_capacity_tons": 25.0, "current_cargo_tons": 15.0, "free_capacity_tons": 10.0, "can_take_full_load": False, "can_take_partial_load": True},
    ]
    plan = plan_cargo_redistribution(broken, cargo, candidates)
    assert plan["status"] == "proposed"
    assert plan["conservation_check_passed"] is True
    assert abs(plan["total_allocated_tons"] - 20.0) < 1e-4
    by_reg = {t["to_registration"]: t["weight_tons"] for t in plan["proposed_transfers"]}
    assert by_reg["TRK-A"] == 12.0
    assert by_reg["TRK-B"] == 8.0


def test_full_api_and_emergency_recovery_flow(client: TestClient):
    # Health check
    h = client.get("/api/health")
    assert h.status_code == 200 and h.json()["status"] == "ok"

    # RBAC auth check
    admin_hdr = _login(client, "siddhardhakollabuthalla@gmail.com", "TestAdminPass123!")
    driver_hdr = _login(client, "driver@fleetopt.local", "driver123")
    assert client.get("/api/dashboard/summary").status_code == 401
    # Driver cannot delete depots or run optimization
    assert client.post("/api/optimization/run", json={}, headers=driver_hdr).status_code == 403
    # Driver cannot access the separate Admin Console
    assert client.get("/api/admin/overview", headers=driver_hdr).status_code == 403

    # Admin Console: edit driver & depot emails, grant/revoke permissions & account access
    ov = client.get("/api/admin/overview", headers=admin_hdr)
    assert ov.status_code == 200, ov.text
    ov_data = ov.json()
    drv_row = ov_data["drivers"][0]
    dep_row = ov_data["depots"][0]

    # Change driver email & revoke share_gps permission
    upd_drv = client.put(
        f"/api/admin/drivers/{drv_row['driver_id']}/account",
        json={"email": "ravi.updated@margvia.local", "permissions": {"share_gps": False}},
        headers=admin_hdr,
    )
    assert upd_drv.status_code == 200, upd_drv.text
    assert upd_drv.json()["email"] == "ravi.updated@margvia.local"
    assert upd_drv.json()["permissions"]["share_gps"] is False

    # Create/change depot login email & grant/revoke permission
    upd_dep = client.put(
        f"/api/admin/depots/{dep_row['depot_id']}/account",
        json={"email": "vja.ops@margvia.local", "permissions": {"manage_inventory": True, "approve_transfers": False}},
        headers=admin_hdr,
    )
    assert upd_dep.status_code == 200, upd_dep.text
    assert upd_dep.json()["email"] == "vja.ops@margvia.local"
    assert upd_dep.json()["permissions"]["approve_transfers"] is False

    # Revoke driver access -> active token rejected immediately; restore -> works again
    drv_uid = upd_drv.json()["user_id"]
    assert client.post(f"/api/admin/users/{drv_uid}/revoke", headers=admin_hdr).status_code == 200
    assert client.get("/api/deliveries", headers=driver_hdr).status_code == 401
    assert client.post(f"/api/admin/users/{drv_uid}/grant", headers=admin_hdr).status_code == 200
    assert client.get("/api/deliveries", headers=driver_hdr).status_code == 200

    # Real seeded dashboard stats
    dash = client.get("/api/dashboard/summary", headers=admin_hdr).json()
    assert dash["kpis"]["total_depots"] == 3
    assert dash["kpis"]["total_trucks"] == 10
    assert dash["kpis"]["total_customers"] == 20
    assert dash["kpis"]["completed_deliveries"] == 3

    # Verify AP39TA5699 exact seeded cargo (10t steel + 5t cement + 3t machinery = 18t / 30t max)
    vehicles = client.get("/api/vehicles", headers=admin_hdr).json()
    flagship = next(v for v in vehicles if v["registration_number"] == "AP39TA5699")
    assert flagship["current_cargo_tons"] == 18.0
    assert flagship["remaining_capacity_tons"] == 12.0

    # Capacity violation prevention when loading excess cargo
    goods = client.get("/api/cargo/goods", headers=admin_hdr).json()
    cement = next(g for g in goods if g["category"] == "Cement")
    depots = client.get("/api/depots", headers=admin_hdr).json()
    customers = client.get("/api/customers", headers=admin_hdr).json()
    over = client.post(
        "/api/cargo",
        json={
            "goods_id": cement["id"],
            "quantity": 25.0,
            "weight_tons": 25.0,
            "loading_depot_id": depots[0]["id"],
            "destination_customer_id": customers[0]["id"],
            "assigned_vehicle_id": flagship["id"],
        },
        headers=admin_hdr,
    )
    assert over.status_code == 400 and "Capacity exceeded" in over.json()["detail"]

    # Run Emergency Recovery E2E FIRST on clean seeded corridor:
    # AP39TA5699 (18t/30t) breaks down; AP31AB1234 (10t/35t = 25t free) is best single replacement!
    bd_resp = client.post(
        "/api/emergency/breakdown",
        json={"vehicle_id": flagship["id"], "reason": "Turbocharger failure", "reported_by_source": "simulation"},
        headers=admin_hdr,
    )
    assert bd_resp.status_code == 200, bd_resp.text
    bd = bd_resp.json()
    assert bd["undelivered_weight_tons"] == 18.0
    assert len(bd["remaining_cargo"]) == 3

    # Verify cargo was NOT auto-transferred before manager confirmation!
    v_after_bd = client.get(f"/api/vehicles/{flagship['id']}", headers=admin_hdr).json()
    assert v_after_bd["status"] == "Breakdown"
    assert v_after_bd["current_cargo_tons"] == 18.0

    # Identify replacement candidates -> AP31AB1234 has 25t free & compatible with all 3 goods
    cands = client.get(f"/api/emergency/candidates/{flagship['id']}", headers=admin_hdr).json()
    assert cands["single_truck_feasible"] is True
    assert cands["candidates"][0]["registration_number"] == "AP31AB1234"

    # Generate proposed redistribution
    plan_resp = client.post("/api/emergency/redistribute", json={"breakdown_id": bd["id"]}, headers=admin_hdr)
    assert plan_resp.status_code == 200, plan_resp.text
    plan = plan_resp.json()
    assert plan["conservation_check_passed"] is True
    assert abs(plan["total_allocated_tons"] - 18.0) < 0.01

    # Confirm transfer (manager/admin approval)
    allocs = [
        {"cargo_id": t["cargo_id"], "to_vehicle_id": t["to_vehicle_id"], "weight_tons": t["weight_tons"]}
        for t in plan["proposed_transfers"]
    ]
    conf = client.post(
        "/api/emergency/confirm-transfer",
        json={"breakdown_id": bd["id"], "transfers": allocs, "notes": "Approved via test"},
        headers=admin_hdr,
    )
    assert conf.status_code == 200, conf.text
    assert conf.json()["broken_vehicle_remaining_tons"] == 0.0

    # Dynamically re-optimize updated routes
    reopt = client.post(
        "/api/emergency/reoptimize",
        json={"breakdown_id": bd["id"], "return_to_depot": True},
        headers=admin_hdr,
    )
    assert reopt.status_code == 200, reopt.text
    assert len(reopt.json()["routes"]) >= 1

    # Verify completed deliveries were untouched (still 3 Delivered)
    dash2 = client.get("/api/dashboard/summary", headers=admin_hdr).json()
    assert dash2["kpis"]["completed_deliveries"] == 3

    # Verify analytics & CSV export
    analytics = client.get("/api/analytics", headers=admin_hdr)
    assert analytics.status_code == 200
    assert analytics.json()["emergency"]["successful_cargo_transfers"] >= 3
    csv_resp = client.get("/api/analytics/export/csv", headers=admin_hdr)
    assert csv_resp.status_code == 200 and "Fleet Analytics" in csv_resp.text

    # Verify self-registration enforces approval workflow:
    # 1) Attempting 'Administrator' is downgraded safely to Customer (no privilege escalation)
    reg_adm = client.post(
        "/api/auth/register",
        json={
            "email": "attacker@fleetopt.local",
            "full_name": "Try Admin",
            "password": "password123",
            "role": "Administrator",
        },
    )
    assert reg_adm.status_code == 201, reg_adm.text
    assert reg_adm.json()["status"] == "approved"
    assert reg_adm.json()["user"]["role"] == "Customer"
    cust_hdr = {"Authorization": f"Bearer {reg_adm.json()['access_token']}"}
    # Customer cannot access internal fleet, analytics, drivers, depots, vehicles, or admin endpoints
    assert client.get("/api/dashboard/summary", headers=cust_hdr).status_code == 403
    assert client.get("/api/admin/overview", headers=cust_hdr).status_code == 403
    assert client.get("/api/analytics", headers=cust_hdr).status_code == 403
    assert client.get("/api/drivers", headers=cust_hdr).status_code == 403
    assert client.get("/api/vehicles", headers=cust_hdr).status_code == 403
    assert client.get("/api/depots", headers=cust_hdr).status_code == 403
    # Customer CAN place an order for their own profile
    cust_ord = client.post(
        "/api/customers/orders",
        json={"customer_id": 99999, "goods_id": cement["id"], "requested_qty_tons": 3.0, "priority": "Medium"},
        headers=cust_hdr,
    )
    assert cust_ord.status_code == 201, cust_ord.text
    assert cust_ord.json()["customer_id"] == reg_adm.json()["user"]["customer_id"]

    # 2) Selecting Driver requires Admin approval (no token returned, login blocked until approved)
    reg_drv = client.post(
        "/api/auth/register",
        json={
            "email": "newdriver@fleetopt.local",
            "full_name": "New Driver",
            "password": "password123",
            "role": "Driver",
        },
    )
    assert reg_drv.status_code == 201, reg_drv.text
    assert reg_drv.json()["status"] == "pending_approval"
    assert reg_drv.json()["access_token"] is None
    assert client.post("/api/auth/login", json={"email": "newdriver@fleetopt.local", "password": "password123"}).status_code == 403
    pending_id = reg_drv.json()["user"]["id"]
    ov_pend = client.get("/api/admin/overview", headers=admin_hdr).json()
    assert any(r["id"] == pending_id for r in ov_pend["pending_requests"])
    # Admin approves -> Driver can now sign in!
    appr = client.post(f"/api/admin/requests/{pending_id}/approve", json={"role": "Driver"}, headers=admin_hdr)
    assert appr.status_code == 200 and appr.json()["role"] == "Driver"
    assert client.post("/api/auth/login", json={"email": "newdriver@fleetopt.local", "password": "password123"}).status_code == 200

    # 3) Selecting Depot Manager requires Admin approval; rejecting keeps access blocked
    reg_dep = client.post(
        "/api/auth/register",
        json={
            "email": "depot.applicant@fleetopt.local",
            "full_name": "Depot Applicant",
            "password": "password123",
            "role": "Depot Manager",
            "requested_depot_id": depots[0]["id"],
        },
    )
    assert reg_dep.status_code == 201 and reg_dep.json()["status"] == "pending_approval"
    dep_uid = reg_dep.json()["user"]["id"]
    assert client.post(f"/api/admin/requests/{dep_uid}/reject", json={"notes": "Unverified"}, headers=admin_hdr).status_code == 200
    assert client.post("/api/auth/login", json={"email": "depot.applicant@fleetopt.local", "password": "password123"}).status_code == 403

    cfg = client.get("/api/auth/config")
    assert cfg.status_code == 200
    assert any(r["value"] == "Customer" and not r["requires_approval"] for r in cfg.json()["signup_roles"])
    assert any(r["value"] == "Depot Manager" and r["requires_approval"] for r in cfg.json()["signup_roles"])

    # Test MD-CVRP Optimization on the explicitly seeded test dataset
    opt = client.post(
        "/api/optimization/run",
        json={"objective": "min_distance", "return_to_depot": True, "apply_routes": True},
        headers=admin_hdr,
    )
    assert opt.status_code == 200, opt.text
    opt_data = opt.json()
    assert opt_data["vehicles_used"] >= 1
    assert opt_data["total_distance_km"] > 0

    # Confirm NO truck exceeded max capacity after optimization!
    all_v = client.get("/api/vehicles", headers=admin_hdr).json()
    for v in all_v:
        assert v["current_cargo_tons"] <= v["max_capacity_tons"] + 1e-4

    # Reset simulation removes all non-admin/default data (keeps roles & Admin only)
    reset = client.post("/api/simulation/reset", headers=admin_hdr)
    assert reset.status_code == 200 and reset.json()["reset"] is True
    assert reset.json()["status"] == "clean_no_defaults"
    clean_dash = client.get("/api/dashboard/summary", headers=admin_hdr).json()
    assert clean_dash["kpis"]["total_depots"] == 0
    assert clean_dash["kpis"]["total_trucks"] == 0
    assert clean_dash["kpis"]["total_customers"] == 0

    # Admin can change their own password anytime (even without current password)
    chg = client.post(
        "/api/auth/change-password",
        json={"new_password": "NewAdminPassword99!"},
        headers=admin_hdr,
    )
    assert chg.status_code == 200, chg.text
    assert client.post(
        "/api/auth/login",
        json={"email": "siddhardhakollabuthalla@gmail.com", "password": "TestAdminPass123!"},
    ).status_code == 401
    new_login = client.post(
        "/api/auth/login",
        json={"email": "siddhardhakollabuthalla@gmail.com", "password": "NewAdminPassword99!"},
    )
    assert new_login.status_code == 200 and new_login.json()["user"]["role"] == "Administrator"
