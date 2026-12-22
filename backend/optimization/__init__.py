"""Optimization Engine for Smart Multi-Depot VRP & Dynamic Fleet Recovery."""

from .constraints import (
    VEHICLE_TYPES,
    DEFAULT_CARGO_COMPATIBILITY,
    is_vehicle_compatible_with_goods,
    is_vehicle_compatible_with_items,
    check_vehicle_capacity,
    validate_depot_inventory,
)
from .distance_matrix import DistanceMatrixService, haversine_km
from .depot_assignment import assign_customers_to_depots
from .vehicle_assignment import rank_vehicles_for_depot
from .route_optimizer import solve_depot_cvrp, get_available_solver_name
from .md_cvrp import solve_md_cvrp
from .emergency_recovery import identify_replacement_candidates
from .cargo_redistribution import plan_cargo_redistribution, validate_manual_redistribution
from .dynamic_optimizer import reoptimize_after_transfer

__all__ = [
    "VEHICLE_TYPES",
    "DEFAULT_CARGO_COMPATIBILITY",
    "is_vehicle_compatible_with_goods",
    "is_vehicle_compatible_with_items",
    "check_vehicle_capacity",
    "validate_depot_inventory",
    "DistanceMatrixService",
    "haversine_km",
    "assign_customers_to_depots",
    "rank_vehicles_for_depot",
    "solve_depot_cvrp",
    "get_available_solver_name",
    "solve_md_cvrp",
    "identify_replacement_candidates",
    "plan_cargo_redistribution",
    "validate_manual_redistribution",
    "reoptimize_after_transfer",
]
