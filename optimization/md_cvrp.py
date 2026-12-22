"""Multi-Depot Capacitated Vehicle Routing Problem (MD-CVRP) Orchestrator."""

from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple

from .constraints import is_vehicle_compatible_with_goods, validate_depot_inventory
from .depot_assignment import assign_customers_to_depots
from .distance_matrix import DistanceMatrixService
from .route_optimizer import get_available_solver_name, solve_depot_cvrp
from .vehicle_assignment import rank_vehicles_for_depot


def _compute_unoptimized_baseline_km(
    orders: Sequence[Dict],
    depots_by_id: Dict[int, Dict],
    distance_service: DistanceMatrixService,
    return_to_depot: bool,
) -> float:
    """
    Estimate naive point-to-point unoptimized distance (1 direct trip per customer order)
    for benchmarking distance saved through route consolidation and optimization.
    """
    total = 0.0
    for o in orders:
        dep_id = o.get("assigned_depot_id")
        if dep_id not in depots_by_id:
            continue
        dep = depots_by_id[dep_id]
        p_dep = (float(dep["latitude"]), float(dep["longitude"]))
        p_cust = (float(o["latitude"]), float(o["longitude"]))
        d_km, _, _ = distance_service.pair_distance_km(p_dep, p_cust)
        total += d_km * (2.0 if return_to_depot else 1.0)
    return round(total, 3)


