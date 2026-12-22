"""All 20 normalized SQLAlchemy ORM models matching database/postgis_schema.sql."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# 1. roles
class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(50), unique=True, nullable=False)
    description = Column(Text)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# 2. users
class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    full_name = Column(String(150), nullable=False)
    password_hash = Column(String(255), nullable=False)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False)
    phone = Column(String(40))
    is_active = Column(Boolean, default=True, nullable=False)
    approval_status = Column(String(20), default="Approved", nullable=False)
    requested_role = Column(String(50), nullable=True)
    requested_depot_id = Column(Integer, ForeignKey("depots.id", ondelete="SET NULL"), nullable=True)
    rejection_reason = Column(Text, nullable=True)
    approved_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True)
    permissions = Column(JSON, default=dict, nullable=False)
    managed_depot_id = Column(Integer, ForeignKey("depots.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    role = relationship("Role")
    driver_profile = relationship("Driver", back_populates="user", uselist=False)
    managed_depot = relationship("Depot", foreign_keys=[managed_depot_id])
    requested_depot = relationship("Depot", foreign_keys=[requested_depot_id])
    customer_profile = relationship("Customer", foreign_keys=[customer_id])


# 3. depots
class Depot(Base):
    __tablename__ = "depots"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(30), unique=True, nullable=False)
    name = Column(String(150), nullable=False)
    depot_type = Column(String(60), default="Main Distribution Depot", nullable=False)
    description = Column(Text, nullable=True)
    year_established = Column(Integer, nullable=True)
    address = Column(Text, nullable=False)
    city = Column(String(80), nullable=True)
    district = Column(String(80), nullable=True)
    state = Column(String(80), nullable=True)
    country = Column(String(80), default="India", nullable=True)
    pincode = Column(String(20), nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    loading_capacity_tons = Column(Float, nullable=False)
    operating_status = Column(String(40), default="Active", nullable=False)
    approval_status = Column(String(20), default="Approved", nullable=False)
    rejection_reason = Column(Text, nullable=True)
    info_request_message = Column(Text, nullable=True)
    approved_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    manager_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    manager_name = Column(String(150), nullable=True)
    alt_contact_person = Column(String(150), nullable=True)
    emergency_contact = Column(String(40), nullable=True)
    infrastructure_details = Column(JSON, default=dict, nullable=False)
    operational_capacity = Column(JSON, default=dict, nullable=False)
    contact_phone = Column(String(40))
    contact_email = Column(String(255))
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    vehicles = relationship("Vehicle", back_populates="depot")
    inventory_items = relationship("Inventory", back_populates="depot", cascade="all, delete-orphan")
    documents = relationship("DepotDocument", back_populates="depot", cascade="all, delete-orphan")
    manager_assignments = relationship("DepotManagerAssignment", back_populates="depot", cascade="all, delete-orphan")
    approval_history = relationship("DepotApprovalHistory", back_populates="depot", cascade="all, delete-orphan")
    primary_manager = relationship("User", foreign_keys=[manager_id])


# 4. drivers
class Driver(Base):
    __tablename__ = "drivers"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(30), unique=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), unique=True, nullable=True)
    full_name = Column(String(150), nullable=False)
    phone = Column(String(40), nullable=False)
    license_number = Column(String(80), unique=True, nullable=False)
    license_expiry_date = Column(Date, nullable=True)
    emergency_contact = Column(String(40), nullable=True)
    experience_years = Column(Integer, default=1, nullable=False)
    status = Column(String(40), default="Available", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="driver_profile")
    assigned_vehicles = relationship("Vehicle", back_populates="driver")


# 5. vehicles
class Vehicle(Base):
    __tablename__ = "vehicles"
    __table_args__ = (
        CheckConstraint("max_capacity_tons > 0", name="chk_veh_max_cap_pos"),
        CheckConstraint("current_cargo_tons >= 0", name="chk_veh_cur_cargo_nonneg"),
        CheckConstraint("current_cargo_tons <= max_capacity_tons + 0.001", name="chk_veh_cap_limit"),
        Index("idx_vehicles_status", "status"),
        Index("idx_vehicles_depot", "assigned_depot_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(30), unique=True, nullable=False)
    registration_number = Column(String(40), unique=True, nullable=False, index=True)
    vehicle_type = Column(String(60), nullable=False)
    max_capacity_tons = Column(Float, nullable=False)
    current_cargo_tons = Column(Float, default=0.0, nullable=False)
    fuel_efficiency_km_per_l = Column(Float, default=4.0, nullable=False)
    assigned_driver_id = Column(Integer, ForeignKey("drivers.id", ondelete="SET NULL"), nullable=True)
    assigned_depot_id = Column(Integer, ForeignKey("depots.id"), nullable=True)
    manufacturer = Column(String(100), nullable=True)
    model = Column(String(100), nullable=True)
    manufacturing_year = Column(Integer, nullable=True)
    num_axles = Column(Integer, nullable=True)
    length_m = Column(Float, nullable=True)
    width_m = Column(Float, nullable=True)
    height_m = Column(Float, nullable=True)
    ownership_type = Column(String(30), default="Owned", nullable=False)
    verification_status = Column(String(20), default="Pending", nullable=False)
    verification_notes = Column(Text, nullable=True)
    verified_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    verified_at = Column(DateTime(timezone=True), nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    speed_kmh = Column(Float, default=0.0, nullable=False)
    current_destination = Column(String(255))
    status = Column(String(40), default="Available", nullable=False)
    last_maintenance_date = Column(Date, nullable=True)
    next_maintenance_date = Column(Date, nullable=True)
    maintenance_notes = Column(Text, nullable=True)
    total_distance_km = Column(Float, default=0.0, nullable=False)
    is_gps_simulated = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    depot = relationship("Depot", back_populates="vehicles")
    driver = relationship("Driver", back_populates="assigned_vehicles")
    cargo_items = relationship("Cargo", back_populates="vehicle")
    documents = relationship("VehicleDocument", back_populates="vehicle", cascade="all, delete-orphan")

    @property
    def remaining_capacity_tons(self) -> float:
        return round(max(0.0, float(self.max_capacity_tons) - float(self.current_cargo_tons)), 3)


# 6. customers
class Customer(Base):
    __tablename__ = "customers"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(30), unique=True, nullable=False)
    name = Column(String(150), nullable=False)
    business_name = Column(String(200), nullable=False)
    contact_phone = Column(String(40))
    contact_email = Column(String(255))
    address = Column(Text, nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    priority = Column(String(20), default="Medium", nullable=False)
    status = Column(String(40), default="Active", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


# 7. goods
class Goods(Base):
    __tablename__ = "goods"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(30), unique=True, nullable=False)
    name = Column(String(150), nullable=False)
    category = Column(String(80), nullable=False)
    unit = Column(String(30), default="tons", nullable=False)
    unit_weight_tons = Column(Float, default=1.0, nullable=False)
    unit_volume_m3 = Column(Float, default=0.5, nullable=False)
    requires_special_handling = Column(Boolean, default=False, nullable=False)
    compatible_vehicle_types = Column(JSON, default=list, nullable=False)
    description = Column(Text)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# 8. inventory
class Inventory(Base):
    __tablename__ = "inventory"
    __table_args__ = (
        UniqueConstraint("depot_id", "goods_id", name="uq_inventory_depot_goods"),
        CheckConstraint("quantity_tons >= 0", name="chk_inv_qty_nonneg"),
    )

    id = Column(Integer, primary_key=True, index=True)
    depot_id = Column(Integer, ForeignKey("depots.id", ondelete="CASCADE"), nullable=False)
    goods_id = Column(Integer, ForeignKey("goods.id", ondelete="CASCADE"), nullable=False)
    quantity_tons = Column(Float, default=0.0, nullable=False)
    reserved_tons = Column(Float, default=0.0, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    depot = relationship("Depot", back_populates="inventory_items")
    goods = relationship("Goods")


# 9. orders
class Order(Base):
    __tablename__ = "orders"

    id = Column(Integer, primary_key=True, index=True)
    order_code = Column(String(40), unique=True, nullable=False)
    customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False)
    goods_id = Column(Integer, ForeignKey("goods.id"), nullable=False)
    requested_qty_tons = Column(Float, nullable=False)
    priority = Column(String(20), default="Medium", nullable=False)
    assigned_depot_id = Column(Integer, ForeignKey("depots.id"), nullable=True)
    status = Column(String(40), default="Pending", nullable=False)
    requested_date = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    notes = Column(Text)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    customer = relationship("Customer")
    goods = relationship("Goods")
    depot = relationship("Depot")


# 10. optimization_runs
class OptimizationRun(Base):
    __tablename__ = "optimization_runs"

    id = Column(Integer, primary_key=True, index=True)
    run_code = Column(String(40), unique=True, nullable=False)
    run_type = Column(String(40), default="initial_mdcvrp", nullable=False)
    solver_used = Column(String(120), nullable=False)
    distance_source = Column(String(120), nullable=False)
    objective = Column(String(60), default="min_distance", nullable=False)
    status = Column(String(40), nullable=False)
    baseline_distance_km = Column(Float, default=0.0, nullable=False)
    total_distance_km = Column(Float, default=0.0, nullable=False)
    distance_saved_km = Column(Float, default=0.0, nullable=False)
    estimated_duration_min = Column(Float, default=0.0, nullable=False)
    estimated_cost = Column(Float, default=0.0, nullable=False)
    vehicles_used = Column(Integer, default=0, nullable=False)
    avg_utilization_pct = Column(Float, default=0.0, nullable=False)
    return_to_depot = Column(Boolean, default=True, nullable=False)
    infeasibility_reasons = Column(JSON, default=list)
    summary_json = Column(JSON, default=dict)
    triggered_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    routes = relationship("Route", back_populates="optimization_run")


# 11. routes
class Route(Base):
    __tablename__ = "routes"
    __table_args__ = (Index("idx_routes_veh_active", "vehicle_id", "is_active"),)

    id = Column(Integer, primary_key=True, index=True)
    route_code = Column(String(40), unique=True, nullable=False)
    optimization_run_id = Column(Integer, ForeignKey("optimization_runs.id", ondelete="SET NULL"), nullable=True)
    depot_id = Column(Integer, ForeignKey("depots.id"), nullable=False)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=False)
    status = Column(String(40), default="Planned", nullable=False)
    total_distance_km = Column(Float, default=0.0, nullable=False)
    estimated_duration_min = Column(Float, default=0.0, nullable=False)
    total_load_tons = Column(Float, default=0.0, nullable=False)
    remaining_capacity_tons = Column(Float, default=0.0, nullable=False)
    polyline_json = Column(JSON, default=list, nullable=False)
    current_waypoint_idx = Column(Integer, default=0, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    optimization_run = relationship("OptimizationRun", back_populates="routes")
    depot = relationship("Depot")
    vehicle = relationship("Vehicle")
    stops = relationship("RouteStop", back_populates="route", cascade="all, delete-orphan", order_by="RouteStop.stop_sequence")


# 12. route_stops
class RouteStop(Base):
    __tablename__ = "route_stops"

    id = Column(Integer, primary_key=True, index=True)
    route_id = Column(Integer, ForeignKey("routes.id", ondelete="CASCADE"), nullable=False, index=True)
    stop_sequence = Column(Integer, nullable=False)
    stop_type = Column(String(20), nullable=False)
    depot_id = Column(Integer, ForeignKey("depots.id"), nullable=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    planned_load_tons = Column(Float, default=0.0, nullable=False)
    distance_from_prev_km = Column(Float, default=0.0, nullable=False)
    eta_minutes = Column(Float, default=0.0, nullable=False)
    status = Column(String(30), default="Pending", nullable=False)
    arrived_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    route = relationship("Route", back_populates="stops")
    customer = relationship("Customer")
    depot = relationship("Depot")


# 13. cargo
class Cargo(Base):
    __tablename__ = "cargo"
    __table_args__ = (
        Index("idx_cargo_vehicle", "assigned_vehicle_id"),
        Index("idx_cargo_customer", "destination_customer_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    cargo_code = Column(String(40), unique=True, nullable=False)
    goods_id = Column(Integer, ForeignKey("goods.id"), nullable=False)
    goods_name = Column(String(150), nullable=False)
    goods_category = Column(String(80), nullable=False)
    quantity = Column(Float, nullable=False)
    weight_tons = Column(Float, nullable=False)
    volume_m3 = Column(Float, default=0.0, nullable=False)
    loading_depot_id = Column(Integer, ForeignKey("depots.id"), nullable=False)
    destination_customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False)
    assigned_vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="SET NULL"), nullable=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="SET NULL"), nullable=True)
    loading_date = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    delivery_status = Column(String(40), default="Pending", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    goods = relationship("Goods")
    loading_depot = relationship("Depot")
    destination_customer = relationship("Customer")
    vehicle = relationship("Vehicle", back_populates="cargo_items")
    order = relationship("Order")


# 14. deliveries
class Delivery(Base):
    __tablename__ = "deliveries"
    __table_args__ = (
        Index("idx_deliveries_status", "status"),
        Index("idx_deliveries_vehicle", "vehicle_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    delivery_code = Column(String(40), unique=True, nullable=False)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="SET NULL"), nullable=True)
    cargo_id = Column(Integer, ForeignKey("cargo.id", ondelete="SET NULL"), nullable=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False)
    depot_id = Column(Integer, ForeignKey("depots.id"), nullable=False)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="SET NULL"), nullable=True)
    route_id = Column(Integer, ForeignKey("routes.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(40), default="Pending", nullable=False)
    quantity_tons = Column(Float, nullable=False)
    delivered_tons = Column(Float, default=0.0, nullable=False)
    planned_delivery_time = Column(DateTime(timezone=True), nullable=True)
    actual_delivery_time = Column(DateTime(timezone=True), nullable=True)
    customer_confirmed = Column(Boolean, default=False, nullable=False)
    confirmation_notes = Column(Text)
    delay_reason = Column(Text)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    customer = relationship("Customer")
    depot = relationship("Depot")
    vehicle = relationship("Vehicle")
    cargo = relationship("Cargo")
    route = relationship("Route")
    history = relationship("DeliveryHistory", back_populates="delivery", cascade="all, delete-orphan")


# 15. vehicle_locations (append-only historical GPS log)
class VehicleLocation(Base):
    __tablename__ = "vehicle_locations"
    __table_args__ = (Index("idx_veh_loc_time", "vehicle_id", "recorded_at"),)

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    speed_kmh = Column(Float, default=0.0, nullable=False)
    heading_deg = Column(Float, default=0.0, nullable=False)
    source = Column(String(30), default="simulated", nullable=False)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# 16. breakdowns
class Breakdown(Base):
    __tablename__ = "breakdowns"
    __table_args__ = (Index("idx_breakdowns_status", "status"),)

    id = Column(Integer, primary_key=True, index=True)
    incident_code = Column(String(40), unique=True, nullable=False)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=False)
    driver_id = Column(Integer, ForeignKey("drivers.id", ondelete="SET NULL"), nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    severity = Column(String(20), default="Critical", nullable=False)
    reason = Column(Text, nullable=False)
    reported_by_source = Column(String(30), default="admin", nullable=False)
    status = Column(String(40), default="Active", nullable=False)
    undelivered_weight_tons = Column(Float, default=0.0, nullable=False)
    pending_destinations_count = Column(Integer, default=0, nullable=False)
    candidates_identified_at = Column(DateTime(timezone=True), nullable=True)
    recovered_at = Column(DateTime(timezone=True), nullable=True)
    additional_distance_km = Column(Float, default=0.0, nullable=False)
    additional_cost_estimate = Column(Float, default=0.0, nullable=False)
    reported_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    vehicle = relationship("Vehicle")
    driver = relationship("Driver")
    transfers = relationship("CargoTransfer", back_populates="breakdown")


# 17. cargo_transfers (immutable audit history)
class CargoTransfer(Base):
    __tablename__ = "cargo_transfers"

    id = Column(Integer, primary_key=True, index=True)
    transfer_code = Column(String(40), unique=True, nullable=False)
    breakdown_id = Column(Integer, ForeignKey("breakdowns.id", ondelete="SET NULL"), nullable=True)
    cargo_id = Column(Integer, ForeignKey("cargo.id"), nullable=False)
    from_vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=False)
    to_vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=False)
    transferred_weight_tons = Column(Float, nullable=False)
    destination_customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False)
    status = Column(String(30), default="Proposed", nullable=False)
    approved_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text)
    proposed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    confirmed_at = Column(DateTime(timezone=True), nullable=True)

    breakdown = relationship("Breakdown", back_populates="transfers")
    cargo = relationship("Cargo")
    from_vehicle = relationship("Vehicle", foreign_keys=[from_vehicle_id])
    to_vehicle = relationship("Vehicle", foreign_keys=[to_vehicle_id])
    destination_customer = relationship("Customer")


# 18. vehicle_assignments
class VehicleAssignment(Base):
    __tablename__ = "vehicle_assignments"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=False)
    driver_id = Column(Integer, ForeignKey("drivers.id", ondelete="SET NULL"), nullable=True)
    route_id = Column(Integer, ForeignKey("routes.id", ondelete="SET NULL"), nullable=True)
    depot_id = Column(Integer, ForeignKey("depots.id"), nullable=False)
    assignment_type = Column(String(40), default="scheduled", nullable=False)
    status = Column(String(30), default="Active", nullable=False)
    assigned_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    ended_at = Column(DateTime(timezone=True), nullable=True)


# 19. notifications
class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    target_role = Column(String(40), nullable=True)
    notif_type = Column(String(40), default="info", nullable=False)
    title = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    entity_type = Column(String(40), nullable=True)
    entity_id = Column(Integer, nullable=True)
    action_page = Column(String(60), nullable=True)
    related_vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="SET NULL"), nullable=True)
    is_read = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# 20. delivery_history
class DeliveryHistory(Base):
    __tablename__ = "delivery_history"

    id = Column(Integer, primary_key=True, index=True)
    delivery_id = Column(Integer, ForeignKey("deliveries.id", ondelete="CASCADE"), nullable=False)
    previous_status = Column(String(40), nullable=True)
    new_status = Column(String(40), nullable=False)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="SET NULL"), nullable=True)
    changed_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    delivery = relationship("Delivery", back_populates="history")


# 21. approval_history (immutable admin approval/rejection/suspension audit trail)
class ApprovalHistory(Base):
    __tablename__ = "approval_history"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    action = Column(String(30), nullable=False)
    previous_status = Column(String(20), nullable=True)
    new_status = Column(String(20), nullable=False)
    requested_role = Column(String(50), nullable=True)
    assigned_role = Column(String(50), nullable=True)
    reason = Column(Text, nullable=True)
    acted_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", foreign_keys=[user_id])
    actor = relationship("User", foreign_keys=[acted_by_user_id])


# 22. vehicle_documents (private DB storage — never exposed via public URL)
class VehicleDocument(Base):
    __tablename__ = "vehicle_documents"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False, index=True)
    driver_id = Column(Integer, ForeignKey("drivers.id", ondelete="SET NULL"), nullable=True)
    document_type = Column(String(60), nullable=False)
    file_name = Column(String(255), nullable=False)
    content_type = Column(String(100), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    file_bytes = Column(LargeBinary, nullable=False)
    expiry_date = Column(Date, nullable=True, index=True)
    verification_status = Column(String(20), default="Pending", nullable=False)
    verification_notes = Column(Text, nullable=True)
    verified_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    verified_at = Column(DateTime(timezone=True), nullable=True)
    uploaded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    vehicle = relationship("Vehicle", back_populates="documents")
    driver = relationship("Driver")


# 23. depot_documents (private DB storage — never exposed via public URL)
class DepotDocument(Base):
    __tablename__ = "depot_documents"

    id = Column(Integer, primary_key=True, index=True)
    depot_id = Column(Integer, ForeignKey("depots.id", ondelete="CASCADE"), nullable=False, index=True)
    document_type = Column(String(80), nullable=False)
    file_name = Column(String(255), nullable=False)
    content_type = Column(String(100), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    file_bytes = Column(LargeBinary, nullable=False)
    verification_status = Column(String(20), default="Pending", nullable=False)
    verification_notes = Column(Text, nullable=True)
    uploaded_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    uploaded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    depot = relationship("Depot", back_populates="documents")


# 24. depot_manager_assignments (multi-depot RBAC)
class DepotManagerAssignment(Base):
    __tablename__ = "depot_manager_assignments"
    __table_args__ = (UniqueConstraint("depot_id", "manager_id", name="uq_depot_manager"),)

    id = Column(Integer, primary_key=True, index=True)
    depot_id = Column(Integer, ForeignKey("depots.id", ondelete="CASCADE"), nullable=False, index=True)
    manager_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    assignment_status = Column(String(20), default="Active", nullable=False)
    assigned_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    depot = relationship("Depot", back_populates="manager_assignments")
    manager = relationship("User", foreign_keys=[manager_id])


# 25. depot_approval_history (immutable audit trail)
class DepotApprovalHistory(Base):
    __tablename__ = "depot_approval_history"

    id = Column(Integer, primary_key=True, index=True)
    depot_id = Column(Integer, ForeignKey("depots.id", ondelete="CASCADE"), nullable=False, index=True)
    action = Column(String(40), nullable=False)
    previous_status = Column(String(20), nullable=True)
    new_status = Column(String(20), nullable=False)
    performed_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reason = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    depot = relationship("Depot", back_populates="approval_history")
    actor = relationship("User", foreign_keys=[performed_by_user_id])


# 26. vehicle_depot_transfers (immutable transfer history)
class VehicleDepotTransfer(Base):
    __tablename__ = "vehicle_depot_transfers"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False, index=True)
    from_depot_id = Column(Integer, ForeignKey("depots.id", ondelete="SET NULL"), nullable=True)
    to_depot_id = Column(Integer, ForeignKey("depots.id", ondelete="SET NULL"), nullable=True)
    transferred_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reason = Column(Text, nullable=True)
    transferred_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    vehicle = relationship("Vehicle")
    from_depot = relationship("Depot", foreign_keys=[from_depot_id])
    to_depot = relationship("Depot", foreign_keys=[to_depot_id])
    actor = relationship("User", foreign_keys=[transferred_by_user_id])


# 27. bookings (Customer truck bookings & Dispatch Board)
class Booking(Base):
    __tablename__ = "bookings"

    id = Column(Integer, primary_key=True, index=True)
    booking_code = Column(String(40), unique=True, nullable=False)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    pickup_address = Column(Text, nullable=False)
    pickup_lat = Column(Float, nullable=True)
    pickup_lng = Column(Float, nullable=True)
    delivery_address = Column(Text, nullable=False)
    delivery_lat = Column(Float, nullable=True)
    delivery_lng = Column(Float, nullable=True)
    cargo_description = Column(Text, nullable=False)
    cargo_weight_tons = Column(Float, nullable=False)
    cargo_length_m = Column(Float, nullable=True)
    cargo_width_m = Column(Float, nullable=True)
    cargo_height_m = Column(Float, nullable=True)
    required_vehicle_type = Column(String(60), nullable=True)
    preferred_pickup_date = Column(Date, nullable=True)
    additional_requirements = Column(Text, nullable=True)
    estimated_distance_km = Column(Float, default=0.0, nullable=False)
    estimated_cost = Column(Float, default=0.0, nullable=False)
    additional_charges = Column(Float, default=0.0, nullable=False)
    estimated_hours = Column(Float, default=0.0, nullable=False)
    status = Column(String(40), default="Pending", nullable=False, index=True)
    assigned_depot_id = Column(Integer, ForeignKey("depots.id", ondelete="SET NULL"), nullable=True)
    assigned_vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="SET NULL"), nullable=True)
    assigned_driver_id = Column(Integer, ForeignKey("drivers.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text, nullable=True)
    attachment_name = Column(String(255), nullable=True)
    attachment_type = Column(String(100), nullable=True)
    attachment_bytes = Column(LargeBinary, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    customer = relationship("Customer")
    depot = relationship("Depot")
    vehicle = relationship("Vehicle")
    driver = relationship("Driver")


# 28. invoices
class Invoice(Base):
    __tablename__ = "invoices"

    id = Column(Integer, primary_key=True, index=True)
    invoice_code = Column(String(40), unique=True, nullable=False)
    booking_id = Column(Integer, ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True)
    subtotal = Column(Float, default=0.0, nullable=False)
    tax_amount = Column(Float, default=0.0, nullable=False)
    total_amount = Column(Float, default=0.0, nullable=False)
    status = Column(String(30), default="Pending", nullable=False)
    issued_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    paid_at = Column(DateTime(timezone=True), nullable=True)

    booking = relationship("Booking")
    payments = relationship("Payment", back_populates="invoice", cascade="all, delete-orphan")


# 29. payments
class Payment(Base):
    __tablename__ = "payments"

    id = Column(Integer, primary_key=True, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True)
    amount = Column(Float, nullable=False)
    method = Column(String(40), default="Bank Transfer", nullable=False)
    reference = Column(String(120), nullable=True)
    status = Column(String(30), default="Recorded", nullable=False)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    invoice = relationship("Invoice", back_populates="payments")


# 30. support_tickets
class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id = Column(Integer, primary_key=True, index=True)
    ticket_code = Column(String(40), unique=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True)
    booking_id = Column(Integer, ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True)
    category = Column(String(60), default="General Inquiry", nullable=False)
    subject = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    status = Column(String(30), default="Open", nullable=False)
    response_notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


# 31. maintenance_records
class MaintenanceRecord(Base):
    __tablename__ = "maintenance_records"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False, index=True)
    service_type = Column(String(100), nullable=False)
    service_date = Column(Date, nullable=False)
    next_service_date = Column(Date, nullable=True)
    expense = Column(Float, default=0.0, nullable=False)
    downtime_hours = Column(Float, default=0.0, nullable=False)
    notes = Column(Text, nullable=True)
    recorded_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    vehicle = relationship("Vehicle")


# 32. audit_logs
class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    user_email = Column(String(255), nullable=True)
    user_role = Column(String(50), nullable=True)
    action = Column(String(80), nullable=False)
    entity_type = Column(String(60), nullable=True)
    entity_id = Column(Integer, nullable=True)
    details = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
