"""Dynamic Route Re-Optimization after Emergency Cargo Redistribution."""

from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple

from .distance_matrix import DistanceMatrixService


def _best_stop_order(
    start_pos: Tuple[float, float],
    stops: Sequence[Dict],
    dist_service: DistanceMatrixService,
    end_depot_pos: Optional[Tuple[float, float]] = None,
) -> Tuple[List[Dict], float, float, List[List[float]], str]:
    """
    Order remaining customer stops from a starting coordinate using Nearest Neighbor
    followed by 2-opt refinement, then compute road geometry and ETA.
    """
    if not stops:
        return [], 0.0, 0.0, [[start_pos[0], start_pos[1]]], "trivial"

    points: List[Tuple[float, float]] = [start_pos] + [
        (float(s["latitude"]), float(s["longitude"])) for s in stops
    ]
    if end_depot_pos is not None:
        points.append(end_depot_pos)
    dist_mat, dur_mat, src = dist_service.compute_matrix(points)

    # Nearest-neighbor initial sequence over customer nodes 1..len(stops)
    unvisited = list(range(1, len(stops) + 1))
    order: List[int] = []
    cur = 0
    while unvisited:
        nxt = min(unvisited, key=lambda idx: dist_mat[cur][idx])
        order.append(nxt)
        unvisited.remove(nxt)
        cur = nxt

    def seq_dist(seq: List[int]) -> float:
        d = dist_mat[0][seq[0]]
        for i in range(len(seq) - 1):
            d += dist_mat[seq[i]][seq[i + 1]]
        if end_depot_pos is not None:
            d += dist_mat[seq[-1]][len(points) - 1]
        return d

    # 2-opt refinement
    if len(order) >= 3:
        best_d = seq_dist(order)
        improved = True
        while improved:
            improved = False
            for i in range(len(order) - 1):
                for j in range(i + 1, len(order)):
                    cand = order[:i] + order[i : j + 1][::-1] + order[j + 1 :]
                    cd = seq_dist(cand)
                    if cd + 1e-4 < best_d:
                        order = cand
                        best_d = cd
                        improved = True

    waypoints: List[Tuple[float, float]] = [start_pos] + [points[idx] for idx in order]
    if end_depot_pos is not None:
        waypoints.append(end_depot_pos)
    total_km, total_min, polyline, poly_src = dist_service.compute_route_geometry(waypoints)

    ordered_stops: List[Dict] = []
    prev = 0
    cum_min = 0.0
    for idx in order:
        s = dict(stops[idx - 1])
        leg_km = round(dist_mat[prev][idx], 3)
        leg_min = round(dur_mat[prev][idx], 2)
        cum_min += leg_min + 10.0
        s["distance_from_prev_km"] = leg_km
        s["eta_minutes"] = round(cum_min, 1)
        ordered_stops.append(s)
        prev = idx

    return ordered_stops, round(total_km, 3), round(total_min, 2), polyline, poly_src or src


