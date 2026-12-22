import React, { useEffect, useRef, useState } from 'react';
import { Activity, MapPin, ShieldCheck, Truck, Zap } from 'lucide-react';

// Real MARGVIA depot coordinates projected into the 640x400 cartographic stage
const HUBS = [
  { code: 'VSP', name: 'Visakhapatnam', x: 545, y: 78, major: true, color: '#141413' },
  { code: 'KKD', name: 'Kakinada', x: 488, y: 128, major: false, color: '#0F766E' },
  { code: 'RJM', name: 'Rajahmundry', x: 448, y: 126, major: false, color: '#0F766E' },
  { code: 'VJA', name: 'Vijayawada', x: 372, y: 170, major: true, color: '#C2410C' },
  { code: 'GNT', name: 'Guntur', x: 356, y: 189, major: false, color: '#1D4ED8' },
  { code: 'HYD', name: 'Hyderabad', x: 205, y: 102, major: true, color: '#141413' },
  { code: 'NLR', name: 'Nellore', x: 332, y: 276, major: false, color: '#B91C1C' },
  { code: 'TPT', name: 'Tirupati', x: 288, y: 316, major: false, color: '#0F766E' },
  { code: 'CHN', name: 'Chennai', x: 358, y: 352, major: true, color: '#141413' },
  { code: 'BLR', name: 'Bengaluru', x: 132, y: 358, major: true, color: '#1D4ED8' },
];

// Stylized curved highway corridors matching South India NH-16 / NH-65 / NH-44 network
const CORRIDORS = [
  { from: 'VSP', to: 'KKD', cx: 525, cy: 112, color: '#0F766E', primary: true },
  { from: 'KKD', to: 'RJM', cx: 468, cy: 118, color: '#0F766E', primary: false },
  { from: 'RJM', to: 'VJA', cx: 416, cy: 142, color: '#141413', primary: true },
  { from: 'VJA', to: 'HYD', cx: 288, cy: 116, color: '#1D4ED8', primary: true },
  { from: 'VJA', to: 'GNT', cx: 364, cy: 182, color: '#1D4ED8', primary: false },
  { from: 'GNT', to: 'NLR', cx: 352, cy: 234, color: '#141413', primary: true },
  { from: 'NLR', to: 'TPT', cx: 316, cy: 300, color: '#C2410C', primary: true },
  { from: 'NLR', to: 'CHN', cx: 360, cy: 316, color: '#141413', primary: true },
  { from: 'TPT', to: 'CHN', cx: 325, cy: 344, color: '#0F766E', primary: false },
  { from: 'TPT', to: 'BLR', cx: 210, cy: 352, color: '#1D4ED8', primary: true },
  { from: 'HYD', to: 'BLR', cx: 142, cy: 230, color: '#15803D', primary: true },
  { from: 'VSP', to: 'HYD', cx: 365, cy: 52, color: '#8A877F', primary: false },
];

const HUB_MAP = Object.fromEntries(HUBS.map((h) => [h.code, h]));

function quadPoint(p0, cp, p1, t) {
  const inv = 1 - t;
  return {
    x: inv * inv * p0.x + 2 * inv * t * cp.x + t * t * p1.x,
    y: inv * inv * p0.y + 2 * inv * t * cp.y + t * t * p1.y,
  };
}

