"""Customer management & order endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Customer, Delivery, Goods, Order, User
from ..schemas import CustomerCreate, CustomerUpdate, OrderCreate
from ..services.fleet_service import gen_code

router = APIRouter(prefix="/api/customers", tags=["Customers"])


def _serialize_customer(db: Session, c: Customer) -> dict:
    pending_orders = (
        db.query(Order)
        .filter(Order.customer_id == c.id, Order.status.in_(["Pending", "Planned", "Assigned", "In Transit"]))
        .all()
    )
    active_deliveries = (
        db.query(Delivery)
        .filter(Delivery.customer_id == c.id, Delivery.status != "Cancelled")
        .count()
    )
    return {
        "id": c.id,
        "code": c.code,
        "name": c.name,
        "business_name": c.business_name,
        "contact_phone": c.contact_phone,
        "contact_email": c.contact_email,
        "address": c.address,
        "latitude": c.latitude,
        "longitude": c.longitude,
        "priority": c.priority,
        "status": c.status,
        "pending_demand_tons": round(sum(o.requested_qty_tons for o in pending_orders), 2),
        "pending_orders_count": len(pending_orders),
        "total_deliveries": active_deliveries,
    }


@router.get("")
def list_customers(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    role_name = current_user.role.name if current_user.role else "Customer"
    if role_name == "Customer":
        if not current_user.customer_id:
            return []
        c = db.query(Customer).filter(Customer.id == current_user.customer_id).first()
        return [_serialize_customer(db, c)] if c else []
    customers = db.query(Customer).order_by(Customer.id.asc()).all()
    return [_serialize_customer(db, c) for c in customers]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    if db.query(Customer).filter(Customer.code == payload.code).first():
        raise HTTPException(status_code=400, detail="Customer code already exists.")
    c = Customer(**payload.model_dump())
    db.add(c)
    db.commit()
    db.refresh(c)
    return _serialize_customer(db, c)


@router.put("/{customer_id}")
def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("Administrator", "Logistics Manager")),
):
    c = db.query(Customer).filter(Customer.id == customer_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Customer not found.")
    for k, val in payload.model_dump(exclude_unset=True).items():
        setattr(c, k, val)
    db.commit()
    db.refresh(c)
    return _serialize_customer(db, c)


@router.post("/orders", status_code=status.HTTP_201_CREATED)
def create_order(
    payload: OrderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    role_name = current_user.role.name if current_user.role else "Customer"
    if role_name == "Customer":
        if not current_user.customer_id:
            raise HTTPException(status_code=400, detail="No customer profile linked to your account.")
        target_customer_id = current_user.customer_id
    elif role_name in {"Administrator", "Logistics Manager", "Depot Manager"}:
        target_customer_id = payload.customer_id
    else:
        raise HTTPException(status_code=403, detail="Drivers cannot create customer orders.")

    if not db.query(Customer).filter(Customer.id == target_customer_id).first():
        raise HTTPException(status_code=404, detail="Customer not found.")
    if not db.query(Goods).filter(Goods.id == payload.goods_id).first():
        raise HTTPException(status_code=404, detail="Goods item not found.")
    order = Order(
        order_code=gen_code("ORD"),
        customer_id=target_customer_id,
        goods_id=payload.goods_id,
        requested_qty_tons=payload.requested_qty_tons,
        priority=payload.priority,
        assigned_depot_id=payload.assigned_depot_id if role_name != "Customer" else None,
        status="Pending",
        notes=payload.notes,
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return {
        "id": order.id,
        "order_code": order.order_code,
        "customer_id": order.customer_id,
        "goods_id": order.goods_id,
        "requested_qty_tons": order.requested_qty_tons,
        "priority": order.priority,
        "status": order.status,
    }


@router.get("/orders/list")
def list_orders(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    role_name = current_user.role.name if current_user.role else "Customer"
    q = db.query(Order)
    if role_name == "Customer":
        if not current_user.customer_id:
            return []
        q = q.filter(Order.customer_id == current_user.customer_id)
    orders = q.order_by(Order.created_at.desc()).all()
    return [
        {
            "id": o.id,
            "order_code": o.order_code,
            "customer_id": o.customer_id,
            "customer_name": o.customer.business_name if o.customer else None,
            "goods_id": o.goods_id,
            "goods_name": o.goods.name if o.goods else None,
            "goods_category": o.goods.category if o.goods else None,
            "requested_qty_tons": round(o.requested_qty_tons, 2),
            "priority": o.priority,
            "assigned_depot_id": o.assigned_depot_id,
            "depot_name": o.depot.name if o.depot else None,
            "status": o.status,
            "notes": o.notes,
        }
        for o in orders
    ]
