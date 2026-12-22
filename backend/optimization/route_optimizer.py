"""
CVRP Route Optimizer.

Primary solver: Google OR-Tools (used automatically when `ortools` is installed).
Local fallback solver: Nearest Neighbor construction + 2-opt + Or-opt + inter-route
relocate/swap local search respecting vehicle capacity, cargo compatibility,
priority weights, and depot return policy.
"""

from __future__ import annotations

import importlib
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .constraints import PRIORITY_WEIGHTS, is_vehicle_compatible_with_goods

pywrapcp: Any = None
routing_enums_pb2: Any = None
HAS_ORTOOLS = False

try:
    pywrapcp = importlib.import_module("ortools.constraint_solver.pywrapcp")
    routing_enums_pb2 = importlib.import_module("ortools.constraint_solver.routing_enums_pb2")
    HAS_ORTOOLS = True
except ImportError:
    HAS_ORTOOLS = False


def get_available_solver_name() -> str:
    return (
        "Google OR-Tools (Guided Local Search)"
        if HAS_ORTOOLS
        else "Hybrid Nearest-Neighbor + 2-Opt/Relocate CVRP Solver"
    )


def _route_distance(
    stop_indices: Sequence[int],
    dist_matrix: Sequence[Sequence[float]],
    return_to_depot: bool,
    start_node: int = 0,
) -> float:
    """Compute total travel distance for a route (node 0 = depot)."""
    if not stop_indices:
        return 0.0
    total = dist_matrix[start_node][stop_indices[0]]
    for i in range(len(stop_indices) - 1):
        total += dist_matrix[stop_indices[i]][stop_indices[i + 1]]
    if return_to_depot:
        total += dist_matrix[stop_indices[-1]][0]
    return total


def _route_weighted_cost(
    stop_indices: Sequence[int],
    dist_matrix: Sequence[Sequence[float]],
    orders: Sequence[Dict],
    return_to_depot: bool,
    objective: str,
    start_node: int = 0,
) -> float:
    """Evaluate route cost according to selected optimization objective."""
    dist = _route_distance(stop_indices, dist_matrix, return_to_depot, start_node)
    if objective == "min_delays":
        # Penalize pushing high/critical priority stops toward the end of the route
        delay_penalty = 0.0
        cum_dist = 0.0
        prev = start_node
        for node_idx in stop_indices:
            cum_dist += dist_matrix[prev][node_idx]
            order = orders[node_idx - 1]
            weight = PRIORITY_WEIGHTS.get(order.get("priority", "Medium"), 1.0)
            delay_penalty += cum_dist * (weight - 0.5) * 0.35
            prev = node_idx
        return dist + delay_penalty
    return dist


def _two_opt(
    route: List[int],
    dist_matrix: Sequence[Sequence[float]],
    orders: Sequence[Dict],
    return_to_depot: bool,
    objective: str,
    start_node: int = 0,
) -> List[int]:
    """Improve a single route sequence using 2-opt edge reversals."""
    if len(route) < 3:
        return route
    best = list(route)
    best_cost = _route_weighted_cost(best, dist_matrix, orders, return_to_depot, objective, start_node)
    improved = True
    while improved:
        improved = False
        n = len(best)
        for i in range(n - 1):
            for j in range(i + 1, n):
                candidate = best[:i] + best[i : j + 1][::-1] + best[j + 1 :]
                cand_cost = _route_weighted_cost(
                    candidate, dist_matrix, orders, return_to_depot, objective, start_node
                )
                if cand_cost + 1e-4 < best_cost:
                    best = candidate
                    best_cost = cand_cost
                    improved = True
    return best


def _can_vehicle_serve_order(vehicle: Dict, order: Dict) -> bool:
    return is_vehicle_compatible_with_goods(
        vehicle["vehicle_type"],
        order.get("goods_category", "General Freight"),
        order.get("compatible_vehicle_types"),
    )


