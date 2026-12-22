"""Pydantic schemas for API validation & serialization."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


# --- Auth ---
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


def _empty_to_none(v):
    if v == "" or v is None:
        return None
    if isinstance(v, str) and not v.strip():
        return None
    return v


class DriverVehicleRegistration(BaseModel):
    registration_number: str = Field(min_length=3, max_length=40)
    vehicle_type: str = Field(min_length=2, max_length=60)
    manufacturer: Optional[str] = None
    model: Optional[str] = None
    manufacturing_year: Optional[int] = Field(default=None, ge=1980, le=2035)
    max_capacity_tons: float = Field(gt=0, le=500)
    num_axles: Optional[int] = Field(default=None, ge=1, le=24)
    length_m: Optional[float] = Field(default=None, gt=0, le=100)
    width_m: Optional[float] = Field(default=None, gt=0, le=20)
    height_m: Optional[float] = Field(default=None, gt=0, le=20)
    ownership_type: str = Field(default="Owned")

    @field_validator("manufacturing_year", "num_axles", "length_m", "width_m", "height_m", "manufacturer", "model", mode="before")
    @classmethod
    def coerce_blanks(cls, v):
        return _empty_to_none(v)


class UserRegister(BaseModel):
    email: str = Field(min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="Customer")
    phone: Optional[str] = None
    business_name: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    requested_depot_id: Optional[int] = None
    # Driver registration details
    license_number: Optional[str] = None
    license_expiry_date: Optional[date] = None
    experience_years: Optional[int] = Field(default=None, ge=0, le=70)
    emergency_contact: Optional[str] = None
    vehicle: Optional[DriverVehicleRegistration] = None

    @field_validator("email", mode="before")
    @classmethod
    def strip_email(cls, v):
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_name(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator(
        "phone",
        "business_name",
        "address",
        "city",
        "state",
        "requested_depot_id",
        "license_number",
        "license_expiry_date",
        "experience_years",
        "emergency_contact",
        mode="before",
    )
    @classmethod
    def coerce_optional_blanks(cls, v):
        return _empty_to_none(v)


class UserLogin(BaseModel):
    email: Optional[str] = None
    identifier: Optional[str] = None  # Accepts email OR registered phone number
    password: str


class ChangePasswordRequest(BaseModel):
    current_password: Optional[str] = None
    new_password: str = Field(min_length=6, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    full_name: str
    role: str
    phone: Optional[str] = None
    driver_id: Optional[int] = None
    customer_id: Optional[int] = None
    managed_depot_id: Optional[int] = None
    approval_status: str = "Approved"
    requested_role: Optional[str] = None
    permissions: Dict[str, bool] = Field(default_factory=dict)
    is_active: bool = True


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class RegisterResponse(BaseModel):
    status: str  # "approved" | "pending_approval"
    message: str
    access_token: Optional[str] = None
    token_type: str = "bearer"
    user: UserOut


class SupabaseSyncRequest(BaseModel):
    requested_role: str = Field(default="Customer")
    full_name: Optional[str] = None
    phone: Optional[str] = None
    business_name: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    requested_depot_id: Optional[int] = None
    license_number: Optional[str] = None
    license_expiry_date: Optional[date] = None
    experience_years: Optional[int] = Field(default=None, ge=0, le=70)
    emergency_contact: Optional[str] = None
    vehicle: Optional[DriverVehicleRegistration] = None


class ApprovalActionRequest(BaseModel):
    role: Optional[str] = None
    managed_depot_id: Optional[int] = None
    notes: Optional[str] = None
    rejection_reason: Optional[str] = None


class VehicleVerificationUpdate(BaseModel):
    verification_status: str = Field(pattern="^(Pending|Verified|Rejected)$")
    verification_notes: Optional[str] = None
    assigned_depot_id: Optional[int] = None


class DocumentVerificationUpdate(BaseModel):
    verification_status: str = Field(pattern="^(Pending|Verified|Rejected)$")
    verification_notes: Optional[str] = None


# --- Depots ---
class DepotBase(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    name: str = Field(min_length=2, max_length=150)
    depot_type: str = "Main Distribution Depot"
    description: Optional[str] = None
    year_established: Optional[int] = Field(default=None, ge=1900, le=2035)
    address: str
    city: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    country: Optional[str] = "India"
    pincode: Optional[str] = None
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    loading_capacity_tons: float = Field(gt=0)
    operating_status: str = "Active"
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    manager_name: Optional[str] = None
    alt_contact_person: Optional[str] = None
    emergency_contact: Optional[str] = None
    infrastructure_details: Dict[str, Any] = Field(default_factory=dict)
    operational_capacity: Dict[str, Any] = Field(default_factory=dict)


class DepotRegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    depot_type: str = "Regional Depot"
    description: Optional[str] = None
    year_established: Optional[int] = Field(default=None, ge=1900, le=2035)
    operating_status: str = "Active"
    country: str = "India"
    state: str = Field(min_length=2, max_length=80)
    district: str = Field(min_length=2, max_length=80)
    city: str = Field(min_length=2, max_length=80)
    address: str = Field(min_length=5)
    pincode: str = Field(min_length=4, max_length=20)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    contact_phone: str = Field(min_length=6, max_length=40)
    contact_email: str = Field(min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    manager_name: Optional[str] = None
    alt_contact_person: Optional[str] = None
    emergency_contact: Optional[str] = None
    loading_capacity_tons: float = Field(gt=0)
    infrastructure_details: Dict[str, Any] = Field(default_factory=dict)
    operational_capacity: Dict[str, Any] = Field(default_factory=dict)


class DepotCreate(DepotBase):
    pass


class DepotUpdate(BaseModel):
    name: Optional[str] = None
    depot_type: Optional[str] = None
    description: Optional[str] = None
    year_established: Optional[int] = Field(default=None, ge=1900, le=2035)
    address: Optional[str] = None
    city: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    country: Optional[str] = None
    pincode: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    loading_capacity_tons: Optional[float] = Field(default=None, gt=0)
    operating_status: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    manager_name: Optional[str] = None
    alt_contact_person: Optional[str] = None
    emergency_contact: Optional[str] = None
    infrastructure_details: Optional[Dict[str, Any]] = None
    operational_capacity: Optional[Dict[str, Any]] = None


class DepotApprovalAction(BaseModel):
    reason: Optional[str] = None
    message: Optional[str] = None


class DepotManagerAssignRequest(BaseModel):
    manager_id: int


class DepotVehicleTransferRequest(BaseModel):
    vehicle_id: int
    reason: Optional[str] = None


class InventoryAdjust(BaseModel):
    goods_id: int
    delta_tons: float


# --- Drivers ---
class DriverCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    full_name: str = Field(min_length=2, max_length=150)
    phone: str
    license_number: str
    experience_years: int = Field(default=2, ge=0)
    status: str = "Available"


class DriverUpdate(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    license_number: Optional[str] = None
    experience_years: Optional[int] = Field(default=None, ge=0)
    status: Optional[str] = None


# --- Vehicles ---
class VehicleCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    registration_number: str = Field(min_length=3, max_length=40)
    vehicle_type: str
    manufacturer: Optional[str] = None
    model: Optional[str] = None
    manufacturing_year: Optional[int] = Field(default=None, ge=1980, le=2035)
    max_capacity_tons: float = Field(gt=0)
    num_axles: Optional[int] = Field(default=None, ge=1, le=24)
    length_m: Optional[float] = Field(default=None, gt=0, le=60)
    width_m: Optional[float] = Field(default=None, gt=0, le=10)
    height_m: Optional[float] = Field(default=None, gt=0, le=10)
    ownership_type: str = "Owned"
    verification_status: Optional[str] = None
    fuel_efficiency_km_per_l: float = Field(default=4.0, gt=0)
    assigned_driver_id: Optional[int] = None
    assigned_depot_id: Optional[int] = None
    latitude: float = Field(default=16.5062, ge=-90, le=90)
    longitude: float = Field(default=80.6480, ge=-180, le=180)
    status: str = "Available"
    last_maintenance_date: Optional[date] = None
    next_maintenance_date: Optional[date] = None
    maintenance_notes: Optional[str] = None


class VehicleUpdate(BaseModel):
    vehicle_type: Optional[str] = None
    manufacturer: Optional[str] = None
    model: Optional[str] = None
    manufacturing_year: Optional[int] = Field(default=None, ge=1980, le=2035)
    max_capacity_tons: Optional[float] = Field(default=None, gt=0)
    num_axles: Optional[int] = Field(default=None, ge=1, le=24)
    length_m: Optional[float] = Field(default=None, gt=0, le=60)
    width_m: Optional[float] = Field(default=None, gt=0, le=10)
    height_m: Optional[float] = Field(default=None, gt=0, le=10)
    ownership_type: Optional[str] = None
    fuel_efficiency_km_per_l: Optional[float] = Field(default=None, gt=0)
    assigned_driver_id: Optional[int] = None
    assigned_depot_id: Optional[int] = None
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    current_destination: Optional[str] = None
    status: Optional[str] = None
    last_maintenance_date: Optional[date] = None
    next_maintenance_date: Optional[date] = None
    maintenance_notes: Optional[str] = None


# --- Customers ---
class CustomerCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    name: str
    business_name: str
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    address: str
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    priority: str = "Medium"
    status: str = "Active"


class CustomerUpdate(BaseModel):
    name: Optional[str] = None
    business_name: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    address: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    priority: Optional[str] = None
    status: Optional[str] = None


# --- Goods / Cargo / Orders ---
class GoodsCreate(BaseModel):
    code: str
    name: str
    category: str
    unit: str = "tons"
    unit_weight_tons: float = Field(default=1.0, gt=0)
    unit_volume_m3: float = Field(default=0.5, ge=0)
    requires_special_handling: bool = False
    compatible_vehicle_types: List[str] = Field(default_factory=list)
    description: Optional[str] = None


class CargoCreate(BaseModel):
    goods_id: int
    quantity: float = Field(gt=0)
    weight_tons: float = Field(gt=0)
    volume_m3: float = Field(default=0.0, ge=0)
    loading_depot_id: int
    destination_customer_id: int
    assigned_vehicle_id: Optional[int] = None
    order_id: Optional[int] = None


class OrderCreate(BaseModel):
    customer_id: int
    goods_id: int
    requested_qty_tons: float = Field(gt=0)
    priority: str = "Medium"
    assigned_depot_id: Optional[int] = None
    notes: Optional[str] = None


# --- Optimization ---
class OptimizationRequest(BaseModel):
    objective: str = Field(
        default="min_distance",
        pattern="^(min_distance|min_cost|min_vehicles|max_utilization|min_delays)$",
    )
    return_to_depot: bool = True
    use_osrm: bool = False
    apply_routes: bool = True
    include_assigned_orders: bool = False


# --- Tracking ---
class LocationUpdate(BaseModel):
    vehicle_id: int
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    speed_kmh: float = Field(default=0.0, ge=0)
    heading_deg: float = Field(default=0.0, ge=0, le=360)
    source: str = Field(default="driver_app", pattern="^(simulated|driver_app|iot_tracker)$")


# --- Emergency Recovery ---
class BreakdownReport(BaseModel):
    vehicle_id: Optional[int] = None
    severity: str = "Critical"
    reason: str = "Engine overheating & mechanical failure on highway"
    reported_by_source: str = "admin"


class RedistributeRequest(BaseModel):
    breakdown_id: int


class TransferAllocation(BaseModel):
    cargo_id: int
    to_vehicle_id: int
    weight_tons: float = Field(gt=0)


class ConfirmTransferRequest(BaseModel):
    breakdown_id: int
    transfers: List[TransferAllocation]
    notes: Optional[str] = None


class ReoptimizeRequest(BaseModel):
    breakdown_id: int
    return_to_depot: bool = True


# --- Deliveries ---
class DeliveryStatusUpdate(BaseModel):
    status: str
    delivered_tons: Optional[float] = None
    customer_confirmed: Optional[bool] = None
    notes: Optional[str] = None
    delay_reason: Optional[str] = None


# --- Admin Management ---
class DriverAccountUpdate(BaseModel):
    email: str = Field(min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    full_name: Optional[str] = None
    new_password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    is_active: Optional[bool] = None
    permissions: Optional[Dict[str, bool]] = None


class DepotAccountUpdate(BaseModel):
    email: str = Field(min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    full_name: Optional[str] = None
    new_password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    is_active: Optional[bool] = None
    permissions: Optional[Dict[str, bool]] = None


class UserPermissionsUpdate(BaseModel):
    email: Optional[str] = Field(default=None, min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    role: Optional[str] = None
    is_active: Optional[bool] = None
    permissions: Optional[Dict[str, bool]] = None
    new_password: Optional[str] = Field(default=None, min_length=6, max_length=128)


# --- Settings ---
class SimulationConfigUpdate(BaseModel):
    enabled: Optional[bool] = None
    speed_multiplier: Optional[float] = Field(default=None, ge=0.5, le=40.0)
    tick_seconds: Optional[float] = Field(default=None, ge=0.5, le=15.0)


# --- Bookings, Invoices, Payments, Support, Maintenance ---
class BookingCreate(BaseModel):
    pickup_address: str = Field(min_length=3)
    pickup_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    pickup_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    delivery_address: str = Field(min_length=3)
    delivery_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    delivery_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    cargo_description: str = Field(min_length=2)
    cargo_weight_tons: float = Field(gt=0, le=500)
    cargo_length_m: Optional[float] = Field(default=None, gt=0)
    cargo_width_m: Optional[float] = Field(default=None, gt=0)
    cargo_height_m: Optional[float] = Field(default=None, gt=0)
    required_vehicle_type: Optional[str] = None
    preferred_pickup_date: Optional[date] = None
    additional_requirements: Optional[str] = None


class BookingAssign(BaseModel):
    depot_id: int
    vehicle_id: int
    driver_id: Optional[int] = None
    notes: Optional[str] = None


class BookingStatusUpdate(BaseModel):
    status: str
    notes: Optional[str] = None


class PaymentRecord(BaseModel):
    amount: float = Field(gt=0)
    method: str = "Bank Transfer"
    reference: Optional[str] = None


class SupportTicketCreate(BaseModel):
    booking_id: Optional[int] = None
    category: str = "General Inquiry"
    subject: str = Field(min_length=3, max_length=200)
    message: str = Field(min_length=5)


class SupportTicketUpdate(BaseModel):
    status: str = Field(pattern="^(Open|In Review|Resolved)$")
    response_notes: Optional[str] = None


class MaintenanceCreate(BaseModel):
    vehicle_id: int
    service_type: str = Field(min_length=2, max_length=100)
    service_date: date
    next_service_date: Optional[date] = None
    expense: float = Field(default=0.0, ge=0)
    downtime_hours: float = Field(default=0.0, ge=0)
    notes: Optional[str] = None
    mark_under_maintenance: bool = False
