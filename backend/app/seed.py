"""Database seeding & reset module with realistic demo data."""

from __future__ import annotations

import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy.orm import Session

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = Path(__file__).resolve().parents[2]
for _p in (str(BACKEND_DIR), str(ROOT_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from optimization.constraints import DEFAULT_CARGO_COMPATIBILITY  # noqa: E402

from .auth import hash_password
from .models import (
    Breakdown,
    Cargo,
    CargoTransfer,
    Customer,
    Delivery,
    DeliveryHistory,
    Depot,
    Driver,
    Goods,
    Inventory,
    Notification,
    OptimizationRun,
    Order,
    Role,
    Route,
    RouteStop,
    User,
    Vehicle,
    VehicleAssignment,
    VehicleLocation,
)


def ensure_roles_and_admin(db: Session) -> dict:
    """Ensure the 5 system roles exist and bootstrap an Administrator only when env vars are provided."""
    roles_map = {}
    for rname, rdesc in [
        ("Administrator", "Full platform control over depots, fleet, optimization, and recovery"),
        ("Logistics Manager", "Daily fleet operations, route optimization, and breakdown recovery"),
        ("Depot Manager", "Manages assigned distribution depot inventory, vehicles, and dispatches"),
        ("Driver", "Mobile portal for assigned route, delivery updates, and breakdown reporting"),
        ("Customer", "Standard user/customer portal to place orders and track own deliveries"),
    ]:
        role = db.query(Role).filter(Role.name == rname).first()
        if not role:
            role = Role(name=rname, description=rdesc)
            db.add(role)
            db.flush()
        roles_map[rname] = role

    admin_email = os.getenv("SEED_ADMIN_EMAIL", "").strip().lower()
    admin_password = os.getenv("SEED_ADMIN_PASSWORD", "")
    if admin_email and admin_password:
        existing_admin = db.query(User).filter(User.email == admin_email).first()
        if not existing_admin:
            db.add(
                User(
                    email=admin_email,
                    full_name=os.getenv("SEED_ADMIN_NAME", "Administrator"),
                    password_hash=hash_password(admin_password),
                    role_id=roles_map["Administrator"].id,
                    is_active=True,
                    approval_status="Approved",
                )
            )
    db.commit()
    return roles_map


def clear_non_admin_data(db: Session) -> None:
    """Delete all operational/demo rows and non-Administrator users, keeping roles & admins intact."""
    for model in (
        DeliveryHistory,
        Notification,
        VehicleAssignment,
        CargoTransfer,
        Breakdown,
        VehicleLocation,
        Delivery,
        Cargo,
        RouteStop,
        Route,
        OptimizationRun,
        Order,
        Inventory,
        Vehicle,
        Driver,
        Customer,
        Goods,
        Depot,
    ):
        db.query(model).delete()
    admin_role = db.query(Role).filter(Role.name == "Administrator").first()
    if admin_role:
        db.query(User).filter(User.role_id != admin_role.id).delete()
    db.commit()


def seed_database(db: Session, force_reset: bool = False, include_demo: bool = False) -> dict:
    """Bootstrap roles & optional admin account. Demo fixtures are ONLY loaded when include_demo=True."""
    if force_reset:
        clear_non_admin_data(db)

    roles_map = ensure_roles_and_admin(db)
    if not include_demo:
        return {"status": "clean_no_defaults"}

    if not force_reset and db.query(Depot).count() > 0:
        return {"status": "already_seeded"}

    def get_or_create_user(email: str, name: str, pwd: str, role_name: str, phone: str) -> User:
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(
                email=email,
                full_name=name,
                password_hash=hash_password(pwd),
                role_id=roles_map[role_name].id,
                phone=phone,
            )
            db.add(u)
            db.flush()
        return u

    admin_email = os.getenv("SEED_ADMIN_EMAIL", "admin@test.local").strip().lower()
    admin_password = os.getenv("SEED_ADMIN_PASSWORD", "")
    if admin_password:
        get_or_create_user(admin_email, "Test Administrator", admin_password, "Administrator", "+91-98480-10001")
    get_or_create_user("manager@fleetopt.local", "Priya Nair", "manager123", "Logistics Manager", "+91-98480-10002")
    driver_user = get_or_create_user("driver@fleetopt.local", "Ravi Kumar", "driver123", "Driver", "+91-98480-20001")

    # 2. 3 Distribution Depots (Vijayawada - Guntur - Eluru Logistics Corridor)
    depots = [
        Depot(
            code="DEP-VJA",
            name="Vijayawada Central Hub",
            address="Autonagar Industrial Estate, Vijayawada, AP 520007",
            latitude=16.5062,
            longitude=80.6480,
            loading_capacity_tons=420.0,
            operating_status="Active",
            contact_phone="+91-866-2541001",
            contact_email="vja.depot@margvia.local",
        ),
        Depot(
            code="DEP-GNT",
            name="Guntur Logistics Park",
            address="NH-16 Freight Corridor, Guntur, AP 522001",
            latitude=16.3067,
            longitude=80.4365,
            loading_capacity_tons=320.0,
            operating_status="Active",
            contact_phone="+91-863-2234002",
            contact_email="gnt.depot@margvia.local",
        ),
        Depot(
            code="DEP-ELR",
            name="Eluru Industrial Depot",
            address="Vatluru Highway Yard, Eluru, AP 534007",
            latitude=16.7107,
            longitude=81.0952,
            loading_capacity_tons=280.0,
            operating_status="Active",
            contact_phone="+91-8812-245003",
            contact_email="elr.depot@margvia.local",
        ),
    ]
    db.add_all(depots)
    db.flush()
    vja, gnt, elr = depots

    # 3. 5 Drivers
    drivers = [
        Driver(code="DRV-001", user_id=driver_user.id, full_name="Ravi Kumar", phone="+91-98480-20001", license_number="AP39-DL-2019-1101", experience_years=9, status="On Duty"),
        Driver(code="DRV-002", full_name="Suresh Babu", phone="+91-98480-20002", license_number="AP39-DL-2020-2204", experience_years=7, status="On Duty"),
        Driver(code="DRV-003", full_name="Venkatesh Rao", phone="+91-98480-20003", license_number="AP31-DL-2018-3309", experience_years=11, status="Available"),
        Driver(code="DRV-004", full_name="Mahesh Yadav", phone="+91-98480-20004", license_number="AP39-DL-2021-4412", experience_years=5, status="On Duty"),
        Driver(code="DRV-005", full_name="Kiran Teja", phone="+91-98480-20005", license_number="AP16-DL-2022-5518", experience_years=4, status="Available"),
    ]
    db.add_all(drivers)
    db.flush()

    # 4. 10 Trucks (including AP39TA5699, AP39TP6580, AP31AB1234, AP39TC4567 from scenario!)
    today = date.today()
    vehicles = [
        Vehicle(
            code="VEH-001", registration_number="AP39TA5699", vehicle_type="High-bed trailer",
            max_capacity_tons=30.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=3.6,
            assigned_driver_id=drivers[0].id, assigned_depot_id=vja.id,
            latitude=16.4620, longitude=80.5880, speed_kmh=46.0,
            current_destination="Amaravati Infra Buildtech", status="In Transit",
            last_maintenance_date=today - timedelta(days=25), next_maintenance_date=today + timedelta(days=65),
        ),
        Vehicle(
            code="VEH-002", registration_number="AP39TP6580", vehicle_type="Flatbed truck",
            max_capacity_tons=22.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=4.2,
            assigned_driver_id=drivers[1].id, assigned_depot_id=vja.id,
            latitude=16.4450, longitude=80.5660, speed_kmh=0.0,  # ~3 km from AP39TA5699, 10t free!
            status="Available",
            last_maintenance_date=today - timedelta(days=18), next_maintenance_date=today + timedelta(days=72),
        ),
        Vehicle(
            code="VEH-003", registration_number="AP31AB1234", vehicle_type="Low-bed trailer",
            max_capacity_tons=35.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=3.4,
            assigned_driver_id=drivers[2].id, assigned_depot_id=vja.id,
            latitude=16.4890, longitude=80.6210, speed_kmh=0.0,  # ~5 km from AP39TA5699, 25t+ free!
            status="Available",
            last_maintenance_date=today - timedelta(days=10), next_maintenance_date=today + timedelta(days=80),
        ),
        Vehicle(
            code="VEH-004", registration_number="AP39TC4567", vehicle_type="High-bed trailer",
            max_capacity_tons=25.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=3.8,
            assigned_driver_id=drivers[3].id, assigned_depot_id=gnt.id,
            latitude=16.4050, longitude=80.5250, speed_kmh=0.0,  # ~9 km away, 20t free!
            status="Idle",
            last_maintenance_date=today - timedelta(days=30), next_maintenance_date=today + timedelta(days=60),
        ),
        Vehicle(
            code="VEH-005", registration_number="AP16TH7890", vehicle_type="Container truck",
            max_capacity_tons=28.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=4.0,
            assigned_driver_id=drivers[4].id, assigned_depot_id=vja.id,
            latitude=16.5350, longitude=80.7200, speed_kmh=42.0,
            current_destination="Gannavaram Aero Logistics", status="In Transit",
            last_maintenance_date=today - timedelta(days=12), next_maintenance_date=today + timedelta(days=78),
        ),
        Vehicle(
            code="VEH-006", registration_number="AP07TR3421", vehicle_type="General freight truck",
            max_capacity_tons=18.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=5.1,
            assigned_driver_id=None, assigned_depot_id=gnt.id,
            latitude=16.3067, longitude=80.4365, speed_kmh=0.0,
            status="Available",
            last_maintenance_date=today - timedelta(days=20), next_maintenance_date=today + timedelta(days=70),
        ),
        Vehicle(
            code="VEH-007", registration_number="AP37TD9012", vehicle_type="Flatbed truck",
            max_capacity_tons=24.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=4.3,
            assigned_driver_id=None, assigned_depot_id=elr.id,
            latitude=16.6520, longitude=80.9810, speed_kmh=48.0,
            current_destination="Hanuman Junction Steel Mart", status="In Transit",
            last_maintenance_date=today - timedelta(days=15), next_maintenance_date=today + timedelta(days=75),
        ),
        Vehicle(
            code="VEH-008", registration_number="AP39TE5544", vehicle_type="Container truck",
            max_capacity_tons=26.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=4.1,
            assigned_driver_id=None, assigned_depot_id=elr.id,
            latitude=16.7107, longitude=81.0952, speed_kmh=0.0,
            status="Available",
            last_maintenance_date=today - timedelta(days=9), next_maintenance_date=today + timedelta(days=81),
        ),
        Vehicle(
            code="VEH-009", registration_number="AP07TX8820", vehicle_type="Low-bed trailer",
            max_capacity_tons=32.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=3.5,
            assigned_driver_id=None, assigned_depot_id=gnt.id,
            latitude=16.2980, longitude=80.4520, speed_kmh=0.0,
            status="Under Maintenance",
            last_maintenance_date=today - timedelta(days=2), next_maintenance_date=today + timedelta(days=5),
            maintenance_notes="Hydraulic suspension cylinder replacement in progress",
        ),
        Vehicle(
            code="VEH-010", registration_number="AP16TJ6100", vehicle_type="General freight truck",
            max_capacity_tons=20.0, current_cargo_tons=0.0, fuel_efficiency_km_per_l=4.9,
            assigned_driver_id=None, assigned_depot_id=elr.id,
            latitude=16.6950, longitude=81.0600, speed_kmh=0.0,
            status="Available",
            last_maintenance_date=today - timedelta(days=21), next_maintenance_date=today + timedelta(days=69),
        ),
    ]
    db.add_all(vehicles)
    for _v in vehicles:
        _v.verification_status = "Verified"
    db.flush()

    # 5. Goods Catalog (6 categories with strict vehicle-cargo compatibility)
    goods_list = [
        Goods(code="GDS-STL", name="TMT Steel Rods", category="Steel Rods", unit="tons", unit_weight_tons=1.0, unit_volume_m3=0.18, compatible_vehicle_types=DEFAULT_CARGO_COMPATIBILITY["Steel Rods"], description="Structural Fe-550D steel reinforcement bundles"),
        Goods(code="GDS-CEM", name="OPC 53 Grade Cement", category="Cement", unit="tons", unit_weight_tons=1.0, unit_volume_m3=0.72, compatible_vehicle_types=DEFAULT_CARGO_COMPATIBILITY["Cement"], description="Palletized 50kg industrial cement bags"),
        Goods(code="GDS-MCH", name="Industrial Machinery", category="Industrial Machinery", unit="tons", unit_weight_tons=1.0, unit_volume_m3=1.8, requires_special_handling=True, compatible_vehicle_types=DEFAULT_CARGO_COMPATIBILITY["Industrial Machinery"], description="Heavy CNC & plant assembly equipment"),
        Goods(code="GDS-CON", name="Precast Construction Materials", category="Construction Materials", unit="tons", unit_weight_tons=1.0, unit_volume_m3=0.95, compatible_vehicle_types=DEFAULT_CARGO_COMPATIBILITY["Construction Materials"], description="Precast slabs, beams & drainage blocks"),
        Goods(code="GDS-CNT", name="ISO Shipping Containers", category="Containers", unit="tons", unit_weight_tons=1.0, unit_volume_m3=2.6, compatible_vehicle_types=DEFAULT_CARGO_COMPATIBILITY["Containers"], description="20ft sealed freight containers"),
        Goods(code="GDS-GEN", name="General Commercial Freight", category="General Freight", unit="tons", unit_weight_tons=1.0, unit_volume_m3=1.4, compatible_vehicle_types=DEFAULT_CARGO_COMPATIBILITY["General Freight"], description="Mixed palletized FMCG & hardware cargo"),
    ]
    db.add_all(goods_list)
    db.flush()
    g_stl, g_cem, g_mch, g_con, g_cnt, g_gen = goods_list

    # 6. Depot Inventory
    for dep, mult in [(vja, 1.3), (gnt, 1.0), (elr, 0.9)]:
        for g, base in [(g_stl, 120), (g_cem, 150), (g_mch, 45), (g_con, 110), (g_cnt, 90), (g_gen, 140)]:
            db.add(Inventory(depot_id=dep.id, goods_id=g.id, quantity_tons=round(base * mult, 1), reserved_tons=0.0))

    # 7. 20 Realistic Customer Locations across Vijayawada–Guntur–Eluru corridor
    customer_specs = [
        ("CUS-001", "Ramesh Naidu", "Amaravati Infra Buildtech", "Mangalagiri Road, Amaravati", 16.4405, 80.5562, "Critical"),
        ("CUS-002", "Lakshmi Devi", "Krishna Steel Works", "Ibrahimpatnam, Vijayawada", 16.5835, 80.5258, "High"),
        ("CUS-003", "Prakash Rao", "Mangalagiri Cement Co.", "NH-16 Bypass, Mangalagiri", 16.4307, 80.5681, "High"),
        ("CUS-004", "Srinivasulu", "Gannavaram Aero Logistics", "Airport Cargo Zone, Gannavaram", 16.5406, 80.8035, "Critical"),
        ("CUS-005", "Anitha Reddy", "Tenali Agri Packaging", "Station Road, Tenali", 16.2428, 80.6400, "Medium"),
        ("CUS-006", "Mohan Krishna", "Guntur Spinning Mills", "Nallapadu, Guntur", 16.2921, 80.3822, "High"),
        ("CUS-007", "Suresh Varma", "Kankipadu Metro Project", "Bandar Road, Kankipadu", 16.4325, 80.7850, "Medium"),
        ("CUS-008", "Harish Babu", "Gudivada Freight Hub", "Eluru Road, Gudivada", 16.4355, 80.9927, "Medium"),
        ("CUS-009", "Kavitha Rao", "Hanuman Junction Steel Mart", "NH-16, Hanuman Junction", 16.6327, 80.9647, "High"),
        ("CUS-010", "Nageswara Rao", "Eluru Paper & Pack", "Industrial Estate, Eluru", 16.7180, 81.1180, "Medium"),
        ("CUS-011", "Vijay Bhaskar", "Chilakaluripet Highways", "Bypass Rd, Chilakaluripet", 16.0892, 80.1672, "Low"),
        ("CUS-012", "Padma Latha", "Nuzvid Cold Storage", "Agiripalli Rd, Nuzvid", 16.7880, 80.8465, "Medium"),
        ("CUS-013", "Santosh Kumar", "Mylavaram Quarry Supply", "Main Highway, Mylavaram", 16.7623, 80.6426, "Low"),
        ("CUS-014", "Deepak Sharma", "Poranki Precast Yard", "Poranki, Vijayawada", 16.4792, 80.7082, "High"),
        ("CUS-015", "Subba Rao", "Tadepalli Riverfront Builders", "Canal Rd, Tadepalli", 16.4667, 80.6061, "High"),
        ("CUS-016", "Bhavani Prasad", "Ponnur Constructions", "Guntur Rd, Ponnur", 16.0717, 80.5515, "Low"),
        ("CUS-017", "Govindaraj", "Bhimadole Logistics Yard", "NH-16 East, Bhimadole", 16.8130, 81.2650, "Medium"),
        ("CUS-018", "Swathi Menon", "Jaggayyapeta Cement Terminal", "Industrial Zone, Jaggayyapeta", 16.8920, 80.0970, "Low"),
        ("CUS-019", "Kalyan Chakravarthy", "Kondapalli Thermal Maint.", "IDA Kondapalli", 16.6177, 80.5315, "Critical"),
        ("CUS-020", "Venu Gopal", "Penamaluru Hardware Mart", "Penamaluru, Vijayawada", 16.4718, 80.7155, "Medium"),
    ]
    customers = []
    for code, name, biz, addr, lat, lon, prio in customer_specs:
        c = Customer(
            code=code, name=name, business_name=biz,
            contact_phone=f"+91-98481-{1000 + len(customers):04d}",
            contact_email=f"ops@{code.lower()}.example.in",
            address=addr, latitude=lat, longitude=lon, priority=prio, status="Active",
        )
        db.add(c)
        customers.append(c)
    db.flush()

    # 8. Active Cargo & Deliveries matching prompt example!
    # Truck AP39TA5699 carries: Steel rods 10t, Cement 5t, Machinery 3t = 18t / 30t max (12t free)
    # Truck AP39TP6580 carries: Steel rods 12t / 22t max (10t free)
    # Truck AP31AB1234 carries: Industrial Machinery 10t / 35t max (25t free!)
    # Truck AP39TC4567 carries: Cement 5t / 25t max (20t free)
    now = datetime.now(timezone.utc)

    def create_loaded_item(veh: Vehicle, dep: Depot, cust: Customer, goods: Goods, weight: float, status: str):
        order = Order(
            order_code=f"ORD-{veh.code[-3:]}-{cust.code[-3:]}-{goods.code[-3:]}",
            customer_id=cust.id,
            goods_id=goods.id,
            requested_qty_tons=weight,
            priority=cust.priority,
            assigned_depot_id=dep.id,
            status="Delivered" if status == "Delivered" else "In Transit",
        )
        db.add(order)
        db.flush()
        cargo = Cargo(
            cargo_code=f"CRG-{veh.code[-3:]}-{cust.code[-3:]}-{goods.code[-3:]}",
            goods_id=goods.id,
            goods_name=goods.name,
            goods_category=goods.category,
            quantity=weight,
            weight_tons=weight,
            volume_m3=round(goods.unit_volume_m3 * weight, 2),
            loading_depot_id=dep.id,
            destination_customer_id=cust.id,
            assigned_vehicle_id=veh.id,
            order_id=order.id,
            delivery_status=status,
        )
        db.add(cargo)
        db.flush()
        delivery = Delivery(
            delivery_code=f"DEL-{veh.code[-3:]}-{cust.code[-3:]}-{goods.code[-3:]}",
            order_id=order.id,
            cargo_id=cargo.id,
            customer_id=cust.id,
            depot_id=dep.id,
            vehicle_id=veh.id,
            status=status,
            quantity_tons=weight,
            delivered_tons=weight if status == "Delivered" else 0.0,
            planned_delivery_time=now + timedelta(hours=2),
            actual_delivery_time=now - timedelta(hours=1) if status == "Delivered" else None,
            customer_confirmed=(status == "Delivered"),
        )
        db.add(delivery)
        db.flush()
        db.add(DeliveryHistory(delivery_id=delivery.id, previous_status="Pending", new_status=status, vehicle_id=veh.id, notes="Initial seeded assignment"))
        return cargo, delivery

    # AP39TA5699 (flagship demo truck: 18t / 30t max)
    v1 = vehicles[0]
    create_loaded_item(v1, vja, customers[0], g_stl, 10.0, "In Transit")
    create_loaded_item(v1, vja, customers[2], g_cem, 5.0, "In Transit")
    create_loaded_item(v1, vja, customers[14], g_mch, 3.0, "In Transit")
    v1.current_cargo_tons = 18.0

    # AP39TP6580 (nearby 3km, 10t free -> cannot hold all 18t of AP39TA5699!)
    v2 = vehicles[1]
    create_loaded_item(v2, vja, customers[1], g_stl, 12.0, "Assigned")
    v2.current_cargo_tons = 12.0

    # AP31AB1234 (nearby 5km, 25t free -> BEST single replacement for AP39TA5699!)
    v3 = vehicles[2]
    create_loaded_item(v3, vja, customers[18], g_mch, 10.0, "Assigned")
    v3.current_cargo_tons = 10.0

    # AP39TC4567 (nearby 9km, 20t free -> great secondary replacement!)
    v4 = vehicles[3]
    create_loaded_item(v4, gnt, customers[5], g_cem, 5.0, "Assigned")
    v4.current_cargo_tons = 5.0

    # AP16TH7890 (active container truck)
    v5 = vehicles[4]
    create_loaded_item(v5, vja, customers[3], g_cnt, 11.0, "In Transit")
    create_loaded_item(v5, vja, customers[13], g_gen, 6.0, "In Transit")
    v5.current_cargo_tons = 17.0

    # AP37TD9012 (active Eluru flatbed)
    v7 = vehicles[6]
    create_loaded_item(v7, elr, customers[8], g_stl, 8.0, "In Transit")
    create_loaded_item(v7, elr, customers[9], g_con, 6.0, "In Transit")
    v7.current_cargo_tons = 14.0

    # Historical completed deliveries for real dashboard metrics
    create_loaded_item(vehicles[5], gnt, customers[4], g_gen, 7.0, "Delivered")
    create_loaded_item(vehicles[7], elr, customers[16], g_cnt, 9.0, "Delivered")
    create_loaded_item(vehicles[9], elr, customers[11], g_gen, 6.5, "Delivered")

    # 9. Pending unoptimized customer orders (ready for "Run MD-CVRP Optimization")
    pending_order_specs = [
        (customers[6], g_con, 6.0, "Medium"),
        (customers[7], g_cem, 8.0, "High"),
        (customers[10], g_gen, 5.0, "Low"),
        (customers[12], g_stl, 7.0, "Medium"),
        (customers[15], g_cem, 4.5, "Low"),
        (customers[17], g_con, 6.5, "Medium"),
        (customers[19], g_gen, 4.0, "Medium"),
        (customers[1], g_stl, 5.0, "High"),
    ]
    for idx, (cust, goods, qty, prio) in enumerate(pending_order_specs, start=1):
        db.add(Order(
            order_code=f"ORD-PND-{idx:03d}",
            customer_id=cust.id,
            goods_id=goods.id,
            requested_qty_tons=qty,
            priority=prio,
            status="Pending",
            notes="Queued for multi-depot route optimization",
        ))

    # 10. No default routes pre-seeded on the map — routes are created only when
    #     running Route Optimization (MD-CVRP) or Emergency Re-Optimization.
    for v in vehicles:
        db.add(VehicleLocation(vehicle_id=v.id, latitude=v.latitude, longitude=v.longitude, speed_kmh=v.speed_kmh, source="simulated"))

    db.add(Notification(
        target_role="All",
        notif_type="info",
        title="MARGVIA Corridor Simulation Active",
        message="3 depots, 10 trucks, and 20 customers loaded with no default routes. Run Route Optimization to generate routes on the map, or click 'Simulate Truck Breakdown'.",
    ))
    db.commit()
    return {"status": "seeded", "depots": len(depots), "vehicles": len(vehicles), "drivers": len(drivers), "customers": len(customers)}
