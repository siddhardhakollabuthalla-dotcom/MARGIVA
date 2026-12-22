"""Constraint definitions and validation helpers for MD-CVRP and fleet recovery."""

from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple

VEHICLE_TYPES: List[str] = [
    "Standard truck",
    "Heavy-duty truck",
    "Low-bed trailer",
    "High-bed trailer",
    "Flatbed trailer",
    "Flatbed truck",
    "Container truck",
    "Multi-axle trailer",
    "General freight truck",
    "Other",
]

# Statuses in which a vehicle is eligible for new assignments / optimization
ASSIGNABLE_VEHICLE_STATUSES = {"Available", "Idle", "Assigned"}
EMERGENCY_CANDIDATE_STATUSES = {"Available", "Idle", "Assigned", "In Transit", "Delivering"}
NON_OPERATIONAL_STATUSES = {"Breakdown", "Under Maintenance", "Pending Verification"}

# Priority weights (higher priority receives tighter sequencing bonus)
PRIORITY_WEIGHTS: Dict[str, float] = {
    "Critical": 3.0,
    "High": 2.0,
    "Medium": 1.0,
    "Low": 0.6,
}

# Default vehicle-type compatibility matrix by goods category
DEFAULT_CARGO_COMPATIBILITY: Dict[str, List[str]] = {
    "Steel Rods": ["Flatbed truck", "Flatbed trailer", "High-bed trailer", "Low-bed trailer", "Heavy-duty truck", "Multi-axle trailer"],
    "Cement": ["High-bed trailer", "Flatbed truck", "Flatbed trailer", "General freight truck", "Standard truck", "Heavy-duty truck", "Container truck", "Low-bed trailer"],
    "Industrial Machinery": ["Low-bed trailer", "High-bed trailer", "Flatbed truck", "Flatbed trailer", "Heavy-duty truck", "Multi-axle trailer"],
    "Construction Materials": ["Flatbed truck", "Flatbed trailer", "High-bed trailer", "General freight truck", "Standard truck", "Heavy-duty truck", "Low-bed trailer"],
    "Containers": ["Container truck", "High-bed trailer", "Flatbed truck", "Flatbed trailer", "Multi-axle trailer"],
    "General Freight": ["General freight truck", "Standard truck", "Container truck", "Flatbed truck", "Flatbed trailer", "High-bed trailer", "Heavy-duty truck", "Other"],
}


def get_compatible_vehicle_types(
    category: str,
    explicit_compatible: Optional[Sequence[str]] = None,
) -> List[str]:
    """Return allowed vehicle types for a goods category/item."""
    if explicit_compatible:
        return list(explicit_compatible)
    if category in DEFAULT_CARGO_COMPATIBILITY:
        return list(DEFAULT_CARGO_COMPATIBILITY[category])
    # Case-insensitive fallback
    lower_map = {k.lower(): v for k, v in DEFAULT_CARGO_COMPATIBILITY.items()}
    return list(lower_map.get(category.lower(), VEHICLE_TYPES))


def is_vehicle_compatible_with_goods(
    vehicle_type: str,
    goods_category: str,
    explicit_compatible: Optional[Sequence[str]] = None,
) -> bool:
    """Return True if a truck type can legally and safely carry the goods category."""
    allowed = get_compatible_vehicle_types(goods_category, explicit_compatible)
    return vehicle_type in allowed


def is_vehicle_compatible_with_items(
    vehicle_type: str,
    items: Sequence[Dict],
) -> Tuple[bool, List[str]]:
    """Verify compatibility for every cargo item. Returns (is_ok, incompatible_categories)."""
    incompatible: List[str] = []
    for item in items:
        category = item.get("goods_category") or item.get("category") or "General Freight"
        explicit = item.get("compatible_vehicle_types")
        if not is_vehicle_compatible_with_goods(vehicle_type, category, explicit):
            if category not in incompatible:
                incompatible.append(category)
    return len(incompatible) == 0, incompatible


def check_vehicle_capacity(
    max_capacity_tons: float,
    current_cargo_tons: float,
    additional_load_tons: float,
    tolerance: float = 1e-6,
) -> Tuple[bool, float]:
    """Check if adding a load respects vehicle max capacity. Returns (is_valid, remaining_after)."""
    remaining = max_capacity_tons - (current_cargo_tons + additional_load_tons)
    return remaining >= -tolerance, round(max(remaining, 0.0), 4)


def validate_depot_inventory(
    depots: Sequence[Dict],
    inventory_by_depot_goods: Dict[Tuple[int, int], float],
    orders: Sequence[Dict],
) -> Tuple[bool, List[str]]:
    """Check whether total fleet/depot inventory can satisfy pending demand."""
    reasons: List[str] = []
    active_depot_ids = {d["id"] for d in depots if d.get("operating_status", "Active") == "Active"}
    if not active_depot_ids:
        reasons.append("No active distribution depots are available.")
        return False, reasons

    demand_by_goods: Dict[int, float] = {}
    goods_names: Dict[int, str] = {}
    for order in orders:
        gid = int(order["goods_id"])
        demand_by_goods[gid] = demand_by_goods.get(gid, 0.0) + float(order["weight_tons"])
        goods_names[gid] = order.get("goods_name", f"Goods#{gid}")

    for gid, total_demand in demand_by_goods.items():
        total_available = sum(
            qty
            for (dep_id, g_id), qty in inventory_by_depot_goods.items()
            if dep_id in active_depot_ids and g_id == gid
        )
        if total_available + 1e-6 < total_demand:
            reasons.append(
                f"Insufficient total depot inventory for {goods_names[gid]}: "
                f"required {total_demand:.2f}t, available {total_available:.2f}t across active depots."
            )

    return len(reasons) == 0, reasons
