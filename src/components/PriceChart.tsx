"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Order } from "@/lib/invest";
import { cur, fmtNum, pct } from "@/lib/investFormat";

const H = 240;
const PAD = { top: 16, right: 12, bottom: 24, left: 12 };

/** Linha de preço com a entrada (preço médio) a tracejado e as compras/vendas marcadas. Toque/arrasto mostra o valor. */
export function PriceChart({
  points,
  entry,
  orders,
  currency,
  intraday,
}: {
  points: { t: number; c: number }[];
  entry: number | null;
  orders: Order[];
  currency: string | null;
  intraday?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0].t;
    const t1 = points[points.length - 1].t;
    const inRange = orders.filter((o) => o.at && +new Date(o.at) >= t0 && +new Date(o.at) <= t1 + 86_400_000);
    // agrupa ordens do mesmo dia e lado (compras recorrentes geram muitas)
    const groups = new Map<string, { t: number; side: Order["side"]; q: number; v: number; n: number }>();
    for (const o of inRange) {
      const day = o.at!.slice(0, 10);
      const k = `${day}|${o.side}`;
      const cur = groups.get(k) ?? { t: +new Date(o.at!), side: o.side, q: 0, v: 0, n: 0 };
      cur.q += o.quantity;
      cur.v += o.quantity * o.price;
      cur.n += 1;
      groups.set(k, cur);
    }
    const marks = [...groups.values()].map((m) => ({ ...m, price: m.v / m.q }));
    const ys = points.map((p) => p.c);
    if (entry) ys.push(entry);
    for (const m of marks) ys.push(m.price);
    let lo = Math.min(...ys);
    let hi = Math.max(...ys);
    const padY = (hi - lo || hi * 0.02 || 1) * 0.08;
    lo -= padY;
    hi += padY;
    const iw = w - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    // eixo X por índice (sem buracos de fins de semana/noites); ordens posicionadas pelo ponto mais próximo
    const xi = (i: number) => PAD.left + (i / (points.length - 1)) * iw;
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * ih;
    const nearest = (t: number) => {
      let best = 0;
      for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
      return best;
    };
    const line = points.map((p, i) => `${i ? "L" : "M"}${xi(i).toFixed(1)},${y(p.c).toFixed(1)}`).join("");
    const area = `${line}L${xi(points.length - 1).toFixed(1)},${H - PAD.bottom}L${PAD.left},${H - PAD.bottom}Z`;
    const last = points[points.length - 1].c;
    const up = entry ? last >= entry : last >= points[0].c;
    return { xi, y, line, area, up, marks: marks.map((m) => ({ ...m, i: nearest(m.t) })), iw };
  }, [points, entry, orders, w]);

  if (!g) return <div className="grid h-[240px] place-items-center text-sm text-muted">Sem dados para este período.</div>;

  const color = g.up ? "var(--success)" : "var(--danger)";
  const hp = hover != null ? points[hover] : null;
  const first = points[0];
  const lastP = points[points.length - 1];
  const fmtT = (t: number) =>
    new Date(t).toLocaleString("pt-PT", intraday ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "2-digit" });

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * w;
    const i = Math.round(((x - PAD.left) / g!.iw) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  }

  const shown = hp ?? lastP;
  const vsEntry = entry ? (shown.c / entry - 1) * 100 : null;
  const vsStart = (shown.c / first.c - 1) * 100;

  return (
    <div ref={ref} className="select-none">
      <div className="mb-2 flex min-h-[2.5rem] flex-wrap items-baseline justify-between gap-x-4 px-1 text-sm">
        <div>
          <span className="tnum font-bold">{cur(shown.c, currency)}</span>
          <span className="ml-2 text-xs text-muted">{hp ? fmtT(hp.t) : "último"}</span>
        </div>
        <div className="tnum flex gap-3 text-xs font-semibold">
          <span className={vsStart >= 0 ? "text-success" : "text-danger"}>{pct(vsStart)} no período</span>
          {vsEntry != null && (
            <span className={vsEntry >= 0 ? "text-success" : "text-danger"}>{pct(vsEntry)} vs entrada</span>
          )}
        </div>
      </div>
      <svg
        width="100%"
        height={H}
        viewBox={`0 0 ${w} ${H}`}
        className="touch-pan-y overflow-visible"
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label="Gráfico de preço"
      >
        <defs>
          <linearGradient id="pc-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={g.area} fill="url(#pc-fill)" />
        <path d={g.line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        {entry != null && (
          <g>
            <line x1={PAD.left} x2={w - PAD.right} y1={g.y(entry)} y2={g.y(entry)} stroke="var(--ink)" strokeOpacity={0.55} strokeDasharray="5 4" />
            <rect x={w - PAD.right - 118} y={g.y(entry) - 19} width={118} height={16} rx={8} fill="var(--card)" stroke="var(--line)" />
            <text x={w - PAD.right - 59} y={g.y(entry) - 8} textAnchor="middle" fontSize="10.5" fontWeight={700} fill="var(--ink)">
              Entrada {cur(entry, currency)}
            </text>
          </g>
        )}

        {g.marks.map((m, k) => (
          <circle
            key={k}
            cx={g.xi(m.i)}
            cy={g.y(m.price)}
            r={Math.min(6, 3 + Math.log2(m.n))}
            fill={m.side === "BUY" ? "var(--success)" : "var(--danger)"}
            stroke="var(--card)"
            strokeWidth={1.5}
          >
            <title>{`${m.side === "BUY" ? "Compra" : "Venda"} ${fmtNum(m.q, 4)} a ${cur(m.price, currency)}`}</title>
          </circle>
        ))}

        {/* datas início/fim */}
        <text x={PAD.left} y={H - 6} fontSize="10.5" fill="var(--muted)">
          {fmtT(first.t)}
        </text>
        <text x={w - PAD.right} y={H - 6} fontSize="10.5" fill="var(--muted)" textAnchor="end">
          {fmtT(lastP.t)}
        </text>

        {hp && hover != null && (
          <g pointerEvents="none">
            <line x1={g.xi(hover)} x2={g.xi(hover)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--muted)" strokeOpacity={0.6} />
            <circle cx={g.xi(hover)} cy={g.y(hp.c)} r={4.5} fill={color} stroke="var(--card)" strokeWidth={2} />
          </g>
        )}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2 border-dashed border-ink/60" /> preço médio de entrada
        </span>
        {g.marks.some((m) => m.side === "BUY") && (
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-success" /> compras
          </span>
        )}
        {g.marks.some((m) => m.side === "SELL") && (
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-danger" /> vendas
          </span>
        )}
      </div>
    </div>
  );
}
