import React, { useEffect, useRef, useState } from 'react';
import {
  CircleMarker,
  DivIcon,
  LayerGroup,
  LeafletMap,
  Marker,
  Polyline,
  TileLayer,
} from 'leaflet';
import 'leaflet/dist/leaflet.css';

const ROUTE_COLORS = ['#1D4ED8', '#0F766E', '#C2410C', '#6D28D9', '#15803D', '#9D174D'];

const BASEMAPS = {
  osm: {
    label: 'OSM',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  },
  dark: {
    label: 'Dark',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
};

const TRUCK_COLOR = (status) => {
  switch (status) {
    case 'Breakdown':
      return '#B91C1C';
    case 'Under Maintenance':
      return '#B45309';
    case 'In Transit':
    case 'Delivering':
      return '#1D4ED8';
    case 'Assigned':
    case 'Loading':
      return '#0F766E';
    default:
      return '#15803D';
  }
};

export default function FleetMap({
  depots = [],
  customers = [],
  vehicles = [],
  routes = [],
  highlightVehicleId = null,
  candidateIds = [],
  height = '440px',
  onSelectVehicle = null,
  showCustomers = true,
  showRoutes = true,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const layerGroupRef = useRef(null);
  const fittedRef = useRef(false);
  const [basemap, setBasemap] = useState('osm');

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new LeafletMap(containerRef.current, {
      center: [16.51, 80.68],
      zoom: 10,
      zoomControl: true,
    });

    const bm = BASEMAPS.osm;
    tileLayerRef.current = new TileLayer(bm.url, {
      attribution: bm.attribution,
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = new LayerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const bm = BASEMAPS[basemap] || BASEMAPS.osm;
    tileLayerRef.current = new TileLayer(bm.url, {
      attribution: bm.attribution,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [basemap]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const boundsPts = [];

    if (showRoutes) {
      routes.forEach((rt, idx) => {
        const poly = rt.polyline || [];
        if (poly.length < 2) return;
        const isDisrupted = rt.status === 'Disrupted';
        const color = isDisrupted ? '#B91C1C' : ROUTE_COLORS[idx % ROUTE_COLORS.length];
        new Polyline(poly, {
          color,
          weight: isDisrupted ? 3 : 4,
          opacity: isDisrupted ? 0.75 : 0.9,
          dashArray: isDisrupted ? '7, 6' : undefined,
        })
          .bindPopup(
            `<div style="min-width:170px;font-size:12px">
              <div style="font-weight:700;color:${color}">${rt.route_code || 'Route'}</div>
              <div style="color:#5D5B55;font-size:11px;margin-top:2px">${rt.registration_number || ''} · ${rt.status}</div>
              <div style="margin-top:6px">Distance: <b>${rt.total_distance_km} km</b></div>
              <div>Load: <b>${rt.total_load_tons} t</b></div>
            </div>`
          )
          .addTo(group);

        (rt.stops || []).forEach((s) => {
          if (s.stop_type !== 'transfer') return;
          new CircleMarker([s.latitude, s.longitude], {
            radius: 8,
            color: '#C2410C',
            fillColor: '#FED7AA',
            fillOpacity: 0.9,
            weight: 2,
          })
            .bindPopup('<b style="font-size:12px">Cargo transfer point</b>')
            .addTo(group);
        });
      });
    }

    depots.forEach((d) => {
      boundsPts.push([d.latitude, d.longitude]);
      const icon = new DivIcon({
        className: '',
        html: `<div style="width:24px;height:24px;border-radius:3px;background:#141413;border:2px solid #FFFFFF;color:#FFFFFF;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:10.5px;box-shadow:0 2px 6px rgba(0,0,0,0.28);font-family:'IBM Plex Mono',monospace;">D</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      new Marker([d.latitude, d.longitude], { icon })
        .bindPopup(
          `<div style="min-width:180px;font-size:12px">
            <div style="font-weight:700;color:#141413">${d.name}</div>
            <div style="font-size:11px;color:#5D5B55;margin-top:1px">${d.code} · ${d.operating_status}</div>
            <div style="margin-top:5px;color:#334155">${d.address || ''}</div>
            <div style="margin-top:4px">Assigned trucks: <b>${d.assigned_trucks_count ?? 0}</b></div>
          </div>`
        )
        .addTo(group);
    });

    if (showCustomers) {
      customers.forEach((c) => {
        boundsPts.push([c.latitude, c.longitude]);
        const pColor =
          c.priority === 'Critical' ? '#B91C1C' : c.priority === 'High' ? '#C2410C' : '#52525B';
        new CircleMarker([c.latitude, c.longitude], {
          radius: 4.5,
          color: pColor,
          fillColor: '#FFFFFF',
          fillOpacity: 1,
          weight: 2,
        })
          .bindPopup(
            `<div style="min-width:170px;font-size:12px">
              <div style="font-weight:600;color:#141413">${c.business_name}</div>
              <div style="font-size:11px;color:#5D5B55">${c.address || ''}</div>
              <div style="font-size:11px;margin-top:4px">Priority: <b style="color:${pColor}">${c.priority}</b></div>
            </div>`
          )
          .addTo(group);
      });
    }

    const candSet = new Set(candidateIds);
    vehicles.forEach((v) => {
      boundsPts.push([v.latitude, v.longitude]);
      const color = TRUCK_COLOR(v.status);
      const isBreakdown = v.status === 'Breakdown';
      const isCandidate = candSet.has(v.id);
      const isHighlight = highlightVehicleId === v.id;
      const borderCol = isHighlight ? '#141413' : isCandidate ? '#15803D' : '#D4D0C5';
      const ring = isBreakdown ? 'emergency-marker' : '';

      const icon = new DivIcon({
        className: '',
        html: `<div class="${ring}" style="display:inline-flex;align-items:center;gap:4px;transform:translate(-50%,-50%);background:#FFFFFF;color:#141413;border:1.5px solid ${borderCol};border-left:4px solid ${color};border-radius:3px;padding:2px 6px;font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 6px rgba(20,20,19,0.2);font-family:'IBM Plex Mono',monospace;${
          isCandidate ? 'outline:2px solid #15803D;outline-offset:1px;' : ''
        }">
          <span>${isBreakdown ? '! ' : ''}${v.registration_number.slice(-6)}</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = new Marker([v.latitude, v.longitude], {
        icon,
        zIndexOffset: isBreakdown ? 1000 : isHighlight ? 800 : 400,
      }).bindPopup(
        `<div style="min-width:200px;font-size:12px">
          <div style="font-weight:700;font-family:'IBM Plex Mono',monospace;color:#141413">${v.registration_number}</div>
          <div style="font-size:11px;color:#5D5B55">${v.vehicle_type} · ${v.status}</div>
          <div style="margin-top:6px">Driver: <b>${v.driver_name || 'Unassigned'}</b></div>
          <div>Load: <b>${v.current_cargo_tons}t / ${v.max_capacity_tons}t</b> (${v.remaining_capacity_tons}t free)</div>
          <div>Speed: <b>${v.speed_kmh} km/h</b> <span style="color:#8A877F">(sim)</span></div>
          ${v.current_destination ? `<div style="font-size:11px;color:#5D5B55;margin-top:3px">Dest: ${v.current_destination}</div>` : ''}
        </div>`
      );
      if (onSelectVehicle) {
        marker.on('click', () => onSelectVehicle(v));
      }
      marker.addTo(group);
    });

    if (!fittedRef.current && boundsPts.length >= 2) {
      map.fitBounds(boundsPts, { padding: [36, 36], maxZoom: 12 });
      fittedRef.current = true;
    }
  }, [depots, customers, vehicles, routes, highlightVehicleId, candidateIds, showCustomers, showRoutes, onSelectVehicle]);

  return (
    <div className="relative rounded-md overflow-hidden border border-[#E2DFD7]" style={{ height }}>
      <div ref={containerRef} className="w-full h-full z-0" />
      <div className="absolute top-2.5 right-2.5 z-[400] bg-white border border-[#D4D0C5] rounded-[4px] p-0.5 flex items-center text-[10.5px] shadow-sm">
        {Object.entries(BASEMAPS).map(([key, bm]) => (
          <button
            key={key}
            type="button"
            onClick={() => setBasemap(key)}
            className={`px-2 py-1 rounded-[3px] font-medium transition-colors ${
              basemap === key ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
            }`}
          >
            {bm.label}
          </button>
        ))}
      </div>
      <div className="absolute bottom-2.5 left-2.5 z-[400] bg-white/95 border border-[#D4D0C5] rounded-[4px] px-2.5 py-1 flex flex-wrap items-center gap-3 text-[10.5px] text-[#4F4D47] shadow-sm">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[2px] bg-[#141413] inline-block" />Depot</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#1D4ED8] inline-block" />In transit</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#15803D] inline-block" />Available</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#B45309] inline-block" />Maintenance</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#B91C1C] inline-block" />Breakdown</span>
        <span className="text-[#8A877F] font-mono">SIM GPS</span>
      </div>
    </div>
  );
}
