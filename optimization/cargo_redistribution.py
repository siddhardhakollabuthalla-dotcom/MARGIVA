"""Capacity-aware and compatibility-aware Dynamic Cargo Redistribution Planner."""

from __future__ import annotations

from typing import Dict, List, Sequence, Tuple

from .constraints import is_vehicle_compatible_with_items


def plan_cargo_redistribution(
    broken_vehicle: Dict,
    cargo_items: Sequence[Dict],
    candidates: Sequence[Dict],
) -> Dict:
    """
    Generate a proposed cargo redistribution plan assigning every undelivered cargo item
    (preserving destination ownership) to one or more suitable replacement vehicles.

    Rules enforced:
    - Never exceed a receiving truck's free capacity.
    - Respect vehicle-cargo compatibility for every item.
    - Account for every kilogram of cargo (conservation check).
    - Supports both single-truck full transfer and multi-truck split transfer (even splitting
      an individual heavy cargo record across trucks if no single candidate fits it).
    """
    total_weight = round(sum(float(i["weight_tons"]) for i in cargo_items), 3)
    if not cargo_items:
        return {
            "status": "no_cargo",
            "strategy": "none",
            "total_undelivered_tons": 0.0,
            "total_allocated_tons": 0.0,
            "total_unallocated_tons": 0.0,
            "proposed_transfers": [],
            "vehicle_load_changes": [],
            "unallocated_items": [],
            "warnings": [],
        }

    # Eligible receiving trucks ordered by suitability (prefer single full replacement first)
    eligible = [c for c in candidates if c.get("can_take_partial_load") or c.get("can_take_full_load")]
    remaining_cap: Dict[int, float] = {
        int(c["vehicle_id"]): float(c["free_capacity_tons"]) for c in eligible
    }
    cand_map: Dict[int, Dict] = {int(c["vehicle_id"]): c for c in eligible}

    proposed_transfers: List[Dict] = []
    unallocated_items: List[Dict] = []
    warnings: List[str] = []

    # Fast path: single best truck can carry ALL items compatibly
    single_full = next((c for c in eligible if c.get("can_take_full_load")), None)
    if single_full is not None:
        vid = int(single_full["vehicle_id"])
        for item in cargo_items:
            proposed_transfers.append(
                {
                    "cargo_id": int(item["id"]),
                    "cargo_code": item.get("cargo_code"),
                    "goods_name": item["goods_name"],
                    "goods_category": item["goods_category"],
                    "destination_customer_id": int(item["destination_customer_id"]),
                    "destination_customer_name": item.get("destination_customer_name", f"Customer #{item['destination_customer_id']}"),
                    "from_vehicle_id": int(broken_vehicle["id"]),
                    "from_registration": broken_vehicle["registration_number"],
                    "to_vehicle_id": vid,
                    "to_registration": single_full["registration_number"],
                    "to_vehicle_type": single_full["vehicle_type"],
                    "weight_tons": round(float(item["weight_tons"]), 3),
                    "is_split": False,
                }
            )
            remaining_cap[vid] = round(remaining_cap[vid] - float(item["weight_tons"]), 3)
        strategy = "single_vehicle_full_transfer"
    else:
        # Multi-truck redistribution: heaviest & hardest-to-place items first
        strategy = "multi_vehicle_split_transfer"
        sorted_items = sorted(cargo_items, key=lambda i: -float(i["weight_tons"]))

        for item in sorted_items:
            item_weight = float(item["weight_tons"])
            compat_cands = [
                c
                for c in eligible
                if remaining_cap[int(c["vehicle_id"])] > 0.05
                and is_vehicle_compatible_with_items(c["vehicle_type"], [item])[0]
            ]

            if not compat_cands:
                unallocated_items.append(
                    {
                        "cargo_id": int(item["id"]),
                        "goods_name": item["goods_name"],
                        "weight_tons": round(item_weight, 3),
                        "reason": f"No available compatible truck with free capacity for {item['goods_category']}.",
                    }
                )
                continue

            # Prefer a truck that can hold the whole item without splitting
            whole_fit = [
                c for c in compat_cands if remaining_cap[int(c["vehicle_id"])] + 1e-6 >= item_weight
            ]
            if whole_fit:
                chosen = whole_fit[0]
                vid = int(chosen["vehicle_id"])
                proposed_transfers.append(
                    {
                        "cargo_id": int(item["id"]),
                        "cargo_code": item.get("cargo_code"),
                        "goods_name": item["goods_name"],
                        "goods_category": item["goods_category"],
                        "destination_customer_id": int(item["destination_customer_id"]),
                        "destination_customer_name": item.get("destination_customer_name", f"Customer #{item['destination_customer_id']}"),
                        "from_vehicle_id": int(broken_vehicle["id"]),
                        "from_registration": broken_vehicle["registration_number"],
                        "to_vehicle_id": vid,
                        "to_registration": chosen["registration_number"],
                        "to_vehicle_type": chosen["vehicle_type"],
                        "weight_tons": round(item_weight, 3),
                        "is_split": False,
                    }
                )
                remaining_cap[vid] = round(max(0.0, remaining_cap[vid] - item_weight), 3)
            else:
                # Split item across multiple compatible vehicles
                left = item_weight
                for chosen in compat_cands:
                    if left <= 1e-4:
                        break
                    vid = int(chosen["vehicle_id"])
                    avail = remaining_cap[vid]
                    if avail <= 0.05:
                        continue
                    take = round(min(left, avail), 3)
                    proposed_transfers.append(
                        {
                            "cargo_id": int(item["id"]),
                            "cargo_code": item.get("cargo_code"),
                            "goods_name": item["goods_name"],
                            "goods_category": item["goods_category"],
                            "destination_customer_id": int(item["destination_customer_id"]),
                            "destination_customer_name": item.get("destination_customer_name", f"Customer #{item['destination_customer_id']}"),
                            "from_vehicle_id": int(broken_vehicle["id"]),
                            "from_registration": broken_vehicle["registration_number"],
                            "to_vehicle_id": vid,
                            "to_registration": chosen["registration_number"],
                            "to_vehicle_type": chosen["vehicle_type"],
                            "weight_tons": take,
                            "is_split": True,
                        }
                    )
                    remaining_cap[vid] = round(max(0.0, avail - take), 3)
                    left = round(left - take, 3)

                if left > 0.05:
                    unallocated_items.append(
                        {
                            "cargo_id": int(item["id"]),
                            "goods_name": item["goods_name"],
                            "weight_tons": round(left, 3),
                            "reason": f"Partial allocation only; {left:.2f}t exceeds remaining compatible fleet capacity.",
                        }
                    )
                    warnings.append(
                        f"Cargo '{item['goods_name']}' still has {left:.2f}t unallocated due to fleet capacity limits."
                    )

    total_allocated = round(sum(t["weight_tons"] for t in proposed_transfers), 3)
    total_unallocated = round(max(0.0, total_weight - total_allocated), 3)

    # Summarize per-vehicle capacity impact
    added_by_veh: Dict[int, float] = {}
    for t in proposed_transfers:
        added_by_veh[t["to_vehicle_id"]] = round(
            added_by_veh.get(t["to_vehicle_id"], 0.0) + t["weight_tons"], 3
        )

    vehicle_load_changes: List[Dict] = []
    for vid, added in added_by_veh.items():
        c = cand_map[vid]
        before = float(c["current_cargo_tons"])
        max_cap = float(c["max_capacity_tons"])
        after = round(before + added, 3)
        vehicle_load_changes.append(
            {
                "vehicle_id": vid,
                "registration_number": c["registration_number"],
                "vehicle_type": c["vehicle_type"],
                "distance_km": c["distance_km"],
                "max_capacity_tons": max_cap,
                "load_before_tons": before,
                "transfer_added_tons": added,
                "load_after_tons": after,
                "free_after_tons": round(max(0.0, max_cap - after), 3),
                "utilization_after_pct": round((after / max_cap) * 100.0, 1) if max_cap > 0 else 0.0,
            }
        )

    if unallocated_items:
        status = "partial" if proposed_transfers else "infeasible"
    else:
        status = "proposed"

    return {
        "status": status,
        "strategy": strategy,
        "total_undelivered_tons": total_weight,
        "total_allocated_tons": total_allocated,
        "total_unallocated_tons": total_unallocated,
        "conservation_check_passed": abs((total_allocated + total_unallocated) - total_weight) < 0.05,
        "proposed_transfers": proposed_transfers,
        "vehicle_load_changes": vehicle_load_changes,
        "unallocated_items": unallocated_items,
        "warnings": warnings,
    }


