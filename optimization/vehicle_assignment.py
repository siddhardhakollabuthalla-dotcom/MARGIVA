"""Vehicle selection and ranking helpers for depot routing."""

from __future__ import annotations

from typing import Dict, List, Sequence

from .constraints import ASSIGNABLE_VEHICLE_STATUSES, is_vehicle_compatible_with_goods


def rank_vehicles_for_depot(
    vehicles: Sequence[Dict],
    depot_id: int,
    orders: Sequence[Dict],
    objective: str = "min_distance",
) -> List[Dict]:
    """
    Filter and rank assignable vehicles at a depot.
    Respects maintenance/breakdown exclusions and cargo compatibility.
    """
    eligible = [
        v for v in vehicles
        if int(v["assigned_depot_id"]) == int(depot_id)
        and v.get("status") in ASSIGNABLE_VEHICLE_STATUSES
    ]

    # Prefer vehicles compatible with the highest number of assigned order categories
    def sort_key(v: Dict):
        compat_count = sum(
            1
            for o in orders
            if is_vehicle_compatible_with_goods(
                v["vehicle_type"],
                o.get("goods_category", "General Freight"),
                o.get("compatible_vehicle_types"),
            )
            and float(o["weight_tons"]) <= float(v["max_capacity_tons"]) + 1e-6
        )
        cap = float(v["max_capacity_tons"])
        eff = float(v.get("fuel_efficiency_km_per_l", 4.0))
        if objective == "min_vehicles":
            # Prefer largest trucks first to consolidate loads
            return (-compat_count, -cap, -eff)
        if objective == "min_cost":
            # Prefer fuel-efficient trucks with strong compatibility
            return (-compat_count, -eff, -cap)
        # Default / max_utilization / min_distance: balanced compatibility + capacity
        return (-compat_count, -cap, -eff)

    return sorted(eligible, key=sort_key)