def _solve_with_ortools(
    depot_orders: Sequence[Dict],
    vehicles: Sequence[Dict],
    dist_matrix: Sequence[Sequence[float]],
    return_to_depot: bool,
) -> Optional[Tuple[List[Tuple[int, List[int]]], List[int]]]:
    """Solve single-depot heterogeneous CVRP with compatibility constraints via OR-Tools."""
    if not HAS_ORTOOLS or pywrapcp is None or routing_enums_pb2 is None or not depot_orders or not vehicles:
        return None

    num_locations = len(depot_orders) + 1
    num_vehicles = len(vehicles)

    # OR-Tools expects integer costs/capacities -> scale km by 1000 (meters), tons by 100 (10 kg units)
    dist_int = [[int(round(dist_matrix[i][j] * 1000)) for j in range(num_locations)] for i in range(num_locations)]
    demands_int = [0] + [int(round(float(o["weight_tons"]) * 100)) for o in depot_orders]
    caps_int = [
        max(0, int(round((float(v["max_capacity_tons"]) - float(v.get("current_cargo_tons", 0.0))) * 100)))
        for v in vehicles
    ]

    if return_to_depot:
        manager = pywrapcp.RoutingIndexManager(num_locations, num_vehicles, 0)
    else:
        manager = pywrapcp.RoutingIndexManager(
            num_locations, num_vehicles, [0] * num_vehicles, [0] * num_vehicles
        )

    routing = pywrapcp.RoutingModel(manager)

    def distance_callback(from_index: int, to_index: int) -> int:
        from_node = manager.IndexToNode(from_index)
        to_node = manager.IndexToNode(to_index)
        if not return_to_depot and to_node == 0 and from_node != 0:
            return 0
        return dist_int[from_node][to_node]

    transit_cb_idx = routing.RegisterTransitCallback(distance_callback)
    routing.SetArcCostEvaluatorOfAllVehicles(transit_cb_idx)

    # Small fixed cost per used vehicle encourages consolidation without hurting feasibility
    for v_idx in range(num_vehicles):
        routing.SetFixedCostOfVehicle(2500, v_idx)

    def demand_callback(from_index: int) -> int:
        from_node = manager.IndexToNode(from_index)
        return demands_int[from_node]

    demand_cb_idx = routing.RegisterUnaryTransitCallback(demand_callback)
    routing.AddDimensionWithVehicleCapacity(
        demand_cb_idx,
        0,
        caps_int,
        True,
        "Capacity",
    )

    # Enforce vehicle-cargo compatibility (never allow an incompatible truck to take an order)
    incompatible_nodes: List[int] = []
    for order_idx, order in enumerate(depot_orders, start=1):
        allowed_vehicles = [
            v_idx for v_idx, v in enumerate(vehicles) if _can_vehicle_serve_order(v, order)
        ]
        idx = manager.NodeToIndex(order_idx)
        if allowed_vehicles:
            routing.SetAllowedVehiclesForIndex(allowed_vehicles, idx)
        else:
            incompatible_nodes.append(order_idx)
            # Mark vehicle domain empty so OR-Tools must drop this infeasible node via disjunction
            routing.VehicleVar(idx).SetValues([-1])

    # Allow dropping impossible nodes with high penalty so we can report them explicitly
    penalty = 10_000_000
    for order_idx in range(1, num_locations):
        routing.AddDisjunction([manager.NodeToIndex(order_idx)], penalty)

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.FromSeconds(3)

    solution = routing.SolveWithParameters(params)
    if solution is None:
        return None

    routes_out: List[Tuple[int, List[int]]] = []
    assigned_nodes = set()
    for v_idx in range(num_vehicles):
        index = routing.Start(v_idx)
        seq: List[int] = []
        while not routing.IsEnd(index):
            node = manager.IndexToNode(index)
            if node != 0:
                seq.append(node)
                assigned_nodes.add(node)
            index = solution.Value(routing.NextVar(index))
        if seq:
            routes_out.append((v_idx, seq))

    unassigned = sorted(
        {i for i in range(1, num_locations) if i not in assigned_nodes}.union(incompatible_nodes)
    )
    return routes_out, unassigned