def reoptimize_after_transfer(
    breakdown_location: Tuple[float, float],
    affected_vehicles: Sequence[Dict],
    vehicle_pending_stops: Dict[int, List[Dict]],
    depot_locations: Dict[int, Tuple[float, float]],
    distance_service: Optional[DistanceMatrixService] = None,
    return_to_depot: bool = True,
    fuel_price_per_liter: float = 96.0,
    driver_cost_per_km: float = 6.0,
    maintenance_cost_per_km: float = 4.5,
) -> Dict:
    """
    Build updated delivery routes for every receiving replacement vehicle:
    1. Start from the replacement vehicle's current GPS position.
    2. First travel to the breakdown site (transfer pickup stop) to load the transferred cargo.
    3. Visit all remaining pending customer stops (existing commitments + newly transferred goods)
       in an optimal sequence minimizing total additional road distance.
    4. Optionally return to the vehicle's assigned depot.

    Completed deliveries are NEVER included or reassigned.
    """
    ds = distance_service or DistanceMatrixService(enable_osrm=False)
    updated_routes: List[Dict] = []
    total_km = 0.0
    total_min = 0.0
    total_cost = 0.0
    sources = set()

    for v in affected_vehicles:
        vid = int(v["id"])
        dep_id = int(v["assigned_depot_id"])
        v_pos = (float(v["latitude"]), float(v["longitude"]))
        dep_pos = depot_locations.get(dep_id)

        # Deduplicate customer stops by customer_id while summing planned load
        raw_stops = vehicle_pending_stops.get(vid, [])
        merged_by_cust: Dict[int, Dict] = {}
        for s in raw_stops:
            cid = int(s["customer_id"])
            if cid not in merged_by_cust:
                merged_by_cust[cid] = dict(s)
            else:
                merged_by_cust[cid]["planned_load_tons"] = round(
                    float(merged_by_cust[cid]["planned_load_tons"]) + float(s["planned_load_tons"]), 3
                )
        cust_stops = list(merged_by_cust.values())

        # Leg 1: Replacement vehicle -> Breakdown site (transfer pickup)
        leg1_km, leg1_min, leg1_poly, src1 = ds.compute_route_geometry([v_pos, breakdown_location])
        sources.add(src1)

        # Leg 2: Breakdown site -> Optimal order of customer stops -> Depot
        ordered_cust, leg2_km, leg2_min, leg2_poly, src2 = _best_stop_order(
            breakdown_location,
            cust_stops,
            ds,
            end_depot_pos=dep_pos if return_to_depot else None,
        )
        sources.add(src2)

        route_km = round(leg1_km + leg2_km, 3)
        route_min = round(leg1_min + 15.0 + leg2_min, 2)  # 15 min physical cargo transfer
        full_polyline = leg1_poly + (leg2_poly[1:] if len(leg2_poly) > 1 else [])

        stops_out: List[Dict] = [
            {
                "stop_sequence": 0,
                "stop_type": "depot_start",
                "depot_id": dep_id,
                "customer_id": None,
                "label": f"{v['registration_number']} Current Position",
                "latitude": v_pos[0],
                "longitude": v_pos[1],
                "planned_load_tons": float(v["current_cargo_tons"]),
                "distance_from_prev_km": 0.0,
                "eta_minutes": 0.0,
            },
            {
                "stop_sequence": 1,
                "stop_type": "transfer",
                "depot_id": None,
                "customer_id": None,
                "label": "Emergency Cargo Transfer Site",
                "latitude": breakdown_location[0],
                "longitude": breakdown_location[1],
                "planned_load_tons": float(v["current_cargo_tons"]),
                "distance_from_prev_km": round(leg1_km, 3),
                "eta_minutes": round(leg1_min + 15.0, 1),
            },
        ]

        base_eta = leg1_min + 15.0
        for seq_num, s in enumerate(ordered_cust, start=2):
            s_copy = dict(s)
            s_copy["stop_sequence"] = seq_num
            s_copy["stop_type"] = "customer"
            s_copy["eta_minutes"] = round(base_eta + float(s.get("eta_minutes", 0.0)), 1)
            stops_out.append(s_copy)

        if return_to_depot and dep_pos is not None:
            last_pt = (
                (float(ordered_cust[-1]["latitude"]), float(ordered_cust[-1]["longitude"]))
                if ordered_cust
                else breakdown_location
            )
            ret_km, ret_min, _ = ds.pair_distance_km(last_pt, dep_pos)
            stops_out.append(
                {
                    "stop_sequence": len(stops_out),
                    "stop_type": "depot_end",
                    "depot_id": dep_id,
                    "customer_id": None,
                    "label": "Return to Depot",
                    "latitude": dep_pos[0],
                    "longitude": dep_pos[1],
                    "planned_load_tons": 0.0,
                    "distance_from_prev_km": round(ret_km, 3),
                    "eta_minutes": round(route_min, 1),
                }
            )

        eff = max(float(v.get("fuel_efficiency_km_per_l", 4.0)), 1.0)
        fuel_cost = (route_km / eff) * fuel_price_per_liter
        route_cost = round(fuel_cost + route_km * (driver_cost_per_km + maintenance_cost_per_km), 2)
        total_km += route_km
        total_min += route_min
        total_cost += route_cost

        updated_routes.append(
            {
                "vehicle_id": vid,
                "registration_number": v["registration_number"],
                "depot_id": dep_id,
                "total_distance_km": route_km,
                "estimated_duration_min": route_min,
                "estimated_cost": route_cost,
                "total_load_tons": round(float(v["current_cargo_tons"]), 3),
                "remaining_capacity_tons": round(
                    max(0.0, float(v["max_capacity_tons"]) - float(v["current_cargo_tons"])), 3
                ),
                "stops": stops_out,
                "polyline": full_polyline,
            }
        )

    return {
        "distance_source": ", ".join(sorted(sources)) if sources else "none",
        "routes": updated_routes,
        "total_distance_km": round(total_km, 3),
        "estimated_duration_min": round(total_min, 2),
        "estimated_cost": round(total_cost, 2),
    }