const COPY_BY_VARIANT = {
  customer: {
    eyebrow: 'Customer Freight Portal · Live Network',
    title: 'Ship across 10 hubs with live route clarity.',
    desc: 'Instant self-registration with capacity-matched vehicle recommendations, transparent INR estimates, and real-time map tracking.',
    badgeA: { label: 'Live Fleet', value: '100 Trucks', sub: 'Verified corridors' },
    badgeB: { label: 'Dispatch Mode', value: 'Instant Quote', sub: 'Weight & trailer matched' },
    highlights: [
      { icon: Truck, label: 'Capacity-matched trucks' },
      { icon: MapPin, label: 'Live corridor tracking' },
      { icon: ShieldCheck, label: 'Verified carrier fleet' },
      { icon: Activity, label: 'Invoices & support' },
    ],
  },
  manager: {
    eyebrow: 'Control Tower · MD-CVRP Network',
    title: 'Multi-depot routing & instant fleet recovery.',
    desc: 'Coordinate approved depots, run OR-Tools optimization across road networks, redistribute cargo on breakdowns, and oversee live dispatches.',
    badgeA: { label: 'MD-CVRP Engine', value: '10 Hubs', sub: 'OSRM + A* matrix' },
    badgeB: { label: 'Recovery Status', value: 'Sub-sec Rank', sub: 'Capacity-aware transfer' },
    highlights: [
      { icon: Zap, label: 'OR-Tools MD-CVRP solver' },
      { icon: ShieldCheck, label: 'Depot approval workflow' },
      { icon: Activity, label: 'Dynamic breakdown recovery' },
      { icon: MapPin, label: 'Live Leaflet map control' },
    ],
  },
  staff: {
    eyebrow: 'Dispatch, Driver & Admin Console',
    title: 'Role-approved operations on a single live map.',
    desc: 'Unified console for Administrators, Drivers, and Logistics staff—secure vehicle verification, document compliance, and live route execution.',
    badgeA: { label: 'Access Control', value: 'Admin Gated', sub: 'Driver & depot review' },
    badgeB: { label: 'GPS Telemetry', value: 'Simulated', sub: 'Corridor demo active' },
    highlights: [
      { icon: ShieldCheck, label: 'Admin approval workflow' },
      { icon: Truck, label: 'Driver vehicle docs' },
      { icon: Zap, label: 'One-click recovery sim' },
      { icon: Activity, label: 'Audit & expiry tracking' },
    ],
  },
};