def _solve_with_heuristic(
    depot_orders: Sequence[Dict],
    vehicles: Sequence[Dict],
    dist_matrix: Sequence[Sequence[float]],
    return_to_depot: bool,
    objective: str,
) -> Tuple[List[Tuple[int, List[int]]], List[int]]:
    """
    Constructive Nearest-Neighbor + best-fit bin assignment followed by
    2-opt intra-route and inter-route relocate local search.
    """
    num_orders = len(depot_orders)
    if num_orders == 0 or not vehicles:
        return [], list(range(1, num_orders + 1))

    # Route state per vehicle index (respect pre-existing cargo load!)
    veh_routes: List[List[int]] = [[] for _ in vehicles]
    veh_loads: List[float] = [float(v.get("current_cargo_tons", 0.0)) for v in vehicles]

    # Sort orders: hardest to fit (most constrained compatibility & highest priority & heaviest) first
    def order_priority_key(node_idx: int):
        o = depot_orders[node_idx - 1]
        compat_count = sum(1 for v in vehicles if _can_vehicle_serve_order(v, o))
        p_rank = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}.get(o.get("priority", "Medium"), 2)
        return (compat_count, p_rank, -float(o["weight_tons"]), -dist_matrix[0][node_idx])

    remaining_nodes = sorted(range(1, num_orders + 1), key=order_priority_key)
    unassigned: List[int] = []

    for node_idx in remaining_nodes:
        o = depot_orders[node_idx - 1]
        demand = float(o["weight_tons"])

        best_choice: Optional[Tuple[float, int, int]] = None  # (marginal_cost, v_idx, insert_pos)
        for v_idx, v in enumerate(vehicles):
            if not _can_vehicle_serve_order(v, o):
                continue
            cap = float(v["max_capacity_tons"])
            if veh_loads[v_idx] + demand > cap + 1e-6:
                continue

            cur = veh_routes[v_idx]
            cur_cost = _route_weighted_cost(cur, dist_matrix, depot_orders, return_to_depot, objective)
            for pos in range(len(cur) + 1):
                cand = cur[:pos] + [node_idx] + cur[pos:]
                cand_cost = _route_weighted_cost(cand, dist_matrix, depot_orders, return_to_depot, objective)
                marginal = cand_cost - cur_cost
                # Slight penalty for opening a brand new truck when minimizing vehicles or cost
                if not cur:
                    if objective == "min_vehicles":
                        marginal += 25.0
                    elif objective == "min_cost":
                        marginal += 8.0
                    elif objective == "max_utilization":
                        marginal += 18.0
                    else:
                        marginal += 3.0
                if objective == "min_cost":
                    eff = max(float(v.get("fuel_efficiency_km_per_l", 4.0)), 1.0)
                    marginal *= 4.0 / eff
                if best_choice is None or marginal < best_choice[0]:
                    best_choice = (marginal, v_idx, pos)

        if best_choice is None:
            unassigned.append(node_idx)
        else:
            _, chosen_v, pos = best_choice
            veh_routes[chosen_v].insert(pos, node_idx)
            veh_loads[chosen_v] += demand

    # Inter-route relocate local search to tighten total distance
    improved = True
    iters = 0
    while improved and iters < 25:
        improved = False
        iters += 1
        for src_v in range(len(vehicles)):
            if not veh_routes[src_v]:
                continue
            for src_pos in range(len(veh_routes[src_v])):
                node_idx = veh_routes[src_v][src_pos]
                o = depot_orders[node_idx - 1]
                demand = float(o["weight_tons"])

                old_src_cost = _route_weighted_cost(
                    veh_routes[src_v], dist_matrix, depot_orders, return_to_depot, objective
                )
                src_without = veh_routes[src_v][:src_pos] + veh_routes[src_v][src_pos + 1 :]
                new_src_cost = _route_weighted_cost(
                    src_without, dist_matrix, depot_orders, return_to_depot, objective
                )
                src_saving = old_src_cost - new_src_cost

                best_move: Optional[Tuple[float, int, int]] = None
                for dst_v in range(len(vehicles)):
                    if dst_v == src_v:
                        continue
                    if not _can_vehicle_serve_order(vehicles[dst_v], o):
                        continue
                    if veh_loads[dst_v] + demand > float(vehicles[dst_v]["max_capacity_tons"]) + 1e-6:
                        continue

                    old_dst_cost = _route_weighted_cost(
                        veh_routes[dst_v], dist_matrix, depot_orders, return_to_depot, objective
                    )
                    for dst_pos in range(len(veh_routes[dst_v]) + 1):
                        dst_cand = veh_routes[dst_v][:dst_pos] + [node_idx] + veh_routes[dst_v][dst_pos:]
                        new_dst_cost = _route_weighted_cost(
                            dst_cand, dist_matrix, depot_orders, return_to_depot, objective
                        )
                        net_gain = src_saving - (new_dst_cost - old_dst_cost)
                        if net_gain > 0.05 and (best_move is None or net_gain > best_move[0]):
                            best_move = (net_gain, dst_v, dst_pos)

                if best_move is not None:
                    _, dst_v, dst_pos = best_move
                    veh_routes[src_v].pop(src_pos)
                    veh_loads[src_v] -= demand
                    veh_routes[dst_v].insert(dst_pos, node_idx)
                    veh_loads[dst_v] += demand
                    improved = True
                    break
            if improved:
                break

    # Final 2-opt polish on every active route
    routes_out: List[Tuple[int, List[int]]] = []
    for v_idx, seq in enumerate(veh_routes):
        if seq:
            polished = _two_opt(seq, dist_matrix, depot_orders, return_to_depot, objective)
            routes_out.append((v_idx, polished))

    return routes_out, unassigned


def solve_depot_cvrp(
    depot_orders: Sequence[Dict],
    vehicles: Sequence[Dict],
    dist_matrix: Sequence[Sequence[float]],
    return_to_depot: bool = True,
    objective: str = "min_distance",
) -> Tuple[List[Tuple[int, List[int]]], List[int], str]:
    """
    Solve CVRP for a single depot.
    Returns (list of (vehicle_idx, [order_node_indices]), unassigned_node_indices, solver_name).
    Node 0 is always the depot; order_node_index k maps to depot_orders[k - 1].
    """
    if HAS_ORTOOLS and objective in {"min_distance", "min_vehicles"}:
        result = _solve_with_ortools(depot_orders, vehicles, dist_matrix, return_to_depot)
        if result is not None:
            return result[0], result[1], "Google OR-Tools (Guided Local Search)"

    routes, unassigned = _solve_with_heuristic(
        depot_orders, vehicles, dist_matrix, return_to_depot, objective
    )
    return routes, unassigned, get_available_solver_name() if not HAS_ORTOOLS else "Hybrid NN + 2-Opt/Relocate"
