"""Nearest Suitable Replacement Truck Identification Engine."""

from __future__ import annotations

from typing import Dict, List, Optional, Sequence

from .constraints import (
    EMERGENCY_CANDIDATE_STATUSES,
    NON_OPERATIONAL_STATUSES,
    is_vehicle_compatible_with_items,
)
from .distance_matrix import DistanceMatrixService, haversine_km


def identify_replacement_candidates(
    broken_vehicle: Dict,
    undelivered_items: Sequence[Dict],
    all_vehicles: Sequence[Dict],
    distance_service: Optional[DistanceMatrixService] = None,
    max_candidates: int = 8,
    avg_speed_kmh: float = 48.0,
) -> Dict:
    """
    Evaluate all potentially eligible replacement vehicles around a broken truck.

    IMPORTANT: Does NOT blindly pick the nearest truck. It ranks candidates by:
    - Full compatibility with undelivered cargo items
    - Ability to carry the full remaining load (single-truck recovery bonus)
    - Road distance & ETA from candidate's live GPS to breakdown location
    - Operational status (Available/Idle preferred over currently Delivering/In Transit)
    - Remaining free carrying capacity
    """
    ds = distance_service
    b_lat = float(broken_vehicle["latitude"])
    b_lon = float(broken_vehicle["longitude"])
    b_id = int(broken_vehicle["id"])
    total_required_tons = round(sum(float(i["weight_tons"]) for i in undelivered_items), 3)

    eligible_records: List[Dict] = []
    excluded: List[Dict] = []

    for v in all_vehicles:
        vid = int(v["id"])
        if vid == b_id:
            continue

        status = v.get("status", "Available")
        if status in NON_OPERATIONAL_STATUSES or status not in EMERGENCY_CANDIDATE_STATUSES:
            excluded.append(
                {
                    "vehicle_id": vid,
                    "registration_number": v["registration_number"],
                    "reason": f"Operational status is '{status}' (not eligible for emergency recovery).",
                }
            )
            continue

        free_cap = round(max(0.0, float(v["max_capacity_tons"]) - float(v["current_cargo_tons"])), 3)
        if free_cap <= 0.05:
            excluded.append(
                {
                    "vehicle_id": vid,
                    "registration_number": v["registration_number"],
                    "reason": "No remaining carrying capacity available (0.0t free).",
                }
            )
            continue

        # Check compatibility with ALL items vs AT LEAST ONE item
        full_compat, incompatible_cats = is_vehicle_compatible_with_items(v["vehicle_type"], undelivered_items)
        compatible_item_weight = round(
            sum(
                float(i["weight_tons"])
                for i in undelivered_items
                if is_vehicle_compatible_with_items(v["vehicle_type"], [i])[0]
            ),
            3,
        )
        straight_km = haversine_km(b_lat, b_lon, float(v["latitude"]), float(v["longitude"]))
        can_take_full = full_compat and (free_cap + 1e-6 >= total_required_tons)
        can_take_partial = compatible_item_weight > 0 and free_cap > 0.05
        eligible_records.append(
            {
                "v": v,
                "vid": vid,
                "status": status,
                "free_cap": free_cap,
                "full_compat": full_compat,
                "incompatible_cats": incompatible_cats,
                "compatible_item_weight": compatible_item_weight,
                "straight_km": straight_km,
                "can_take_full": can_take_full,
                "can_take_partial": can_take_partial,
            }
        )

    # Pre-rank in memory and batch-query OSRM /table ONCE for the top candidates
    # instead of firing one sequential HTTP request per truck.
    eligible_records.sort(
        key=lambda r: (
            0 if r["can_take_full"] else (1 if r["can_take_partial"] else 2),
            r["straight_km"],
        )
    )
    osrm_batch = eligible_records[: min(len(eligible_records), 40)]
    batch_origins = [(float(r["v"]["latitude"]), float(r["v"]["longitude"])) for r in osrm_batch]
    if ds is not None and batch_origins:
        batch_km, batch_min, batch_src = ds.compute_distances_to_target(batch_origins, (b_lat, b_lon))
    else:
        batch_km = [round(r["straight_km"] * 1.24, 3) for r in osrm_batch]
        batch_min = [round((km / avg_speed_kmh) * 60.0, 1) for km in batch_km]
        batch_src = "Geodesic Road-Calibrated"

    road_lookup = {
        osrm_batch[i]["vid"]: (batch_km[i], batch_min[i], batch_src)
        for i in range(len(osrm_batch))
    }

    candidates: List[Dict] = []
    for r in eligible_records:
        v = r["v"]
        vid = r["vid"]
        status = r["status"]
        free_cap = r["free_cap"]
        full_compat = r["full_compat"]
        incompatible_cats = r["incompatible_cats"]
        compatible_item_weight = r["compatible_item_weight"]
        straight_km = r["straight_km"]
        can_take_full = r["can_take_full"]
        can_take_partial = r["can_take_partial"]

        if vid in road_lookup and straight_km > 0.05:
            road_km, eta_min, dist_src = road_lookup[vid]
        else:
            road_km = round(straight_km * 1.24, 3)
            eta_min = round((road_km / avg_speed_kmh) * 60.0, 1)
            dist_src = "Geodesic Road-Calibrated"

        coverage_pct = (
            round(min(100.0, (min(free_cap, compatible_item_weight) / total_required_tons) * 100.0), 1)
            if total_required_tons > 0
            else 100.0
        )

        # Weighted suitability score (0-100, higher is better)
        # 1. Capacity coverage (0-38 pts)
        cap_score = 38.0 if can_take_full else (coverage_pct / 100.0) * 28.0
        # 2. Compatibility (0-25 pts)
        compat_score = 25.0 if full_compat else (12.0 if can_take_partial else 0.0)
        # 3. Distance proximity (0-25 pts; decays smoothly over 80 km)
        dist_score = max(0.0, 25.0 * (1.0 - min(road_km, 80.0) / 80.0))
        # 4. Operational readiness bonus (0-12 pts)
        status_bonus_map = {
            "Available": 12.0,
            "Idle": 11.0,
            "Assigned": 7.0,
            "In Transit": 4.0,
            "Delivering": 3.0,
        }
        status_score = status_bonus_map.get(status, 2.0)

        suitability_score = round(cap_score + compat_score + dist_score + status_score, 1)

        recommendation_tag = "Incompatible"
        if can_take_full:
            recommendation_tag = "Best Full Replacement"
        elif can_take_partial and full_compat:
            recommendation_tag = "Partial Support"
        elif can_take_partial:
            recommendation_tag = "Selective Cargo Only"

        candidates.append(
            {
                "vehicle_id": vid,
                "registration_number": v["registration_number"],
                "vehicle_type": v["vehicle_type"],
                "status": status,
                "assigned_depot_id": v.get("assigned_depot_id"),
                "driver_name": v.get("driver_name"),
                "latitude": float(v["latitude"]),
                "longitude": float(v["longitude"]),
                "straight_line_km": round(straight_km, 2),
                "distance_km": round(road_km, 2),
                "eta_minutes": round(eta_min, 1),
                "distance_source": dist_src,
                "max_capacity_tons": float(v["max_capacity_tons"]),
                "current_cargo_tons": float(v["current_cargo_tons"]),
                "free_capacity_tons": free_cap,
                "is_fully_compatible": full_compat,
                "incompatible_categories": incompatible_cats,
                "can_take_full_load": can_take_full,
                "can_take_partial_load": can_take_partial,
                "coverage_pct": coverage_pct,
                "existing_commitments": status in {"Assigned", "In Transit", "Delivering"},
                "suitability_score": suitability_score,
                "recommendation": recommendation_tag,
            }
        )

    # Sort primarily by whether it can take full compatible load, then suitability score, then distance
    candidates.sort(
        key=lambda c: (
            0 if c["can_take_full_load"] else (1 if c["can_take_partial_load"] else 2),
            -c["suitability_score"],
            c["distance_km"],
        )
    )

    top_candidates = candidates[:max_candidates]
    single_feasible = any(c["can_take_full_load"] for c in top_candidates)

    # Determine if combined fleet free capacity covers the required load
    total_compatible_free = sum(
        c["free_capacity_tons"] for c in candidates if c["can_take_partial_load"]
    )
    multi_feasible = (not single_feasible) and (total_compatible_free + 1e-6 >= total_required_tons)

    summary = ""
    if total_required_tons <= 0:
        summary = "No undelivered cargo remains on the broken vehicle."
    elif single_feasible:
        best = top_candidates[0]
        summary = (
            f"Recommended single replacement: {best['registration_number']} "
            f"({best['vehicle_type']}, {best['distance_km']:.1f} km away, "
            f"{best['free_capacity_tons']:.1f}t free capacity, ETA {best['eta_minutes']:.0f} min)."
        )
    elif multi_feasible:
        summary = (
            f"No single truck has {total_required_tons:.1f}t free compatible capacity. "
            f"Multi-truck cargo redistribution across top candidates is recommended."
        )
    else:
        summary = (
            f"Infeasible full recovery: need {total_required_tons:.1f}t compatible capacity, "
            f"but only {total_compatible_free:.1f}t is available across active/idle compatible trucks."
        )

    return {
        "broken_vehicle_id": b_id,
        "broken_registration": broken_vehicle["registration_number"],
        "breakdown_location": {"latitude": b_lat, "longitude": b_lon},
        "total_undelivered_tons": total_required_tons,
        "single_truck_feasible": single_feasible,
        "multi_truck_feasible": multi_feasible,
        "total_compatible_free_tons": round(total_compatible_free, 3),
        "recommended_vehicle_id": top_candidates[0]["vehicle_id"] if single_feasible else None,
        "summary": summary,
        "candidates": top_candidates,
        "excluded_vehicles": excluded,
    }
