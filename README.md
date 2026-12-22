# Smart Multi-Depot Vehicle Routing and Dynamic Fleet Recovery Optimization System (FleetOpt)

An intelligent logistics and fleet management platform based on the **Multi-Depot Capacitated Vehicle Routing Problem (MD-CVRP)**, inspired by the **IFAC MIM 2025 Data Challenge**, extended with **real-time fleet monitoring, cargo inventory tracking, emergency vehicle breakdown recovery, capacity-aware cargo redistribution, and dynamic route re-optimization**.

---

## 1. Architecture & Technology Stack

- **Frontend** (`frontend/`): React 18, Vite, Tailwind CSS (dark logistics theme), Leaflet.js + OpenStreetMap (Carto Dark), Recharts, Lucide icons.
- **Backend** (`backend/`): Python, FastAPI, SQLAlchemy ORM, REST APIs, authenticated WebSockets (`/ws/fleet`), bcrypt password hashing, JWT RBAC.
- **Optimization Engine** (`optimization/`): Standalone modular Python engine supporting:
  - Primary **Google OR-Tools** CVRP solver (automatically activated when `ortools` is installed)
  - Built-in **Hybrid Nearest-Neighbor + 2-Opt + Inter-Route Relocate** solver fallback
  - **OSRM** road-network distance/duration matrices & polylines, with **local road-graph A\* / Dijkstra** shortest-path fallback
  - Multi-criteria emergency replacement vehicle ranking (capacity, compatibility, road distance, ETA, operational status)
  - Capacity-aware & compatibility-aware single- and multi-truck cargo redistribution planner
  - Dynamic post-transfer route re-optimization preserving completed deliveries
- **Database**: PostgreSQL + PostGIS schema ([`database/postgis_schema.sql`](database/postgis_schema.sql)) with 20 normalized tables, `GEOGRAPHY(POINT, 4326)` columns, GIST spatial indexes, and check constraints. Automatically falls back to **SQLite** (`sqlite:///./fleetopt.db`) for zero-config local development.
- **Deployment**: Docker Compose ([`docker-compose.yml`](docker-compose.yml)) with PostGIS 16, FastAPI backend, and Nginx-served React frontend.

---

## 2. Project Structure

```text
p:\Truck\
├── database/
│   └── postgis_schema.sql        # 20-table PostgreSQL + PostGIS schema
├── optimization/                 # Standalone optimization engine
│   ├── constraints.py            # Compatibility matrix, capacity & inventory rules
│   ├── distance_matrix.py        # OSRM HTTP API + A* / Dijkstra road-graph fallback
│   ├── depot_assignment.py       # Multi-depot order allocation
│   ├── vehicle_assignment.py     # Vehicle suitability ranking
│   ├── route_optimizer.py        # OR-Tools primary + NN/2-opt/relocate CVRP solver
│   ├── md_cvrp.py                # MD-CVRP orchestrator
│   ├── emergency_recovery.py     # Replacement truck identification & scoring
│   ├── cargo_redistribution.py   # Single/multi-truck split cargo transfer planner
│   └── dynamic_optimizer.py      # Post-transfer dynamic route re-optimization
├── backend/
│   ├── app/
│   │   ├── main.py               # FastAPI app, lifespan seed, routers, WebSocket
│   │   ├── config.py             # Environment configuration
│   │   ├── database.py           # SQLAlchemy engine (PostgreSQL or SQLite fallback)
│   │   ├── models.py             # 20 ORM models
│   │   ├── schemas.py            # Pydantic validation schemas
│   │   ├── auth.py               # bcrypt + JWT + RBAC dependencies
│   │   ├── ws_manager.py         # Authenticated WebSocket broadcast manager
│   │   ├── simulator.py          # Background simulated GPS movement engine
│   │   ├── seed.py               # 3 depots, 10 trucks, 5 drivers, 20 customers
│   │   ├── services/             # Fleet, emergency recovery & analytics services
│   │   └── routers/              # 14 modular REST API routers
│   ├── tests/test_system.py      # Automated test suite
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/                     # React + Vite + Tailwind + Leaflet + Recharts
├── docker-compose.yml
└── .env.example
```

---

## 3. Quick Start (Local Development)

### Backend Setup

```powershell
cd p:\Truck\backend
pip install -r requirements.txt
# Note: psycopg2-binary, geoalchemy2, ortools are optional for local SQLite mode.
uvicorn app.main:app --reload --port 8000
```

- API base URL: `http://localhost:8000`
- Interactive Swagger docs: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/api/health`

On first startup, the backend automatically creates the database schema and seeds:
- **3 Distribution Depots**: Vijayawada Central Hub (`DEP-VJA`), Guntur Logistics Park (`DEP-GNT`), Eluru Industrial Depot (`DEP-ELR`)
- **10 Trucks** (including `AP39TA5699`, `AP39TP6580`, `AP31AB1234`, `AP39TC4567`, plus maintenance truck `AP07TX8820`)
- **5 Drivers**
- **20 Customer Locations** across the Vijayawada–Guntur–Eluru corridor
- **6 Goods Categories** with strict vehicle-cargo compatibility rules
- **8 Pending Orders** queued for MD-CVRP route optimization

### Frontend Setup

```powershell
cd p:\Truck\frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## 4. Docker Compose Setup (PostgreSQL + PostGIS)

