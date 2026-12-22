import React, { useEffect, useRef, useState } from 'react';
import { DivIcon, LeafletMap, Marker, TileLayer } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair } from 'lucide-react';

export default function LocationPickerMap({ latitude, longitude, onChange, height = '240px' }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');

  const lat = Number(latitude) || 16.5062;
  const lng = Number(longitude) || 80.648;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new LeafletMap(containerRef.current, {
      center: [lat, lng],
      zoom: 11,
      zoomControl: true,
    });

    new TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const icon = new DivIcon({
      className: 'margvia-depot-pin',
      html: `<div style="width:18px;height:18px;border-radius:50%;background:#C2410C;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    markerRef.current = new Marker([lat, lng], { icon }).addTo(map);
    map.on('click', (e) => {
      const nLat = Number(e.latlng.lat.toFixed(6));
      const nLng = Number(e.latlng.lng.toFixed(6));
      markerRef.current?.setLatLng([nLat, nLng]);
      onChange?.(nLat, nLng);
    });

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (markerRef.current && mapRef.current && Number.isFinite(lat) && Number.isFinite(lng)) {
      markerRef.current.setLatLng([lat, lng]);
    }
  }, [lat, lng]);

  const handleUseCurrentLocation = () => {
    setLocError('');
    if (!navigator.geolocation) {
      setLocError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nLat = Number(pos.coords.latitude.toFixed(6));
        const nLng = Number(pos.coords.longitude.toFixed(6));
        mapRef.current?.setView([nLat, nLng], 14);
        markerRef.current?.setLatLng([nLat, nLng]);
        onChange?.(nLat, nLng);
        setLocating(false);
      },
      (err) => {
        setLocError(err.message || 'Location permission denied.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-[#6E6B63]">Click anywhere on the map to pin exact depot location</span>
        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="btn-secondary py-1 px-2 text-[10.5px]"
        >
          <Crosshair className="w-3 h-3" /> {locating ? 'Locating…' : 'Use current location'}
        </button>
      </div>
      {locError && <div className="text-[11px] text-[#B91C1C]">{locError}</div>}
      <div
        ref={containerRef}
        style={{ height }}
        className="w-full rounded-md border border-[#D4D0C5] overflow-hidden z-0"
      />
    </div>
  );
}
