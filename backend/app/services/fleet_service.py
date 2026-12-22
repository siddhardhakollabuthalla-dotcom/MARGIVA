"""Core transactional fleet, cargo, and delivery domain services."""

from __future__ import annotations

import sys
import uuid
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

# Ensure repository root is importable for `optimization` package
BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = Path(__file__).resolve().parents[3]
for _p in (str(BACKEND_DIR), str(ROOT_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from optimization.constraints import (  # noqa: E402
    DEFAULT_CARGO_COMPATIBILITY,
    check_vehicle_capacity,
    is_vehicle_compatible_with_goods,
)

from ..models import (
    Cargo,
    Customer,
    Delivery,
    DeliveryHistory,
    Depot,
    Goods,
    Inventory,
    Order,
    Vehicle,
    utcnow,
)

UNDELIVERED_CARGO_STATUSES = {
    "Pending",
    "Assigned",
    "Loading",
    "In Transit",
    "Arrived",
    "Delayed",
    "Reassigned",
    "Awaiting Transfer",
}


def gen_code(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:6].upper()}"


def recompute_vehicle_cargo_weight(db: Session, vehicle: Vehicle) -> float:
    """Recalculate a vehicle's current cargo weight directly from undelivered cargo rows."""
    items = (
        db.query(Cargo)
        .filter(
            Cargo.assigned_vehicle_id == vehicle.id,
            Cargo.delivery_status.in_(UNDELIVERED_CARGO_STATUSES),
        )
        .all()
    )
    total = round(sum(float(i.weight_tons) for i in items), 3)
    vehicle.current_cargo_tons = total
    return total


def serialize_depot(depot: Depot, include_details: bool = False) -> Dict:
    total_stock = round(sum(float(i.quantity_tons) for i in depot.inventory_items), 2)
    vehs = depot.vehicles or []
    unique_driver_ids = {v.assigned_driver_id for v in vehs if v.assigned_driver_id}
    avail_cap = round(
        sum(
            max(0.0, float(v.max_capacity_tons) - float(v.current_cargo_tons))
            for v in vehs
            if v.status in {"Available", "Idle"} and (v.verification_status or "Verified") == "Verified"
        ),
        2,
    )
    active_mgrs = [
        {
            "manager_id": a.manager_id,
            "full_name": a.manager.full_name if a.manager else None,
            "email": a.manager.email if a.manager else None,
            "assigned_at": a.assigned_at.isoformat() if a.assigned_at else None,
        }
        for a in (depot.manager_assignments or [])
        if a.assignment_status == "Active"
    ]
    data = {
        "id": depot.id,
        "code": depot.code,
        "name": depot.name,
        "depot_type": depot.depot_type or "Main Distribution Depot",
        "description": depot.description,
        "year_established": depot.year_established,
        "address": depot.address,
        "city": depot.city,
        "district": depot.district,
        "state": depot.state,
        "country": depot.country or "India",
        "pincode": depot.pincode,
        "latitude": depot.latitude,
        "longitude": depot.longitude,
        "loading_capacity_tons": depot.loading_capacity_tons,
        "operating_status": depot.operating_status,
        "approval_status": depot.approval_status or "Approved",
        "rejection_reason": depot.rejection_reason,
        "info_request_message": depot.info_request_message,
        "approved_at": depot.approved_at.isoformat() if depot.approved_at else None,
        "manager_id": depot.manager_id,
        "manager_name": depot.manager_name or (depot.primary_manager.full_name if depot.primary_manager else None),
        "alt_contact_person": depot.alt_contact_person,
        "emergency_contact": depot.emergency_contact,
        "contact_phone": depot.contact_phone,
        "contact_email": depot.contact_email,
        "infrastructure_details": depot.infrastructure_details or {},
        "operational_capacity": depot.operational_capacity or {},
        "assigned_managers": active_mgrs,
        "assigned_trucks_count": len(vehs),
        "available_trucks_count": sum(1 for v in vehs if v.status in {"Available", "Idle"}),
        "on_trip_trucks_count": sum(1 for v in vehs if v.status in {"In Transit", "Delivering", "Assigned", "Loading"}),
        "maintenance_trucks_count": sum(1 for v in vehs if v.status in {"Under Maintenance", "Breakdown"}),
        "available_vehicle_capacity_tons": avail_cap,
        "assigned_drivers_count": len(unique_driver_ids),
        "document_count": len(depot.documents or []),
        "total_inventory_tons": total_stock,
        "created_at": depot.created_at.isoformat() if depot.created_at else None,
        "updated_at": depot.updated_at.isoformat() if depot.updated_at else None,
        "inventory": [
            {
                "id": inv.id,
                "goods_id": inv.goods_id,
                "goods_name": inv.goods.name if inv.goods else f"Goods#{inv.goods_id}",
                "goods_category": inv.goods.category if inv.goods else "",
                "quantity_tons": round(inv.quantity_tons, 2),
                "reserved_tons": round(inv.reserved_tons, 2),
                "available_tons": round(max(0.0, inv.quantity_tons - inv.reserved_tons), 2),
            }
            for inv in depot.inventory_items
        ],
    }
    if include_details:
        data["documents"] = [
            {
                "id": doc.id,
                "depot_id": doc.depot_id,
                "document_type": doc.document_type,
                "file_name": doc.file_name,
                "content_type": doc.content_type,
                "file_size_bytes": doc.file_size_bytes,
                "verification_status": doc.verification_status,
                "verification_notes": doc.verification_notes,
                "uploaded_at": doc.uploaded_at.isoformat() if doc.uploaded_at else None,
            }
            for doc in sorted(depot.documents or [], key=lambda x: x.uploaded_at, reverse=True)
        ]
        data["approval_history"] = [
            {
                "id": h.id,
                "action": h.action,
                "previous_status": h.previous_status,
                "new_status": h.new_status,
                "reason": h.reason,
                "actor_email": h.actor.email if h.actor else "System",
                "created_at": h.created_at.isoformat() if h.created_at else None,
            }
            for h in sorted(depot.approval_history or [], key=lambda x: x.created_at, reverse=True)
        ]
    return data


def serialize_vehicle(vehicle: Vehicle, include_cargo: bool = False) -> Dict:
    from datetime import date as _date

    docs = vehicle.documents or []
    today = _date.today()
    expired_docs = sum(1 for doc in docs if doc.expiry_date and doc.expiry_date < today)
    expiring_docs = sum(
        1 for doc in docs if doc.expiry_date and 0 <= (doc.expiry_date - today).days <= 30
    )
    data = {
        "id": vehicle.id,
        "code": vehicle.code,
        "registration_number": vehicle.registration_number,
        "vehicle_type": vehicle.vehicle_type,
        "manufacturer": vehicle.manufacturer,
        "model": vehicle.model,
        "manufacturing_year": vehicle.manufacturing_year,
        "max_capacity_tons": round(vehicle.max_capacity_tons, 2),
        "current_cargo_tons": round(vehicle.current_cargo_tons, 2),
        "remaining_capacity_tons": vehicle.remaining_capacity_tons,
        "utilization_pct": round((vehicle.current_cargo_tons / vehicle.max_capacity_tons) * 100.0, 1)
        if vehicle.max_capacity_tons > 0
        else 0.0,
        "num_axles": vehicle.num_axles,
        "length_m": vehicle.length_m,
        "width_m": vehicle.width_m,
        "height_m": vehicle.height_m,
        "ownership_type": vehicle.ownership_type or "Owned",
        "verification_status": vehicle.verification_status or "Pending",
        "verification_notes": vehicle.verification_notes,
        "verified_at": vehicle.verified_at.isoformat() if vehicle.verified_at else None,
        "document_count": len(docs),
        "expired_doc_count": expired_docs,
        "expiring_doc_count": expiring_docs,
        "fuel_efficiency_km_per_l": vehicle.fuel_efficiency_km_per_l,
        "assigned_driver_id": vehicle.assigned_driver_id,
        "driver_name": vehicle.driver.full_name if vehicle.driver else None,
        "driver_phone": vehicle.driver.phone if vehicle.driver else None,
        "assigned_depot_id": vehicle.assigned_depot_id,
        "depot_name": vehicle.depot.name if vehicle.depot else None,
        "latitude": round(vehicle.latitude, 6),
        "longitude": round(vehicle.longitude, 6),
        "speed_kmh": round(vehicle.speed_kmh, 1),
        "current_destination": vehicle.current_destination,
        "status": vehicle.status,
        "last_maintenance_date": vehicle.last_maintenance_date.isoformat() if vehicle.last_maintenance_date else None,
        "next_maintenance_date": vehicle.next_maintenance_date.isoformat() if vehicle.next_maintenance_date else None,
        "maintenance_notes": vehicle.maintenance_notes,
        "total_distance_km": round(vehicle.total_distance_km, 2),
        "is_gps_simulated": vehicle.is_gps_simulated,
    }
    if include_cargo:
        active_cargo = [c for c in vehicle.cargo_items if c.delivery_status in UNDELIVERED_CARGO_STATUSES]
        data["cargo"] = [serialize_cargo(c) for c in active_cargo]
        data["cargo_count"] = len(active_cargo)
    return data


def serialize_cargo(cargo: Cargo) -> Dict:
    return {
        "id": cargo.id,
        "cargo_code": cargo.cargo_code,
        "goods_id": cargo.goods_id,
        "goods_name": cargo.goods_name,
        "goods_category": cargo.goods_category,
        "quantity": round(cargo.quantity, 2),
        "weight_tons": round(cargo.weight_tons, 3),
        "volume_m3": round(cargo.volume_m3, 2),
        "loading_depot_id": cargo.loading_depot_id,
        "loading_depot_name": cargo.loading_depot.name if cargo.loading_depot else None,
        "destination_customer_id": cargo.destination_customer_id,
        "destination_customer_name": cargo.destination_customer.business_name if cargo.destination_customer else None,
        "destination_address": cargo.destination_customer.address if cargo.destination_customer else None,
        "assigned_vehicle_id": cargo.assigned_vehicle_id,
        "vehicle_registration": cargo.vehicle.registration_number if cargo.vehicle else None,
        "order_id": cargo.order_id,
        "loading_date": cargo.loading_date.isoformat() if cargo.loading_date else None,
        "delivery_status": cargo.delivery_status,
    }


def serialize_delivery(delivery: Delivery) -> Dict:
    return {
        "id": delivery.id,
        "delivery_code": delivery.delivery_code,
        "order_id": delivery.order_id,
        "cargo_id": delivery.cargo_id,
        "goods_name": delivery.cargo.goods_name if delivery.cargo else None,
        "goods_category": delivery.cargo.goods_category if delivery.cargo else None,
        "customer_id": delivery.customer_id,
        "customer_name": delivery.customer.business_name if delivery.customer else None,
        "customer_address": delivery.customer.address if delivery.customer else None,
        "customer_priority": delivery.customer.priority if delivery.customer else "Medium",
        "depot_id": delivery.depot_id,
        "depot_name": delivery.depot.name if delivery.depot else None,
        "vehicle_id": delivery.vehicle_id,
        "vehicle_registration": delivery.vehicle.registration_number if delivery.vehicle else None,
        "route_id": delivery.route_id,
        "status": delivery.status,
        "quantity_tons": round(delivery.quantity_tons, 2),
        "delivered_tons": round(delivery.delivered_tons, 2),
        "remaining_tons": round(max(0.0, delivery.quantity_tons - delivery.delivered_tons), 2),
        "planned_delivery_time": delivery.planned_delivery_time.isoformat() if delivery.planned_delivery_time else None,
        "actual_delivery_time": delivery.actual_delivery_time.isoformat() if delivery.actual_delivery_time else None,
        "customer_confirmed": delivery.customer_confirmed,
        "confirmation_notes": delivery.confirmation_notes,
        "delay_reason": delivery.delay_reason,
    }


def assign_cargo_to_vehicle_tx(
    db: Session,
    goods: Goods,
    depot: Depot,
    customer: Customer,
    quantity: float,
    weight_tons: float,
    volume_m3: float = 0.0,
    vehicle: Optional[Vehicle] = None,
    order_id: Optional[int] = None,
) -> Cargo:
    """Create a cargo record atomically enforcing compatibility, capacity, and inventory checks."""
    if vehicle is not None:
        if vehicle.status in {"Breakdown", "Under Maintenance", "Pending Verification"}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Vehicle {vehicle.registration_number} is '{vehicle.status}' and cannot be loaded.",
            )
        if vehicle.verification_status == "Rejected":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Vehicle {vehicle.registration_number} failed verification and cannot be assigned cargo.",
            )
        from datetime import date as _today_date
        mandatory_types = {"RC", "Insurance", "FC", "Permit", "PUC"}
        expired_mandatory = [
            d.document_type
            for d in (vehicle.documents or [])
            if d.document_type in mandatory_types and d.expiry_date and d.expiry_date < _today_date.today()
        ]
        if expired_mandatory:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Vehicle {vehicle.registration_number} cannot be dispatched with expired "
                    f"mandatory document(s): {', '.join(sorted(set(expired_mandatory)))}."
                ),
            )
        compat = goods.compatible_vehicle_types or DEFAULT_CARGO_COMPATIBILITY.get(goods.category)
        if not is_vehicle_compatible_with_goods(vehicle.vehicle_type, goods.category, compat):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Vehicle type '{vehicle.vehicle_type}' is incompatible with cargo category "
                    f"'{goods.category}'."
                ),
            )
        ok, _ = check_vehicle_capacity(vehicle.max_capacity_tons, vehicle.current_cargo_tons, weight_tons)
        if not ok:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Capacity exceeded on {vehicle.registration_number}: "
                    f"{vehicle.current_cargo_tons:.2f}t + {weight_tons:.2f}t > {vehicle.max_capacity_tons:.2f}t max."
                ),
            )

    # Check depot stock if inventory record exists
    inv = (
        db.query(Inventory)
        .filter(Inventory.depot_id == depot.id, Inventory.goods_id == goods.id)
        .first()
    )
    if inv is not None and inv.quantity_tons + 1e-6 < weight_tons:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Insufficient stock of '{goods.name}' at {depot.name}: "
                f"{inv.quantity_tons:.2f}t available, {weight_tons:.2f}t required."
            ),
        )
    if inv is not None:
        inv.quantity_tons = round(max(0.0, inv.quantity_tons - weight_tons), 3)

    cargo = Cargo(
        cargo_code=gen_code("CRG"),
        goods_id=goods.id,
        goods_name=goods.name,
        goods_category=goods.category,
        quantity=quantity,
        weight_tons=round(weight_tons, 3),
        volume_m3=round(volume_m3 or goods.unit_volume_m3 * quantity, 2),
        loading_depot_id=depot.id,
        destination_customer_id=customer.id,
        assigned_vehicle_id=vehicle.id if vehicle else None,
        order_id=order_id,
        delivery_status="Assigned" if vehicle else "Pending",
    )
    db.add(cargo)
    db.flush()

    if vehicle is not None:
        recompute_vehicle_cargo_weight(db, vehicle)

    return cargo