export default function AnimatedFleetHero({ variant = 'customer' }) {
  const copy = COPY_BY_VARIANT[variant] || COPY_BY_VARIANT.customer;
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const [tilt, setTilt] = useState({ rx: 7, ry: -6, active: false });

  // 60fps canvas animation of gliding freight beacons with soft motion trails
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const W = 640;
    const H = 400;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);

    // Spawn animated vehicles along corridors
    const trucks = CORRIDORS.map((c, idx) => ({
      corridor: c,
      t: (idx * 0.19) % 1,
      speed: (c.primary ? 0.0021 : 0.00145) + (idx % 3) * 0.00035,
      dir: idx % 2 === 0 ? 1 : -1,
    }));

    let rafId = 0;
    const render = () => {
      ctx.clearRect(0, 0, W, H);
      trucks.forEach((tr) => {
        const p0 = HUB_MAP[tr.corridor.from];
        const p1 = HUB_MAP[tr.corridor.to];
        const cp = { x: tr.corridor.cx, y: tr.corridor.cy };
        const prog = tr.dir === 1 ? tr.t : 1 - tr.t;

        // Motion trail (6 decaying points)
        for (let k = 6; k >= 1; k--) {
          const trailT = prog - k * 0.018 * tr.dir;
          if (trailT < 0 || trailT > 1) continue;
          const tp = quadPoint(p0, cp, p1, trailT);
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, Math.max(1.2, 4.2 - k * 0.45), 0, Math.PI * 2);
          ctx.fillStyle = tr.corridor.color;
          ctx.globalAlpha = (7 - k) * 0.065;
          ctx.fill();
        }

        // Crisp glowing vehicle beacon
        const pos = quadPoint(p0, cp, p1, prog);
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 9.5, 0, Math.PI * 2);
        ctx.fillStyle = tr.corridor.color;
        ctx.fill();

        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = tr.corridor.color;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        if (!reduceMotion) {
          tr.t = (tr.t + tr.speed) % 1;
        }
      });
      if (!reduceMotion) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleMouseMove = (e) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5; // -0.5..0.5
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: 6 - py * 12,
      ry: -5 + px * 14,
      active: true,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 7, ry: -6, active: false });
  };

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="hidden lg:flex flex-1 flex-col justify-between p-10 xl:p-12 hero-grid-surface border-l border-[#DFDBD2] relative overflow-hidden select-none"
    >
      {/* Subtle warm radial atmosphere matching Leaflet parchment base */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 62% 38%, rgba(194, 65, 12, 0.08), transparent 46%), radial-gradient(circle at 26% 72%, rgba(15, 118, 110, 0.09), transparent 42%)',
        }}
      />

      {/* Top metadata bar */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/85 backdrop-blur border border-[#D4D0C5] text-[10.5px] font-mono uppercase tracking-[0.1em] text-[#4F4D47] shadow-sm">
          <span className="w-2 h-2 rounded-full bg-[#15803D] animate-pulse" />
          {copy.eyebrow}
        </div>
        <div className="font-mono text-[10.5px] text-[#6E6B63]">
          12.9°N–17.7°N · 77.5°E–83.3°E
        </div>
      </div>

      {/* Headline + Interactive 3D Map Deck */}
      <div className="relative z-10 flex-1 flex flex-col justify-center gap-6 my-4 max-w-2xl mx-auto w-full">
        <div className="space-y-2.5">
          <h2 className="text-[28px] xl:text-[32px] font-extrabold text-[#141413] tracking-[-0.03em] leading-[1.12]">
            {copy.title}
          </h2>
          <p className="text-[13px] text-[#5D5B55] leading-relaxed max-w-xl">
            {copy.desc}
          </p>
          <div className="h-[3px] w-28 rounded-full hero-bar-shimmer" />
        </div>

        {/* 3D Isometric Perspective Map Plate */}
        <div className="relative py-2" style={{ perspective: '1200px' }}>
          <div
            className="relative stage-3d-preserve rounded-xl border border-[#CFCAC0] bg-[#ECEAE3] shadow-[0_28px_60px_-20px_rgba(20,20,19,0.28),0_10px_24px_-12px_rgba(20,20,19,0.16)]"
            style={{
              transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              transition: tilt.active
                ? 'transform 120ms ease-out'
                : 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {/* Under-plate 3D thickness edge */}
            <div
              className="pointer-events-none absolute -inset-x-0 -bottom-2 h-3 rounded-b-xl bg-[#D8D3C8] border-x border-b border-[#C6C0B4]"
              style={{ transform: 'translateZ(-10px)' }}
            />

            {/* Clipping inner viewport for scanline + map */}
            <div className="relative rounded-xl overflow-hidden aspect-[16/10] bg-[#ECEAE3]">
              {/* Subtle topographic contour ellipses */}
              <svg viewBox="0 0 640 400" className="w-full h-full block" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="coastGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#E4E1D8" />
                    <stop offset="100%" stopColor="#DDD9CE" />
                  </linearGradient>
                </defs>
                {/* Stylised Bay of Bengal water tint to ground the real AP/TN coastline */}
                <path
                  d="M590,0 L640,0 L640,400 L380,400 Q390,330 368,260 Q398,195 452,158 Q518,125 590,0 Z"
                  fill="#DDE6E8"
                  opacity="0.72"
                />
                <path
                  d="M380,400 Q390,330 368,260 Q398,195 452,158 Q518,125 590,0"
                  fill="none"
                  stroke="#B8C7CA"
                  strokeWidth="1.5"
                />

                {/* Soft terrain contour rings */}
                <ellipse cx="220" cy="145" rx="150" ry="72" fill="none" stroke="#DAD5CA" strokeWidth="1" />
                <ellipse cx="220" cy="145" rx="100" ry="44" fill="none" stroke="#D2CCC0" strokeWidth="1" strokeDasharray="3,4" />
                <ellipse cx="165" cy="340" rx="115" ry="42" fill="none" stroke="#DAD5CA" strokeWidth="1" />

                {/* Fine coordinate grid */}
                {[80, 160, 240, 320].map((y) => (
                  <line key={`hy-${y}`} x1="0" y1={y} x2="640" y2={y} stroke="rgba(20,20,19,0.05)" strokeWidth="1" />
                ))}
                {[128, 256, 384, 512].map((x) => (
                  <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2="400" stroke="rgba(20,20,19,0.05)" strokeWidth="1" />
                ))}

                {/* Animated corridor ribbons */}
                {CORRIDORS.map((c, idx) => {
                  const p0 = HUB_MAP[c.from];
                  const p1 = HUB_MAP[c.to];
                  const d = `M ${p0.x} ${p0.y} Q ${c.cx} ${c.cy} ${p1.x} ${p1.y}`;
                  return (
                    <g key={idx}>
                      <path
                        d={d}
                        fill="none"
                        stroke={c.color}
                        strokeWidth={c.primary ? 4.5 : 2.5}
                        strokeLinecap="round"
                        opacity="0.14"
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={c.color}
                        strokeWidth={c.primary ? 2.1 : 1.3}
                        strokeLinecap="round"
                        className={c.primary ? 'route-flow' : 'route-flow-slow'}
                        opacity={c.primary ? 0.92 : 0.65}
                      />
                    </g>
                  );
                })}

                {/* Depot markers + expanding radar pings */}
                {HUBS.map((h, i) => (
                  <g key={h.code}>
                    {(h.major || h.code === 'NLR') && (
                      <circle
                        cx={h.x}
                        cy={h.y}
                        r={h.code === 'NLR' ? 9 : 11}
                        fill="none"
                        stroke={h.code === 'NLR' ? '#B91C1C' : h.code === 'VJA' ? '#C2410C' : '#0F766E'}
                        strokeWidth="1.5"
                        className="hero-radar"
                        style={{ animationDelay: `${i * 0.35}s` }}
                      />
                    )}
                    <rect
                      x={h.x - (h.major ? 6.5 : 4.5)}
                      y={h.y - (h.major ? 6.5 : 4.5)}
                      width={h.major ? 13 : 9}
                      height={h.major ? 13 : 9}
                      rx="2.5"
                      fill={h.color}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <text
                      x={h.x}
                      y={h.y - (h.major ? 11 : 9)}
                      textAnchor="middle"
                      fontSize={h.major ? 10 : 8.5}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight="600"
                      fill="#141413"
                    >
                      {h.code}
                    </text>
                  </g>
                ))}
              </svg>

              {/* High-FPS Canvas overlay for live gliding truck beacons */}
              <canvas
                ref={canvasRef}
                className="pointer-events-none absolute inset-0 w-full h-full"
              />

              {/* Subtle ambient satellite sweep */}
              <div className="pointer-events-none absolute inset-x-0 h-20 hero-scanline" />

              {/* Map corner legend matching live Leaflet chrome */}
              <div className="absolute bottom-2.5 left-3 px-2 py-1 rounded bg-white/90 border border-[#D4D0C5] text-[9.5px] font-mono text-[#4F4D47] flex items-center gap-2.5 backdrop-blur-sm">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-[2px] bg-[#141413]" /> Hub
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#C2410C]" /> Active
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#B91C1C]" /> Recovery
                </span>
              </div>
            </div>

            {/* Floating 3D Parallax Telemetry Card A (Top-Right) */}
            <div className="hero-float-a hidden xl:block absolute -top-4 -right-5 bg-white/95 backdrop-blur border border-[#D4D0C5] rounded-lg px-3.5 py-2.5 shadow-[0_14px_30px_-10px_rgba(20,20,19,0.22)]">
              <div className="text-[9.5px] font-mono uppercase tracking-[0.08em] text-[#6E6B63]">
                {copy.badgeA.label}
              </div>
              <div className="text-[15px] font-extrabold text-[#141413] tracking-[-0.02em] leading-tight mt-0.5 tabular-nums">
                {copy.badgeA.value}
              </div>
              <div className="text-[10px] text-[#0F766E] font-medium mt-0.5 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                {copy.badgeA.sub}
              </div>
            </div>

            {/* Floating 3D Parallax Telemetry Card B (Bottom-Left) */}
            <div className="hero-float-b hidden xl:block absolute -bottom-5 -left-5 bg-[#141413] text-[#F6F5F1] rounded-lg px-3.5 py-2.5 border border-[#2F2E2A] shadow-[0_14px_30px_-10px_rgba(20,20,19,0.45)]">
              <div className="text-[9.5px] font-mono uppercase tracking-[0.08em] text-[#A8A49B]">
                {copy.badgeB.label}
              </div>
              <div className="text-[14px] font-bold tracking-[-0.01em] mt-0.5 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#C2410C] animate-pulse" />
                {copy.badgeB.value}
              </div>
              <div className="text-[10px] text-[#D6D3CB] mt-0.5">{copy.badgeB.sub}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom feature strip */}
      <div className="relative z-10 grid grid-cols-2 xl:grid-cols-4 gap-2.5 pt-4 border-t border-[#D4D0C5]">
        {copy.highlights.map(({ icon: Icon, label }) => (
          <div
            key={label}
            className="flex items-center gap-2 px-2.5 py-2 rounded-md bg-white/75 backdrop-blur border border-[#DFDBD2] text-[11px] font-medium text-[#1F1F1D]"
          >
            <Icon className="w-3.5 h-3.5 text-[#C2410C] shrink-0" />
            <span className="truncate">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