```powershell
copy .env.example .env
docker compose up --build
```

- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:8000`
- PostGIS DB: `localhost:5432`

---

## 5. Demo Accounts (Role-Based Access Control)

| Role | Email | Password | Capabilities |
|---|---|---|---|
| **Administrator** | `admin@fleetopt.local` | `admin123` | Full control over depots, fleet, cargo, optimization, recovery, analytics |
| **Logistics Manager** | `manager@fleetopt.local` | `manager123` | Daily operations, optimization, breakdown recovery, transfer approval |
| **Driver** | `driver@fleetopt.local` | `driver123` | Mobile portal for assigned truck (`AP39TA5699`), delivery updates, GPS share, breakdown reporting |

---

## 6. Emergency Breakdown Demonstration Scenario

1. Sign in as **Administrator** or **Logistics Manager**.
2. Click **"Simulate Truck Breakdown"** in the top navigation bar (or inside **Emergency Recovery**).
3. Truck **AP39TA5699** stops immediately and switches to `Breakdown` status with **18.0 tons** undelivered cargo (10t TMT Steel Rods, 5t Cement, 3t Industrial Machinery). Cargo is **NOT** auto-transferred.
4. Review the **Nearest Suitable Replacement Vehicles** table:
   - `AP39TP6580` (~3 km, 10t free) — insufficient for full load.
   - **`AP31AB1234`** (~5 km, 25t free, compatible with all 3 goods) — ranked **#1 Best Full Replacement**.
   - `AP07TX8820` (`Under Maintenance`) — strictly excluded.
5. Click **"Propose Cargo Redistribution"**, inspect/edit receiving vehicles and live capacity impact, then click **"Confirm Physical Cargo Transfer"** to commit atomically with full audit history.
6. Click **"Recalculate Recovery Routes"** to compute updated optimal routes visiting the breakdown transfer site and all remaining pending customer stops, displaying additional distance and estimated cost.
7. Click **"Reset Simulation"** anytime to restore the clean initial scenario.

---

## 7. Automated Tests

```powershell
python -m pytest p:\Truck\backend\tests\test_system.py -v
```

Tests verify Dijkstra/A\* equivalence, vehicle-cargo compatibility & capacity checks, replacement suitability ranking, multi-truck cargo conservation, RBAC enforcement, full breakdown → confirm → re-optimize workflow, analytics CSV export, and MD-CVRP optimization with zero capacity violations.

---

## 8. Key API Endpoints

- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- **Dashboard**: `GET /api/dashboard/summary`, `GET /api/dashboard/search?q=...`
- **Depots**: `GET/POST /api/depots`, `PUT/DELETE /api/depots/{id}`, `POST /api/depots/{id}/inventory`
- **Vehicles**: `GET/POST /api/vehicles`, `GET/PUT/DELETE /api/vehicles/{id}`, `GET /api/vehicles/{id}/cargo`
- **Drivers**: `GET/POST /api/drivers`, `PUT /api/drivers/{id}`
- **Cargo & Goods**: `GET/POST /api/cargo/goods`, `GET/POST /api/cargo`, `GET /api/cargo/transfers`
- **Customers & Orders**: `GET/POST /api/customers`, `PUT /api/customers/{id}`, `POST /api/customers/orders`, `GET /api/customers/orders/list`
- **Optimization**: `GET /api/optimization/info`, `POST /api/optimization/run`, `GET /api/optimization/runs`, `GET /api/optimization/{id}`, `GET /api/optimization/{id}/routes`
- **Tracking & Simulation**: `GET /api/tracking/vehicles`, `POST /api/tracking/location`, `GET /api/tracking/vehicles/{id}/history`, `GET /api/simulation/status`, `PUT /api/simulation/config`, `POST /api/simulation/step`, `POST /api/simulation/reset`
- **Emergency Recovery**: `GET /api/emergency/breakdowns`, `POST /api/emergency/breakdown`, `GET /api/emergency/candidates/{vehicle_id}`, `POST /api/emergency/redistribute`, `POST /api/emergency/confirm-transfer`, `POST /api/emergency/reoptimize`
- **Deliveries**: `GET /api/deliveries`, `PUT /api/deliveries/{id}/status`, `GET /api/deliveries/{id}/history`
- **Analytics**: `GET /api/analytics`, `GET /api/analytics/export/csv`
- **WebSocket**: `WS /ws/fleet?token=<JWT>`

---

## 9. Important Notes & Honesty Disclosures

- **GPS Mode**: Initial development uses **simulated GPS** (`simulator.py`). Real smartphone or IoT GPS feeds can be plugged directly into `POST /api/tracking/location` (`source: "driver_app"` or `"iot_tracker"`).
- **Cost & Fuel Estimates**: Fuel, transportation cost, cost-per-km, and optimization savings are estimated from route distances and configurable parameters (`FUEL_PRICE_PER_LITER`, `DRIVER_COST_PER_KM`, `MAINTENANCE_COST_PER_KM`).
- **OR-Tools & OSRM**: Automatically used when `ortools` is installed and `ENABLE_OSRM=true` with reachable OSRM endpoint; otherwise the system runs seamlessly with its built-in Hybrid NN + 2-Opt/Relocate solver and local road-graph A\* shortest-path engine.