def update_delivery_status_tx(
    db: Session,
    delivery: Delivery,
    new_status: str,
    user_id: Optional[int] = None,
    delivered_tons: Optional[float] = None,
    customer_confirmed: Optional[bool] = None,
    notes: Optional[str] = None,
    delay_reason: Optional[str] = None,
) -> Delivery:
    """Transition delivery status safely, preventing double delivery and updating vehicle cargo weight."""
    valid_statuses = {
        "Pending", "Assigned", "Loading", "In Transit",
        "Arrived", "Delivered", "Delayed", "Reassigned", "Cancelled",
    }
    if new_status not in valid_statuses:
        raise HTTPException(status_code=400, detail=f"Invalid delivery status: {new_status}")

    if delivery.status == "Delivered" and new_status == "Delivered":
        raise HTTPException(status_code=400, detail="Goods already delivered. Cannot deliver twice.")

    prev_status = delivery.status
    delivery.status = new_status
    if delay_reason is not None:
        delivery.delay_reason = delay_reason
    if customer_confirmed is not None:
        delivery.customer_confirmed = customer_confirmed
    if notes is not None:
        delivery.confirmation_notes = notes

    if new_status == "Delivered":
        delivery.delivered_tons = round(delivered_tons if delivered_tons is not None else delivery.quantity_tons, 3)
        delivery.actual_delivery_time = utcnow()
        delivery.customer_confirmed = True if customer_confirmed is None else customer_confirmed
        if delivery.cargo:
            delivery.cargo.delivery_status = "Delivered"
        if delivery.order_id:
            order = db.query(Order).filter(Order.id == delivery.order_id).first()
            if order:
                order.status = "Delivered"
    elif delivery.cargo and new_status in {"Assigned", "Loading", "In Transit", "Arrived", "Delayed", "Reassigned", "Cancelled"}:
        delivery.cargo.delivery_status = new_status

    db.flush()
    if delivery.vehicle:
        recompute_vehicle_cargo_weight(db, delivery.vehicle)
        # If no more active deliveries on this truck, mark it Available
        if new_status == "Delivered" and delivery.vehicle.status not in {"Breakdown", "Under Maintenance"}:
            remaining = (
                db.query(Delivery)
                .filter(
                    Delivery.vehicle_id == delivery.vehicle.id,
                    Delivery.status.in_(["Assigned", "Loading", "In Transit", "Arrived", "Delayed", "Reassigned"]),
                )
                .count()
            )
            if remaining == 0:
                delivery.vehicle.status = "Available"
                delivery.vehicle.speed_kmh = 0.0
                delivery.vehicle.current_destination = None

    hist = DeliveryHistory(
        delivery_id=delivery.id,
        previous_status=prev_status,
        new_status=new_status,
        vehicle_id=delivery.vehicle_id,
        changed_by_user_id=user_id,
        notes=notes or delay_reason,
    )
    db.add(hist)
    db.flush()
    return delivery