def validate_manual_redistribution(
    transfers: Sequence[Dict],
    cargo_map: Dict[int, Dict],
    vehicle_map: Dict[int, Dict],
) -> Tuple[bool, List[str]]:
    """Validate manager-edited transfer allocations before committing the DB transaction."""
    errors: List[str] = []
    weight_by_cargo: Dict[int, float] = {}
    added_by_vehicle: Dict[int, float] = {}

    for t in transfers:
        cid = int(t["cargo_id"])
        to_vid = int(t["to_vehicle_id"])
        w = float(t["weight_tons"])
        if w <= 0:
            errors.append(f"Transfer weight for cargo #{cid} must be positive.")
            continue
        if cid not in cargo_map:
            errors.append(f"Cargo #{cid} not found.")
            continue
        if to_vid not in vehicle_map:
            errors.append(f"Receiving vehicle #{to_vid} not found.")
            continue

        cargo = cargo_map[cid]
        veh = vehicle_map[to_vid]
        if veh.get("status") in {"Breakdown", "Under Maintenance"}:
            errors.append(
                f"Vehicle {veh['registration_number']} is '{veh['status']}' and cannot receive cargo."
            )
            continue

        ok, incompat = is_vehicle_compatible_with_items(veh["vehicle_type"], [cargo])
        if not ok:
            errors.append(
                f"Vehicle {veh['registration_number']} ({veh['vehicle_type']}) is incompatible with "
                f"{', '.join(incompat)} ({cargo['goods_name']})."
            )

        weight_by_cargo[cid] = weight_by_cargo.get(cid, 0.0) + w
        added_by_vehicle[to_vid] = added_by_vehicle.get(to_vid, 0.0) + w

    for cid, total_xfer in weight_by_cargo.items():
        orig_w = float(cargo_map[cid]["weight_tons"])
        if total_xfer > orig_w + 1e-3:
            errors.append(
                f"Cargo '{cargo_map[cid]['goods_name']}' transfer total ({total_xfer:.2f}t) "
                f"exceeds actual item weight ({orig_w:.2f}t)."
            )

    for vid, added in added_by_vehicle.items():
        veh = vehicle_map[vid]
        after = float(veh["current_cargo_tons"]) + added
        cap = float(veh["max_capacity_tons"])
        if after > cap + 1e-3:
            errors.append(
                f"Vehicle {veh['registration_number']} capacity exceeded: "
                f"{veh['current_cargo_tons']:.2f}t + {added:.2f}t = {after:.2f}t > {cap:.2f}t max."
            )

    return len(errors) == 0, errors
