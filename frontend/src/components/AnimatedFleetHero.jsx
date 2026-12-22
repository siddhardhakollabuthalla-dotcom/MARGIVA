import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  FileCheck2,
  Gauge,
  Lock,
  MapPin,
  Navigation,
  ShieldCheck,
  Truck,
  Zap,
} from 'lucide-react';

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

function drawRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function quadPoint(p0, cp, p1, t) {
  const inv = 1 - t;
  return {
    x: inv * inv * p0.x + 2 * inv * t * cp.x + t * t * p1.x,
    y: inv * inv * p0.y + 2 * inv * t * cp.y + t * t * p1.y,
  };
}

const COPY_BY_VARIANT = {
  customer: {
    eyebrow: 'Customer Freight Portal · Live Booking',
    coords: '10 HUBS · INSTANT QUOTES',
    title: 'Ship across South India with live route clarity.',
    desc: 'Book capacity-matched trucks in seconds—transparent INR estimates, real-time highway corridor tracking, and instant invoice access.',
    badgeA: { label: 'Live Fleet', value: '100 Trucks', sub: 'Verified carriers' },
    badgeB: { label: 'Active Dispatch', value: 'Instant Quote', sub: 'Weight & trailer matched' },
    highlights: [
      { icon: Truck, label: 'Capacity-matched trucks' },
      { icon: MapPin, label: 'Live corridor tracking' },
      { icon: ShieldCheck, label: 'Verified carrier fleet' },
      { icon: Activity, label: 'Invoices & support' },
    ],
  },
  manager: {
    eyebrow: 'Control Tower · MD-CVRP & Recovery',
    coords: '10 DEPOTS · OSRM + OR-TOOLS',
    title: 'Multi-depot routing & instant breakdown recovery.',
    desc: 'Monitor active depots, run OR-Tools optimization across road networks, and automatically reroute replacement trucks when breakdowns occur.',
    badgeA: { label: 'MD-CVRP Solver', value: '10 Hubs', sub: 'Batched OSRM table' },
    badgeB: { label: 'Recovery Alert', value: 'BRK · NLR', sub: 'Rerouting spare trailer' },
    highlights: [
      { icon: Zap, label: 'OR-Tools MD-CVRP solver' },
      { icon: AlertOctagon, label: 'Live breakdown recovery' },
      { icon: ShieldCheck, label: 'Depot approval workflow' },
      { icon: MapPin, label: 'Leaflet network control' },
    ],
  },
  driver: {
    eyebrow: 'Driver Highway Console · NH-16 Live Run',
    coords: 'GPS ROUTE · 62 KM/H',
    title: 'Built for the highway cab, verified for every haul.',
    desc: 'Register your truck specs once, upload RC, Insurance, Permit & PUC securely, and follow turn-by-turn dispatch routes on the road.',
    badgeA: { label: 'Next Stop · NH-16', value: 'Vijayawada Hub', sub: 'ETA 18 min · 19 km' },
    badgeB: { label: 'Trailer Load', value: '24.0 / 35 MT', sub: 'RC & PUC verified' },
    highlights: [
      { icon: Navigation, label: 'Assigned route stops' },
      { icon: FileCheck2, label: 'RC, FC & PUC uploads' },
      { icon: Gauge, label: 'One-tap status updates' },
      { icon: AlertOctagon, label: 'Instant breakdown SOS' },
    ],
  },
  admin: {
    eyebrow: 'Executive Governance · Security Vault',
    coords: 'RBAC · AUDIT-LOGGED',
    title: 'Zero-trust fleet approvals & network governance.',
    desc: 'Review every driver, depot, and vehicle registration in one audited vault—grant permissions, verify documents, and govern network integrity.',
    badgeA: { label: 'Approval Gate', value: 'Admin Only', sub: 'Verified RBAC active' },
    badgeB: { label: 'Compliance Scan', value: '10 / 10 Hubs', sub: 'Audit trail synced' },
    highlights: [
      { icon: ShieldCheck, label: 'Account approval gate' },
      { icon: FileCheck2, label: 'Document verification' },
      { icon: Lock, label: 'Scoped role permissions' },
      { icon: CheckCircle2, label: 'Full audit history' },
    ],
  },
};