def solve_md_cvrp(
    depots: Sequence[Dict],
    vehicles: Sequence[Dict],
    orders: Sequence[Dict],
    inventory_by_depot_goods: Dict[Tuple[int, int], float],
    distance_service: Optional[DistanceMatrixService] = None,
    return_to_depot: bool = True,
    objective: str = "min_distance",
    fuel_price_per_liter: float = 96.0,
    driver_cost_per_km: float = 6.0,
    maintenance_cost_per_km: float = 4.5,
) -> Dict:
    """
    Solve the complete Multi-Depot Capacitated Vehicle Routing Problem.

    Returns a structured dictionary with:
    - status: "optimal" | "feasible" | "partial" | "infeasible"
    - solver_used, distance_source
    - routes: list of optimized depot-vehicle route plans with stop sequences & polylines
    - total_distance_km, baseline_distance_km, distance_saved_km
    - estimated_duration_min, estimated_cost, vehicles_used, avg_utilization_pct
    - infeasibility_reasons: human-readable constraint violations if any orders cannot be served
    """
    ds = distance_service or DistanceMatrixService(enable_osrm=False)
    depots_by_id = {int(d["id"]): d for d in depots}

    if not orders:
        return {
            "status": "infeasible",
            "solver_used": get_available_solver_name(),
            "distance_source": "none",
            "objective": objective,
            "routes": [],
            "unassigned_orders": [],
            "total_distance_km": 0.0,
            "baseline_distance_km": 0.0,
            "distance_saved_km": 0.0,
            "estimated_duration_min": 0.0,
            "estimated_cost": 0.0,
            "vehicles_used": 0,
            "avg_utilization_pct": 0.0,
            "infeasibility_reasons": ["No pending delivery orders available to optimize."],
        }

    inv_ok, inv_reasons = validate_depot_inventory(depots, inventory_by_depot_goods, orders)
    infeasibility_reasons: List[str] = list(inv_reasons) if not inv_ok else []

    depot_assignments, assign_reasons = assign_customers_to_depots(
        depots, vehicles, orders, inventory_by_depot_goods
    )
    infeasibility_reasons.extend(assign_reasons)

    all_routes: List[Dict] = []
    unassigned_orders: List[Dict] = []
    distance_sources = set()
    solver_used = get_available_solver_name()

    total_distance_km = 0.0
    total_duration_min = 0.0
    total_cost = 0.0
    utilizations: List[float] = []
    assigned_orders_flat: List[Dict] = []

    for depot_id, dep_orders in depot_assignments.items():
        if not dep_orders:
            continue
        assigned_orders_flat.extend(dep_orders)
        depot = depots_by_id[depot_id]
        ranked_vehicles = rank_vehicles_for_depot(vehicles, depot_id, dep_orders, objective)

        if not ranked_vehicles:
            infeasibility_reasons.append(
                f"Depot {depot['name']} has no available/assignable vehicles for {len(dep_orders)} assigned orders."
            )
            unassigned_orders.extend(dep_orders)
            continue

        # Node 0 = depot, nodes 1..k = dep_orders
        points: List[Tuple[float, float]] = [(float(depot["latitude"]), float(depot["longitude"]))]
        for o in dep_orders:
            points.append((float(o["latitude"]), float(o["longitude"])))

        dist_mat, dur_mat, src = ds.compute_matrix(points)
        distance_sources.add(src)

        solved_routes, unassigned_indices, used_solver = solve_depot_cvrp(
            dep_orders, ranked_vehicles, dist_mat, return_to_depot=return_to_depot, objective=objective
        )
        solver_used = used_solver

        for u_idx in unassigned_indices:
            u_order = dep_orders[u_idx - 1]
            unassigned_orders.append(u_order)
            compat_exists = any(
                is_vehicle_compatible_with_goods(
                    v["vehicle_type"],
                    u_order.get("goods_category", "General Freight"),
                    u_order.get("compatible_vehicle_types"),
                )
                for v in ranked_vehicles
            )
            if not compat_exists:
                infeasibility_reasons.append(
                    f"Order {u_order.get('order_code')} ({u_order.get('goods_name')}, {u_order['weight_tons']:.1f}t): "
                    f"no compatible vehicle type at {depot['name']}."
                )
            else:
                max_cap = max((float(v["max_capacity_tons"]) for v in ranked_vehicles), default=0.0)
                infeasibility_reasons.append(
                    f"Order {u_order.get('order_code')} ({u_order['weight_tons']:.1f}t): "
                    f"insufficient remaining capacity at {depot['name']} (max single truck: {max_cap:.1f}t)."
                )

        for v_idx, node_seq in solved_routes:
            vehicle = ranked_vehicles[v_idx]
            waypoints: List[Tuple[float, float]] = [points[0]] + [points[n] for n in node_seq]
            if return_to_depot:
                waypoints.append(points[0])

            route_km, route_min, polyline, poly_src = ds.compute_route_geometry(waypoints)
            distance_sources.add(poly_src)

            load_tons = round(sum(float(dep_orders[n - 1]["weight_tons"]) for n in node_seq), 3)
            pre_existing = float(vehicle.get("current_cargo_tons", 0.0))
            max_cap = float(vehicle["max_capacity_tons"])
            total_load_after = round(pre_existing + load_tons, 3)
            rem_cap = round(max(0.0, max_cap - total_load_after), 3)
            util_pct = round((total_load_after / max_cap) * 100.0, 2) if max_cap > 0 else 0.0
            utilizations.append(util_pct)

            eff = max(float(vehicle.get("fuel_efficiency_km_per_l", 4.0)), 1.0)
            fuel_cost = (route_km / eff) * fuel_price_per_liter
            route_cost = round(fuel_cost + route_km * (driver_cost_per_km + maintenance_cost_per_km), 2)

            # Build stop list
            stops: List[Dict] = [
                {
                    "stop_sequence": 0,
                    "stop_type": "depot_start",
                    "depot_id": depot_id,
                    "customer_id": None,
                    "order_id": None,
                    "label": f"{depot['name']} (Start)",
                    "latitude": float(depot["latitude"]),
                    "longitude": float(depot["longitude"]),
                    "planned_load_tons": load_tons,
                    "distance_from_prev_km": 0.0,
                    "eta_minutes": 0.0,
                }
            ]
            cum_min = 0.0
            prev_node = 0
            for seq_num, node_idx in enumerate(node_seq, start=1):
                o = dep_orders[node_idx - 1]
                leg_km = round(dist_mat[prev_node][node_idx], 3)
                leg_min = round(dur_mat[prev_node][node_idx], 2)
                cum_min += leg_min + 12.0  # 12 min average unloading service time
                stops.append(
                    {
                        "stop_sequence": seq_num,
                        "stop_type": "customer",
                        "depot_id": None,
                        "customer_id": int(o["customer_id"]),
                        "order_id": o.get("order_id"),
                        "label": o.get("customer_name", f"Customer #{o['customer_id']}"),
                        "latitude": float(o["latitude"]),
                        "longitude": float(o["longitude"]),
                        "planned_load_tons": float(o["weight_tons"]),
                        "distance_from_prev_km": leg_km,
                        "eta_minutes": round(cum_min, 1),
                    }
                )
                prev_node = node_idx

            if return_to_depot:
                leg_km = round(dist_mat[prev_node][0], 3)
                leg_min = round(dur_mat[prev_node][0], 2)
                cum_min += leg_min
                stops.append(
                    {
                        "stop_sequence": len(stops),
                        "stop_type": "depot_end",
                        "depot_id": depot_id,
                        "customer_id": None,
                        "order_id": None,
                        "label": f"{depot['name']} (Return)",
                        "latitude": float(depot["latitude"]),
                        "longitude": float(depot["longitude"]),
                        "planned_load_tons": 0.0,
                        "distance_from_prev_km": leg_km,
                        "eta_minutes": round(cum_min, 1),
                    }
                )

            all_routes.append(
                {
                    "depot_id": depot_id,
                    "depot_name": depot["name"],
                    "vehicle_id": int(vehicle["id"]),
                    "registration_number": vehicle["registration_number"],
                    "vehicle_type": vehicle["vehicle_type"],
                    "max_capacity_tons": max_cap,
                    "total_load_tons": load_tons,
                    "remaining_capacity_tons": rem_cap,
                    "utilization_pct": util_pct,
                    "total_distance_km": route_km,
                    "estimated_duration_min": route_min,
                    "estimated_cost": route_cost,
                    "order_ids": [o.get("order_id") for o in (dep_orders[n - 1] for n in node_seq)],
                    "stops": stops,
                    "polyline": polyline,
                }
            )
            total_distance_km += route_km
            total_duration_min += route_min
            total_cost += route_cost

    baseline_km = _compute_unoptimized_baseline_km(
        assigned_orders_flat or orders, depots_by_id, ds, return_to_depot
    )
    distance_saved_km = round(max(0.0, baseline_km - total_distance_km), 3)

    if not all_routes:
        status = "infeasible"
    elif unassigned_orders or infeasibility_reasons:
        status = "partial"
    else:
        status = "optimal"

    return {
        "status": status,
        "solver_used": solver_used,
        "distance_source": ", ".join(sorted(distance_sources)) if distance_sources else "none",
        "objective": objective,
        "return_to_depot": return_to_depot,
        "routes": all_routes,
        "unassigned_orders": unassigned_orders,
        "total_distance_km": round(total_distance_km, 3),
        "baseline_distance_km": baseline_km,
        "distance_saved_km": distance_saved_km,
        "estimated_duration_min": round(total_duration_min, 2),
        "estimated_cost": round(total_cost, 2),
        "vehicles_used": len(all_routes),
        "avg_utilization_pct": round(sum(utilizations) / len(utilizations), 2) if utilizations else 0.0,
        "infeasibility_reasons": infeasibility_reasons,
    }
