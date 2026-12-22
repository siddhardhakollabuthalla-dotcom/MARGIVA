"""Depot assignment stage for Multi-Depot Capacitated VRP."""

from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple

from .constraints import ASSIGNABLE_VEHICLE_STATUSES, is_vehicle_compatible_with_goods
from .distance_matrix import haversine_km


def assign_customers_to_depots(
    depots: Sequence[Dict],
    vehicles: Sequence[Dict],
    orders: Sequence[Dict],
    inventory_by_depot_goods: Dict[Tuple[int, int], float],
) -> Tuple[Dict[int, List[Dict]], List[str]]:
    """
    Assign each customer order to the best active depot considering:
    1. Inventory availability for the requested goods.
    2. Presence of compatible assignable vehicles at the depot.
    3. Proximity between depot and customer.
    4. Balanced loading capacity utilization across depots.

    Returns (depot_id -> list_of_orders, infeasibility_reasons).
    """
    active_depots = [d for d in depots if d.get("operating_status", "Active") == "Active"]
    if not active_depots:
        return {}, ["No active distribution depots found."]

    # Copy mutable inventory view for greedy allocation
    remaining_inv: Dict[Tuple[int, int], float] = dict(inventory_by_depot_goods)
    assigned_load_by_depot: Dict[int, float] = {int(d["id"]): 0.0 for d in active_depots}
    depot_vehicles: Dict[int, List[Dict]] = {int(d["id"]): [] for d in active_depots}

    for v in vehicles:
        dep_id = int(v["assigned_depot_id"])
        if dep_id in depot_vehicles and v.get("status") in ASSIGNABLE_VEHICLE_STATUSES:
            depot_vehicles[dep_id].append(v)

    # Sort orders by priority (Critical -> Low), then heaviest demand first
    priority_rank = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
    sorted_orders = sorted(
        orders,
        key=lambda o: (priority_rank.get(o.get("priority", "Medium"), 2), -float(o["weight_tons"])),
    )

    assignments: Dict[int, List[Dict]] = {int(d["id"]): [] for d in active_depots}
    reasons: List[str] = []

    for order in sorted_orders:
        gid = int(order["goods_id"])
        qty = float(order["weight_tons"])
        cat = order.get("goods_category", "General Freight")
        explicit_compat = order.get("compatible_vehicle_types")
        cust_lat = float(order["latitude"])
        cust_lon = float(order["longitude"])
        preferred_depot: Optional[int] = order.get("preferred_depot_id")

        candidates: List[Tuple[float, int, str]] = []
        rejection_notes: List[str] = []

        for d in active_depots:
            dep_id = int(d["id"])
            inv = remaining_inv.get((dep_id, gid), 0.0)
            if inv + 1e-6 < qty:
                rejection_notes.append(f"{d['name']}: only {inv:.1f}t stock (need {qty:.1f}t)")
                continue

            compat_vehicles = [
                v for v in depot_vehicles[dep_id]
                if is_vehicle_compatible_with_goods(v["vehicle_type"], cat, explicit_compat)
                and (float(v["max_capacity_tons"]) - float(v.get("current_cargo_tons", 0.0))) + 1e-6 >= qty
            ]
            if not compat_vehicles:
                rejection_notes.append(f"{d['name']}: no compatible available vehicle >= {qty:.1f}t")
                continue

            dist_km = haversine_km(float(d["latitude"]), float(d["longitude"]), cust_lat, cust_lon)
            load_cap = max(float(d.get("loading_capacity_tons", 200.0)), 1.0)
            load_penalty = (assigned_load_by_depot[dep_id] / load_cap) * 8.0
            pref_bonus = -5.0 if preferred_depot == dep_id else 0.0
            score = dist_km + load_penalty + pref_bonus
            candidates.append((score, dep_id, d["name"]))

        if not candidates:
            # Fallback: allow depot with stock even if another depot's truck can handle cross-depot transfer
            stock_depots = [
                (
                    haversine_km(float(d["latitude"]), float(d["longitude"]), cust_lat, cust_lon),
                    int(d["id"]),
                    d["name"],
                )
                for d in active_depots
                if remaining_inv.get((int(d["id"]), gid), 0.0) + 1e-6 >= qty
            ]
            if not stock_depots:
                reasons.append(
                    f"Order {order.get('order_code', order.get('customer_name'))} "
                    f"({order.get('goods_name', cat)}, {qty:.1f}t) cannot be assigned: "
                    + ("; ".join(rejection_notes) if rejection_notes else "no depot has sufficient inventory.")
                )
                continue
            stock_depots.sort(key=lambda x: x[0])
            _, chosen_id, _ = stock_depots[0]
        else:
            candidates.sort(key=lambda x: x[0])
            _, chosen_id, _ = candidates[0]

        remaining_inv[(chosen_id, gid)] = max(0.0, remaining_inv.get((chosen_id, gid), 0.0) - qty)
        assigned_load_by_depot[chosen_id] += qty
        enriched = dict(order)
        enriched["assigned_depot_id"] = chosen_id
        assignments[chosen_id].append(enriched)

    return assignments, reasons