/* ---------- SCENE 1 & 2: 3D Tilted Corridor Map (Customer + Manager Recovery) ---------- */
function CorridorMapCanvas({ showRecovery = false, paused = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 640;
    const H = 400;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const trucks = CORRIDORS.map((c, idx) => ({
      corridor: c,
      t: (idx * 0.19) % 1,
      speed: (c.primary ? 0.0046 : 0.0031) + (idx % 3) * 0.0007,
      dir: idx % 2 === 0 ? 1 : -1,
    }));

    let rescueT = 0;
    let rafId = 0;
    let frame = 0;

    const render = () => {
      ctx.clearRect(0, 0, W, H);
      trucks.forEach((tr) => {
        const p0 = HUB_MAP[tr.corridor.from];
        const p1 = HUB_MAP[tr.corridor.to];
        const cp = { x: tr.corridor.cx, y: tr.corridor.cy };
        const prog = tr.dir === 1 ? tr.t : 1 - tr.t;

        for (let k = 8; k >= 1; k--) {
          const trailT = prog - k * 0.022 * tr.dir;
          if (trailT < 0 || trailT > 1) continue;
          const tp = quadPoint(p0, cp, p1, trailT);
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, Math.max(1.4, 5.2 - k * 0.45), 0, Math.PI * 2);
          ctx.fillStyle = tr.corridor.color;
          ctx.globalAlpha = (9 - k) * 0.07;
          ctx.fill();
        }
        const pos = quadPoint(p0, cp, p1, prog);
        const halo = 10 + Math.sin(frame * 0.08) * 3;
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, halo, 0, Math.PI * 2);
        ctx.fillStyle = tr.corridor.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = tr.corridor.color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        if (!paused) tr.t = (tr.t + tr.speed) % 1;
      });

      if (showRecovery) {
        const tpt = HUB_MAP.TPT;
        const nlr = HUB_MAP.NLR;
        const cp = { x: 292, y: 278 };
        const rp = quadPoint(tpt, cp, nlr, rescueT);
        ctx.save();
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, 14 + Math.sin(frame * 0.14) * 4, 0, Math.PI * 2);
        ctx.fillStyle = '#C2410C';
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#C2410C';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2;
        drawRoundRect(ctx, rp.x - 7, rp.y - 7, 14, 14, 3);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        if (!paused) rescueT = (rescueT + 0.0085) % 1;
      }

      if (!paused) {
        frame += 1;
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(rafId);
  }, [showRecovery, paused]);

  return (
    <div className="relative rounded-xl overflow-hidden aspect-[16/10] bg-[#ECEAE3]">
      <svg viewBox="0 0 640 400" className="w-full h-full block" xmlns="http://www.w3.org/2000/svg">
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
        <ellipse cx="220" cy="145" rx="150" ry="72" fill="none" stroke="#DAD5CA" strokeWidth="1" />
        <ellipse cx="220" cy="145" rx="100" ry="44" fill="none" stroke="#D2CCC0" strokeWidth="1" strokeDasharray="3,4" />
        <ellipse cx="165" cy="340" rx="115" ry="42" fill="none" stroke="#DAD5CA" strokeWidth="1" />

        {[80, 160, 240, 320].map((y) => (
          <line key={`hy-${y}`} x1="0" y1={y} x2="640" y2={y} stroke="rgba(20,20,19,0.05)" strokeWidth="1" />
        ))}
        {[128, 256, 384, 512].map((x) => (
          <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2="400" stroke="rgba(20,20,19,0.05)" strokeWidth="1" />
        ))}

        {CORRIDORS.map((c, idx) => {
          const p0 = HUB_MAP[c.from];
          const p1 = HUB_MAP[c.to];
          const d = `M ${p0.x} ${p0.y} Q ${c.cx} ${c.cy} ${p1.x} ${p1.y}`;
          return (
            <g key={idx}>
              <path d={d} fill="none" stroke={c.color} strokeWidth={c.primary ? 4.5 : 2.5} strokeLinecap="round" opacity="0.14" />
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

        {showRecovery && (
          <g>
            <path
              d="M 288 316 Q 292 278 332 276"
              fill="none"
              stroke="#C2410C"
              strokeWidth="3.5"
              className="route-flow"
            />
            <text x="240" y="274" fontSize="9.5" fontFamily="IBM Plex Mono, monospace" fill="#9A3412" fontWeight="700">
              REROUTE · 128 KM
            </text>
          </g>
        )}

        {HUBS.map((h, i) => (
          <g key={h.code}>
            {(h.major || (showRecovery && h.code === 'NLR')) && (
              <circle
                cx={h.x}
                cy={h.y}
                r={showRecovery && h.code === 'NLR' ? 14 : 11}
                fill="none"
                stroke={h.code === 'NLR' ? '#B91C1C' : h.code === 'VJA' ? '#C2410C' : '#0F766E'}
                strokeWidth={showRecovery && h.code === 'NLR' ? '2.2' : '1.5'}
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

      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 w-full h-full" />
      <div className="pointer-events-none absolute inset-x-0 h-20 hero-scanline" />

      <div className="absolute bottom-2.5 right-3 px-2 py-1 rounded bg-white/92 border border-[#D4D0C5] text-[9.5px] font-mono text-[#4F4D47] flex items-center gap-2.5 backdrop-blur-sm">
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-[2px] bg-[#141413]" /> Hub
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#0F766E]" /> In Transit
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#C2410C]" /> {showRecovery ? 'Rescue Trailer' : 'Express'}
        </span>
      </div>
    </div>
  );
}

/* ---------- SCENE 3: Real-Life 3D Indian Expressway Highway POV (Driver Portal) ---------- */
function HighwayCabCanvas({ paused = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 640;
    const H = 400;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let tick = 0;
    let rafId = 0;
    const horizonY = 178;
    const vanishX = W * 0.5;

    const render = () => {
      // Warm daylight sky matching MARGVIA parchment aesthetic
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, '#E7E2D6');
      sky.addColorStop(0.55, '#F2ECE0');
      sky.addColorStop(1, '#F9E6D2');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, horizonY);

      // Soft morning sun disc
      const sunGrad = ctx.createRadialGradient(vanishX + 125, horizonY - 48, 8, vanishX + 125, horizonY - 48, 92);
      sunGrad.addColorStop(0, 'rgba(194, 65, 12, 0.42)');
      sunGrad.addColorStop(0.35, 'rgba(234, 88, 12, 0.16)');
      sunGrad.addColorStop(1, 'rgba(249, 230, 210, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, W, horizonY);

      // Distant Eastern Ghats mountain ridge silhouettes (gentle parallax drift)
      const drift = Math.sin(tick * 0.008) * 14;
      ctx.fillStyle = '#D6D0C4';
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      for (let x = -40; x <= W + 40; x += 64) {
        const ridge = Math.sin((x + drift) * 0.011) * 26 + Math.cos((x - drift) * 0.023) * 12;
        ctx.lineTo(x, horizonY - 22 - Math.abs(ridge));
      }
      ctx.lineTo(W, horizonY);
      ctx.closePath();
      ctx.fill();

      // Ground plain
      ctx.fillStyle = '#E6E1D5';
      ctx.fillRect(0, horizonY, W, H - horizonY);

      // Perspective 4-lane asphalt highway (NH-16)
      ctx.fillStyle = '#2A2926';
      ctx.beginPath();
      ctx.moveTo(vanishX - 24, horizonY);
      ctx.lineTo(vanishX + 24, horizonY);
      ctx.lineTo(W + 60, H);
      ctx.lineTo(-60, H);
      ctx.closePath();
      ctx.fill();

      // Shoulder kerbs
      ctx.strokeStyle = '#C2410C';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(vanishX - 24, horizonY);
      ctx.lineTo(-56, H);
      ctx.moveTo(vanishX + 24, horizonY);
      ctx.lineTo(W + 56, H);
      ctx.stroke();

      // Inner lane shoulders
      ctx.strokeStyle = '#F6F5F1';
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(vanishX - 20, horizonY);
      ctx.lineTo(-10, H);
      ctx.moveTo(vanishX + 20, horizonY);
      ctx.lineTo(W + 10, H);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Rushing dashed highway lane dividers (true exponential perspective!)
      const dashCount = 10;
      const offset = (tick * 0.036) % 1;
      for (let i = 0; i < dashCount; i++) {
        const z0 = ((i + offset) / dashCount);
        const z1 = z0 + 0.045;
        const p0 = z0 * z0; // quadratic perspective curve
        const p1 = z1 * z1;
        const y0 = horizonY + (H - horizonY) * p0;
        const y1 = horizonY + (H - horizonY) * Math.min(p1, 1);

        // 2 lane dividers
        [-0.36, 0.36].forEach((lane) => {
          const halfW0 = 24 + (380 - 24) * p0;
          const halfW1 = 24 + (380 - 24) * Math.min(p1, 1);
          ctx.strokeStyle = '#F6F5F1';
          ctx.lineWidth = Math.max(1.2, 4.2 * p0);
          ctx.beginPath();
          ctx.moveTo(vanishX + halfW0 * lane, y0);
          ctx.lineTo(vanishX + halfW1 * lane, y1);
          ctx.stroke();
        });

        // Roadside highway light poles & green KM markers
        [-1, 1].forEach((side) => {
          const edgeX = vanishX + side * (28 + 385 * p0);
          const poleH = 8 + 76 * p0;
          ctx.strokeStyle = '#5D5B55';
          ctx.lineWidth = Math.max(1, 3 * p0);
          ctx.beginPath();
          ctx.moveTo(edgeX, y0);
          ctx.lineTo(edgeX, y0 - poleH);
          ctx.stroke();
          // Lamp arm + warm amber glow
          ctx.fillStyle = '#EA580C';
          ctx.globalAlpha = 0.65 * Math.min(1, p0 * 2.2);
          ctx.beginPath();
          ctx.arc(edgeX - side * (4 + 10 * p0), y0 - poleH, Math.max(1.5, 4 * p0), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        });
      }

      // Highway overhead green NH-16 gantry sign passing overhead
      const gantryP = ((tick * 0.0068) % 1.4) - 0.15;
      if (gantryP > 0 && gantryP < 0.85) {
        const gp = gantryP * gantryP;
        const gy = horizonY + (H - horizonY) * gp * 0.55;
        const gw = 54 + 210 * gp;
        const gh = 14 + 34 * gp;
        ctx.fillStyle = '#0F766E';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1, 2 * gp);
        drawRoundRect(ctx, vanishX - gw / 2, gy - 55 - gh, gw, gh, 4);
        ctx.fill();
        ctx.stroke();
        if (gp > 0.18) {
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.round(7 + 10 * gp)}px "IBM Plex Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.fillText('NH-16 · VJA 19 KM', vanishX, gy - 55 - gh / 2 + 4 * gp);
        }
      }

      // Stylized 3D Heavy-Duty MARGVIA Carrier Truck cruising ahead with subtle suspension bounce
      const bounce = Math.sin(tick * 0.22) * 1.6;
      const sway = Math.sin(tick * 0.025) * 8;
      const tx = vanishX + sway;
      const ty = 266 + bounce;

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(tx, ty + 48, 56, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Trailer rear tires
      ctx.fillStyle = '#141413';
      [-34, -22, 22, 34].forEach((ox) => {
        drawRoundRect(ctx, tx + ox - 5, ty + 30, 10, 18, 2);
        ctx.fill();
      });

      // Side 3D container perspective depth face
      ctx.fillStyle = '#E6E2D8';
      drawRoundRect(ctx, tx - 44, ty - 34, 88, 66, 5);
      ctx.fill();
      ctx.strokeStyle = '#141413';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Container roof bevel
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(tx - 42, ty - 34);
      ctx.lineTo(tx - 34, ty - 44);
      ctx.lineTo(tx + 34, ty - 44);
      ctx.lineTo(tx + 42, ty - 34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Branding stripe on trailer doors
      ctx.fillStyle = '#141413';
      ctx.fillRect(tx - 42, ty - 8, 84, 18);
      ctx.fillStyle = '#C2410C';
      ctx.fillRect(tx - 42, ty + 10, 84, 4);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('MARGVIA · AP39', tx, ty + 5);

      // Door seam & glowing tail lamps
      ctx.strokeStyle = '#CBC6BA';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx, ty - 32);
      ctx.lineTo(tx, ty + 30);
      ctx.stroke();

      [-34, 34].forEach((lx) => {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.35)';
        ctx.beginPath();
        ctx.arc(tx + lx, ty + 23, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#EF4444';
        ctx.fillRect(tx + lx - 5, ty + 20, 10, 5);
      });

      // License plate
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(tx - 16, ty + 21, 32, 7);
      ctx.fillStyle = '#141413';
      ctx.font = '700 5.5px "IBM Plex Mono", monospace';
      ctx.fillText('AP39TA5699', tx, ty + 26.5);

      if (!paused) {
        tick += 1;
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(rafId);
  }, [paused]);

  return (
    <div className="relative rounded-xl overflow-hidden aspect-[16/10] bg-[#E6E1D5]">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-[#141413]/90 text-white text-[10px] font-mono flex items-center gap-1.5 backdrop-blur-sm">
        <span className="w-2 h-2 rounded-full bg-[#15803D] animate-pulse" />
        GPS LOCK · 62 KM/H · NH-16 EXPRESS
      </div>
      <div className="absolute bottom-2.5 right-3 px-2.5 py-1 rounded bg-white/90 border border-[#D4D0C5] text-[9.5px] font-mono text-[#141413] backdrop-blur-sm">
        CARGO: 24.0 MT STEEL COILS · SECURE
      </div>
    </div>
  );
}

/* ---------- SCENE 4: Rotating 3D Governance & Network Vault Sphere (Admin Portal) ---------- */
function AdminVaultCanvas({ paused = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 640;
    const H = 400;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Generate 3D points on Fibonacci sphere representing depots + verified fleet nodes
    const nodes = [];
    const total = 44;
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < total; i++) {
      const y = 1 - (i / (total - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      nodes.push({
        x: Math.cos(theta) * r,
        y,
        z: Math.sin(theta) * r,
        isHub: i % 4 === 0,
        alert: i === 12,
      });
    }

    const cx = W * 0.5;
    const cy = H * 0.52;
    const radius = 128;
    let angle = 0;
    let rafId = 0;

    const project = (pt, ry, rx = 0.28) => {
      // Rotate Y
      const x1 = pt.x * Math.cos(ry) - pt.z * Math.sin(ry);
      const z1 = pt.x * Math.sin(ry) + pt.z * Math.cos(ry);
      // Tilt X
      const y2 = pt.y * Math.cos(rx) - z1 * Math.sin(rx);
      const z2 = pt.y * Math.sin(rx) + z1 * Math.cos(rx);
      const scale = 3.2 / (3.2 - z2);
      return {
        sx: cx + x1 * radius * scale,
        sy: cy + y2 * radius * scale,
        z: z2,
        scale,
      };
    };

    const render = () => {
      ctx.clearRect(0, 0, W, H);

      // Clean warm parchment vault background
      const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, 320);
      bg.addColorStop(0, '#FFFFFF');
      bg.addColorStop(0.55, '#EFECE5');
      bg.addColorStop(1, '#E2DDD1');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Fine outer concentric security rings
      [152, 182].forEach((rr, idx) => {
        ctx.strokeStyle = idx === 0 ? 'rgba(20,20,19,0.12)' : 'rgba(194,65,12,0.18)';
        ctx.lineWidth = 1;
        ctx.setLineDash(idx === 0 ? [4, 6] : [14, 10]);
        ctx.beginPath();
        ctx.arc(cx, cy, rr, angle * (idx === 0 ? 0.5 : -0.7), angle * (idx === 0 ? 0.5 : -0.7) + Math.PI * 1.75);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // Tilted equatorial orbital scanner ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.22);
      ctx.strokeStyle = 'rgba(15, 118, 110, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, 0, 168, 42, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Orbiting satellite verification node
      const satA = angle * 1.8;
      const sx = Math.cos(satA) * 168;
      const sy = Math.sin(satA) * 42;
      ctx.fillStyle = '#0F766E';
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      // Project sphere nodes
      const projected = nodes.map((n) => ({ ...n, ...project(n, angle) }));

      // Draw connecting geodesic links between nearby points
      for (let i = 0; i < projected.length; i++) {
        for (let j = i + 1; j < projected.length; j++) {
          const a = projected[i];
          const b = projected[j];
          const dist = Math.hypot(a.sx - b.sx, a.sy - b.sy);
          if (dist < 68) {
            const avgZ = (a.z + b.z) * 0.5;
            ctx.strokeStyle = avgZ > 0 ? 'rgba(20,20,19,0.22)' : 'rgba(20,20,19,0.06)';
            ctx.lineWidth = avgZ > 0 ? 1.1 : 0.7;
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          }
        }
      }

      // Draw depth-sorted nodes
      projected.sort((a, b) => a.z - b.z).forEach((p) => {
        const alpha = 0.25 + (p.z + 1) * 0.375;
        ctx.globalAlpha = Math.max(0.18, Math.min(1, alpha));
        const r = p.isHub ? 5.2 * p.scale : 2.8 * p.scale;
        ctx.fillStyle = p.alert ? '#C2410C' : p.isHub ? '#141413' : '#0F766E';
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();
        if (p.isHub || p.alert) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;

      // Central crisp RBAC badge overlay
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeStyle = '#D4D0C5';
      ctx.lineWidth = 1.2;
      drawRoundRect(ctx, cx - 56, cy - 16, 112, 32, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#141413';
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('RBAC · VERIFIED', cx, cy + 4);

      if (!paused) {
        angle += 0.013;
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(rafId);
  }, [paused]);

  return (
    <div className="relative rounded-xl overflow-hidden aspect-[16/10] bg-[#EFECE5]">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-white/90 border border-[#D4D0C5] text-[9.5px] font-mono text-[#141413] flex items-center gap-1.5 backdrop-blur-sm">
        <span className="w-2 h-2 rounded-full bg-[#15803D] animate-pulse" />
        APPROVAL GATE · 4 ROLES · AUDITED
      </div>
      <div className="absolute bottom-2.5 right-3 px-2.5 py-1 rounded bg-[#141413] text-[#F6F5F1] text-[9.5px] font-mono">
        RC / FC / PERMIT / PUC VERIFICATION
      </div>
    </div>
  );
}

export default function AnimatedFleetHero({ variant = 'customer' }) {
  const copy = COPY_BY_VARIANT[variant] || COPY_BY_VARIANT.customer;
  const stageRef = useRef(null);
  const [tilt, setTilt] = useState({ rx: 6, ry: -5, active: false });
  const [paused, setPaused] = useState(false);

  const handleMouseMove = (e) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: 6 - py * 14, ry: -5 + px * 16, active: true });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 6, ry: -5, active: false });
  };

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="flex flex-1 flex-col justify-between p-6 sm:p-8 lg:p-10 xl:p-12 hero-grid-surface border-t lg:border-t-0 lg:border-l border-[#DFDBD2] relative overflow-hidden select-none min-h-[380px]"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            variant === 'admin'
              ? 'radial-gradient(circle at 50% 45%, rgba(20, 20, 19, 0.06), transparent 52%), radial-gradient(circle at 80% 25%, rgba(15, 118, 110, 0.08), transparent 44%)'
              : variant === 'driver'
              ? 'radial-gradient(circle at 70% 35%, rgba(194, 65, 12, 0.14), transparent 48%), radial-gradient(circle at 20% 80%, rgba(20, 20, 19, 0.08), transparent 42%)'
              : 'radial-gradient(circle at 62% 38%, rgba(194, 65, 12, 0.09), transparent 46%), radial-gradient(circle at 26% 72%, rgba(15, 118, 110, 0.09), transparent 42%)',
        }}
      />

      {/* Top status bar */}
      <div className="relative z-10 flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/85 backdrop-blur border border-[#D4D0C5] text-[10.5px] font-mono uppercase tracking-[0.1em] text-[#4F4D47] shadow-sm">
          <span className={`w-2 h-2 rounded-full ${paused ? 'bg-[#8A877F]' : variant === 'manager' ? 'bg-[#C2410C] animate-pulse' : 'bg-[#15803D] animate-pulse'}`} />
          {copy.eyebrow}
        </div>
        <div className="flex items-center gap-2.5">
          <div className="font-mono text-[10.5px] text-[#6E6B63] hidden sm:block">{copy.coords}</div>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="px-2 py-0.5 rounded bg-white/85 border border-[#D4D0C5] text-[10px] font-mono font-semibold text-[#4F4D47] hover:text-[#141413] hover:bg-white transition-colors"
          >
            {paused ? 'PLAY' : 'PAUSE'}
          </button>
        </div>
      </div>

      {/* Headline + Interactive 3D Stage */}
      <div className="relative z-10 flex-1 flex flex-col justify-center gap-6 my-4 max-w-2xl mx-auto w-full">
        <div className="space-y-2.5">
          <h2 className="text-[28px] xl:text-[32px] font-extrabold text-[#141413] tracking-[-0.03em] leading-[1.12]">
            {copy.title}
          </h2>
          <p className="text-[13px] text-[#5D5B55] leading-relaxed max-w-xl">{copy.desc}</p>
          <div className="h-[3px] w-28 rounded-full hero-bar-shimmer" />
        </div>

        <div className="relative py-2" style={{ perspective: '1200px' }}>
          <div
            className={`relative stage-3d-preserve rounded-xl border border-[#CFCAC0] bg-[#ECEAE3] shadow-[0_28px_60px_-20px_rgba(20,20,19,0.28),0_10px_24px_-12px_rgba(20,20,19,0.16)] ${
              !tilt.active && !paused ? 'hero-stage-idle' : ''
            }`}
            style={
              tilt.active || paused
                ? {
                    transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                    transition: tilt.active
                      ? 'transform 120ms ease-out'
                      : 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }
                : undefined
            }
          >
            <div
              className="pointer-events-none absolute -inset-x-0 -bottom-2 h-3 rounded-b-xl bg-[#D8D3C8] border-x border-b border-[#C6C0B4]"
              style={{ transform: 'translateZ(-10px)' }}
            />

            {variant === 'driver' ? (
              <HighwayCabCanvas paused={paused} />
            ) : variant === 'admin' ? (
              <AdminVaultCanvas paused={paused} />
            ) : (
              <CorridorMapCanvas showRecovery={variant === 'manager'} paused={paused} />
            )}

            {/* Floating 3D Telemetry Card A */}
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

            {/* Floating 3D Telemetry Card B */}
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
