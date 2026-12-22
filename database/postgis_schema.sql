-- =============================================================================
-- Smart Multi-Depot Vehicle Routing & Dynamic Fleet Recovery Optimization System
-- PostgreSQL + PostGIS Production Schema (20 normalized tables)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. roles
CREATE TABLE IF NOT EXISTS roles (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. users
CREATE TABLE IF NOT EXISTS users (
    id              SERIAL PRIMARY KEY,
    email           VARCHAR(255) UNIQUE NOT NULL,
    full_name       VARCHAR(150) NOT NULL,
    password_hash   VARCHAR(255) NOT NULL,
    role_id         INTEGER NOT NULL REFERENCES roles(id),
    phone           VARCHAR(40),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. depots
CREATE TABLE IF NOT EXISTS depots (
    id                  SERIAL PRIMARY KEY,
    code                VARCHAR(30) UNIQUE NOT NULL,
    name                VARCHAR(150) NOT NULL,
    address             TEXT NOT NULL,
    latitude            DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude           DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom                GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED,
    loading_capacity_tons DOUBLE PRECISION NOT NULL CHECK (loading_capacity_tons > 0),
    operating_status    VARCHAR(40) NOT NULL DEFAULT 'Active'
                        CHECK (operating_status IN ('Active', 'Maintenance', 'Inactive')),
    contact_phone       VARCHAR(40),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_depots_geom ON depots USING GIST (geom);

-- 4. drivers
CREATE TABLE IF NOT EXISTS drivers (
    id              SERIAL PRIMARY KEY,
    code            VARCHAR(30) UNIQUE NOT NULL,
    user_id         INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    full_name       VARCHAR(150) NOT NULL,
    phone           VARCHAR(40) NOT NULL,
    license_number  VARCHAR(80) UNIQUE NOT NULL,
    experience_years INTEGER NOT NULL DEFAULT 1 CHECK (experience_years >= 0),
    status          VARCHAR(40) NOT NULL DEFAULT 'Available'
                    CHECK (status IN ('Available', 'On Duty', 'Off Duty', 'Unavailable')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. vehicles
CREATE TABLE IF NOT EXISTS vehicles (
    id                  SERIAL PRIMARY KEY,
    code                VARCHAR(30) UNIQUE NOT NULL,
    registration_number VARCHAR(40) UNIQUE NOT NULL,
    vehicle_type        VARCHAR(60) NOT NULL
                        CHECK (vehicle_type IN (
                            'Low-bed trailer',
                            'High-bed trailer',
                            'Flatbed truck',
                            'Container truck',
                            'General freight truck'
                        )),
    max_capacity_tons   DOUBLE PRECISION NOT NULL CHECK (max_capacity_tons > 0),
    current_cargo_tons  DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (current_cargo_tons >= 0),
    fuel_efficiency_km_per_l DOUBLE PRECISION NOT NULL DEFAULT 4.0 CHECK (fuel_efficiency_km_per_l > 0),
    assigned_driver_id  INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    assigned_depot_id   INTEGER NOT NULL REFERENCES depots(id),
    latitude            DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude           DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom                GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED,
    speed_kmh           DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (speed_kmh >= 0),
    current_destination VARCHAR(255),
    status              VARCHAR(40) NOT NULL DEFAULT 'Available'
                        CHECK (status IN (
                            'Available', 'Assigned', 'Loading', 'In Transit',
                            'Delivering', 'Idle', 'Breakdown', 'Under Maintenance'
                        )),
    last_maintenance_date DATE,
    next_maintenance_date DATE,
    maintenance_notes   TEXT,
    total_distance_km   DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (total_distance_km >= 0),
    is_gps_simulated    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_vehicle_capacity CHECK (current_cargo_tons <= max_capacity_tons + 1e-6)
);
CREATE INDEX IF NOT EXISTS idx_vehicles_geom ON vehicles USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_vehicles_status ON vehicles (status);
CREATE INDEX IF NOT EXISTS idx_vehicles_depot ON vehicles (assigned_depot_id);

-- 6. customers
CREATE TABLE IF NOT EXISTS customers (
    id                  SERIAL PRIMARY KEY,
    code                VARCHAR(30) UNIQUE NOT NULL,
    name                VARCHAR(150) NOT NULL,
    business_name       VARCHAR(200) NOT NULL,
    contact_phone       VARCHAR(40),
    contact_email       VARCHAR(255),
    address             TEXT NOT NULL,
    latitude            DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude           DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom                GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED,
    priority            VARCHAR(20) NOT NULL DEFAULT 'Medium'
                        CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
    status              VARCHAR(40) NOT NULL DEFAULT 'Active'
                        CHECK (status IN ('Active', 'Pending', 'Completed', 'Inactive')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_customers_geom ON customers USING GIST (geom);

-- 7. goods
CREATE TABLE IF NOT EXISTS goods (
    id              SERIAL PRIMARY KEY,
    code            VARCHAR(30) UNIQUE NOT NULL,
    name            VARCHAR(150) NOT NULL,
    category        VARCHAR(80) NOT NULL,
    unit            VARCHAR(30) NOT NULL DEFAULT 'tons',
    unit_weight_tons DOUBLE PRECISION NOT NULL DEFAULT 1.0 CHECK (unit_weight_tons > 0),
    unit_volume_m3  DOUBLE PRECISION NOT NULL DEFAULT 0.5 CHECK (unit_volume_m3 >= 0),
    requires_special_handling BOOLEAN NOT NULL DEFAULT FALSE,
    compatible_vehicle_types JSONB NOT NULL DEFAULT '[]'::jsonb,
    description     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. inventory (depot-level goods stock)
CREATE TABLE IF NOT EXISTS inventory (
    id              SERIAL PRIMARY KEY,
    depot_id        INTEGER NOT NULL REFERENCES depots(id) ON DELETE CASCADE,
    goods_id        INTEGER NOT NULL REFERENCES goods(id) ON DELETE CASCADE,
    quantity_tons   DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (quantity_tons >= 0),
    reserved_tons   DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (reserved_tons >= 0),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (depot_id, goods_id),
    CONSTRAINT chk_inventory_reserved CHECK (reserved_tons <= quantity_tons + 1e-6)
);

-- 9. orders
CREATE TABLE IF NOT EXISTS orders (
    id              SERIAL PRIMARY KEY,
    order_code      VARCHAR(40) UNIQUE NOT NULL,
    customer_id     INTEGER NOT NULL REFERENCES customers(id),
    goods_id        INTEGER NOT NULL REFERENCES goods(id),
    requested_qty_tons DOUBLE PRECISION NOT NULL CHECK (requested_qty_tons > 0),
    priority        VARCHAR(20) NOT NULL DEFAULT 'Medium'
                    CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
    assigned_depot_id INTEGER REFERENCES depots(id),
    status          VARCHAR(40) NOT NULL DEFAULT 'Pending'
                    CHECK (status IN ('Pending', 'Planned', 'Assigned', 'In Transit', 'Delivered', 'Cancelled')),
    requested_date  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. optimization_runs
CREATE TABLE IF NOT EXISTS optimization_runs (
    id                  SERIAL PRIMARY KEY,
    run_code            VARCHAR(40) UNIQUE NOT NULL,
    run_type            VARCHAR(40) NOT NULL DEFAULT 'initial_mdcvrp'
                        CHECK (run_type IN ('initial_mdcvrp', 'dynamic_reoptimization')),
    solver_used         VARCHAR(80) NOT NULL,
    distance_source     VARCHAR(60) NOT NULL,
    objective           VARCHAR(60) NOT NULL DEFAULT 'min_distance',
    status              VARCHAR(40) NOT NULL,
    baseline_distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_distance_km   DOUBLE PRECISION NOT NULL DEFAULT 0,
    distance_saved_km   DOUBLE PRECISION NOT NULL DEFAULT 0,
    estimated_duration_min DOUBLE PRECISION NOT NULL DEFAULT 0,
    estimated_cost      DOUBLE PRECISION NOT NULL DEFAULT 0,
    vehicles_used       INTEGER NOT NULL DEFAULT 0,
    avg_utilization_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
    return_to_depot     BOOLEAN NOT NULL DEFAULT TRUE,
    infeasibility_reasons JSONB DEFAULT '[]'::jsonb,
    summary_json        JSONB DEFAULT '{}'::jsonb,
    triggered_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. routes
CREATE TABLE IF NOT EXISTS routes (
    id                  SERIAL PRIMARY KEY,
    route_code          VARCHAR(40) UNIQUE NOT NULL,
    optimization_run_id INTEGER REFERENCES optimization_runs(id) ON DELETE SET NULL,
    depot_id            INTEGER NOT NULL REFERENCES depots(id),
    vehicle_id          INTEGER NOT NULL REFERENCES vehicles(id),
    status              VARCHAR(40) NOT NULL DEFAULT 'Planned'
                        CHECK (status IN ('Planned', 'Active', 'Completed', 'Disrupted', 'Reassigned', 'Cancelled')),
    total_distance_km   DOUBLE PRECISION NOT NULL DEFAULT 0,
    estimated_duration_min DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_load_tons     DOUBLE PRECISION NOT NULL DEFAULT 0,
    remaining_capacity_tons DOUBLE PRECISION NOT NULL DEFAULT 0,
    polyline_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
    current_waypoint_idx INTEGER NOT NULL DEFAULT 0,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_routes_vehicle_active ON routes (vehicle_id, is_active);

-- 12. route_stops
CREATE TABLE IF NOT EXISTS route_stops (
    id              SERIAL PRIMARY KEY,
    route_id        INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
    stop_sequence   INTEGER NOT NULL CHECK (stop_sequence >= 0),
    stop_type       VARCHAR(20) NOT NULL CHECK (stop_type IN ('depot_start', 'customer', 'transfer', 'depot_end')),
    depot_id        INTEGER REFERENCES depots(id),
    customer_id     INTEGER REFERENCES customers(id),
    latitude        DOUBLE PRECISION NOT NULL,
    longitude       DOUBLE PRECISION NOT NULL,
    planned_load_tons DOUBLE PRECISION NOT NULL DEFAULT 0,
    distance_from_prev_km DOUBLE PRECISION NOT NULL DEFAULT 0,
    eta_minutes     DOUBLE PRECISION NOT NULL DEFAULT 0,
    status          VARCHAR(30) NOT NULL DEFAULT 'Pending'
                    CHECK (status IN ('Pending', 'In Transit', 'Arrived', 'Completed', 'Skipped', 'Reassigned')),
    arrived_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_route_stops_route_seq ON route_stops (route_id, stop_sequence);

-- 13. cargo
CREATE TABLE IF NOT EXISTS cargo (
    id                  SERIAL PRIMARY KEY,
    cargo_code          VARCHAR(40) UNIQUE NOT NULL,
    goods_id            INTEGER NOT NULL REFERENCES goods(id),
    goods_name          VARCHAR(150) NOT NULL,
    goods_category      VARCHAR(80) NOT NULL,
    quantity            DOUBLE PRECISION NOT NULL CHECK (quantity > 0),
    weight_tons         DOUBLE PRECISION NOT NULL CHECK (weight_tons > 0),
    volume_m3           DOUBLE PRECISION NOT NULL DEFAULT 0,
    loading_depot_id    INTEGER NOT NULL REFERENCES depots(id),
    destination_customer_id INTEGER NOT NULL REFERENCES customers(id),
    assigned_vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    order_id            INTEGER REFERENCES orders(id) ON DELETE SET NULL,
    loading_date        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delivery_status     VARCHAR(40) NOT NULL DEFAULT 'Pending'
                        CHECK (delivery_status IN (
                            'Pending', 'Assigned', 'Loading', 'In Transit',
                            'Arrived', 'Delivered', 'Delayed', 'Reassigned',
                            'Awaiting Transfer', 'Cancelled'
                        )),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cargo_vehicle ON cargo (assigned_vehicle_id);
CREATE INDEX IF NOT EXISTS idx_cargo_customer ON cargo (destination_customer_id);

-- 14. deliveries
CREATE TABLE IF NOT EXISTS deliveries (
    id                  SERIAL PRIMARY KEY,
    delivery_code       VARCHAR(40) UNIQUE NOT NULL,
    order_id            INTEGER REFERENCES orders(id) ON DELETE SET NULL,
    cargo_id            INTEGER REFERENCES cargo(id) ON DELETE SET NULL,
    customer_id         INTEGER NOT NULL REFERENCES customers(id),
    depot_id            INTEGER NOT NULL REFERENCES depots(id),
    vehicle_id          INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    route_id            INTEGER REFERENCES routes(id) ON DELETE SET NULL,
    status              VARCHAR(40) NOT NULL DEFAULT 'Pending'
                        CHECK (status IN (
                            'Pending', 'Assigned', 'Loading', 'In Transit',
                            'Arrived', 'Delivered', 'Delayed', 'Reassigned', 'Cancelled'
                        )),
    quantity_tons       DOUBLE PRECISION NOT NULL CHECK (quantity_tons > 0),
    delivered_tons      DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (delivered_tons >= 0),
    planned_delivery_time TIMESTAMPTZ,
    actual_delivery_time TIMESTAMPTZ,
    customer_confirmed  BOOLEAN NOT NULL DEFAULT FALSE,
    confirmation_notes  TEXT,
    delay_reason        TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_delivery_qty CHECK (delivered_tons <= quantity_tons + 1e-6)
);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries (status);
CREATE INDEX IF NOT EXISTS idx_deliveries_vehicle ON deliveries (vehicle_id);

-- 15. vehicle_locations (append-only historical GPS log)
CREATE TABLE IF NOT EXISTS vehicle_locations (
    id              BIGSERIAL PRIMARY KEY,
    vehicle_id      INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    latitude        DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude       DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom            GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED,
    speed_kmh       DOUBLE PRECISION NOT NULL DEFAULT 0,
    heading_deg     DOUBLE PRECISION NOT NULL DEFAULT 0,
    source          VARCHAR(30) NOT NULL DEFAULT 'simulated'
                    CHECK (source IN ('simulated', 'driver_app', 'iot_tracker')),
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_locations_veh_time ON vehicle_locations (vehicle_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_vehicle_locations_geom ON vehicle_locations USING GIST (geom);

-- 16. breakdowns
CREATE TABLE IF NOT EXISTS breakdowns (
    id                  SERIAL PRIMARY KEY,
    incident_code       VARCHAR(40) UNIQUE NOT NULL,
    vehicle_id          INTEGER NOT NULL REFERENCES vehicles(id),
    driver_id           INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    latitude            DOUBLE PRECISION NOT NULL,
    longitude           DOUBLE PRECISION NOT NULL,
    geom                GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED,
    severity            VARCHAR(20) NOT NULL DEFAULT 'Critical'
                        CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')),
    reason              TEXT NOT NULL,
    reported_by_source  VARCHAR(30) NOT NULL DEFAULT 'admin'
                        CHECK (reported_by_source IN ('driver', 'admin', 'manager', 'simulation')),
    status              VARCHAR(40) NOT NULL DEFAULT 'Active'
                        CHECK (status IN ('Active', 'Candidates Identified', 'Transfer Pending', 'Recovered', 'Unresolved')),
    undelivered_weight_tons DOUBLE PRECISION NOT NULL DEFAULT 0,
    pending_destinations_count INTEGER NOT NULL DEFAULT 0,
    candidates_identified_at TIMESTAMPTZ,
    recovered_at        TIMESTAMPTZ,
    additional_distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
    additional_cost_estimate DOUBLE PRECISION NOT NULL DEFAULT 0,
    reported_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_breakdowns_status ON breakdowns (status);

-- 17. cargo_transfers (complete immutable audit history)
CREATE TABLE IF NOT EXISTS cargo_transfers (
    id                  SERIAL PRIMARY KEY,
    transfer_code       VARCHAR(40) UNIQUE NOT NULL,
    breakdown_id        INTEGER REFERENCES breakdowns(id) ON DELETE SET NULL,
    cargo_id            INTEGER NOT NULL REFERENCES cargo(id),
    from_vehicle_id     INTEGER NOT NULL REFERENCES vehicles(id),
    to_vehicle_id       INTEGER NOT NULL REFERENCES vehicles(id),
    transferred_weight_tons DOUBLE PRECISION NOT NULL CHECK (transferred_weight_tons > 0),
    destination_customer_id INTEGER NOT NULL REFERENCES customers(id),
    status              VARCHAR(30) NOT NULL DEFAULT 'Proposed'
                        CHECK (status IN ('Proposed', 'Confirmed', 'Completed', 'Cancelled')),
    approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    notes               TEXT,
    proposed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    confirmed_at        TIMESTAMPTZ
);

-- 18. vehicle_assignments
CREATE TABLE IF NOT EXISTS vehicle_assignments (
    id              SERIAL PRIMARY KEY,
    vehicle_id      INTEGER NOT NULL REFERENCES vehicles(id),
    driver_id       INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    route_id        INTEGER REFERENCES routes(id) ON DELETE SET NULL,
    depot_id        INTEGER NOT NULL REFERENCES depots(id),
    assignment_type VARCHAR(40) NOT NULL DEFAULT 'scheduled'
                    CHECK (assignment_type IN ('scheduled', 'emergency_replacement', 'reassigned')),
    status          VARCHAR(30) NOT NULL DEFAULT 'Active'
                    CHECK (status IN ('Active', 'Completed', 'Replaced', 'Cancelled')),
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at        TIMESTAMPTZ
);

-- 19. notifications
CREATE TABLE IF NOT EXISTS notifications (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER REFERENCES users(id) ON DELETE CASCADE,
    target_role     VARCHAR(40),
    notif_type      VARCHAR(40) NOT NULL DEFAULT 'info'
                    CHECK (notif_type IN ('info', 'warning', 'emergency', 'success', 'route_update')),
    title           VARCHAR(200) NOT NULL,
    message         TEXT NOT NULL,
    entity_type     VARCHAR(40),
    entity_id       INTEGER,
    is_read         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. delivery_history
CREATE TABLE IF NOT EXISTS delivery_history (
    id              SERIAL PRIMARY KEY,
    delivery_id     INTEGER NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
    previous_status VARCHAR(40),
    new_status      VARCHAR(40) NOT NULL,
    vehicle_id      INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    notes           TEXT,
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
