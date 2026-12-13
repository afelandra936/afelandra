"use client";

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
  type Plugin,
} from "chart.js";
import { Bar } from "react-chartjs-2";
import { fmt } from "@/lib/format";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

export type BarChartEntry = {
  label: string;
  value: number;
  /** Segunda línea bajo el nombre. */
  sublabel?: string;
  /** Porcentaje sobre el total del período. */
  pct?: number;
  /** Líneas del tooltip (reemplazan al valor suelto). */
  tooltip?: string[];
};

const fmtNum = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

/** "$ 2 M", "$ 1,5 M", "$ 500 mil", "$ 800" — para que el eje no se amontone. */
export function fmtCompacto(n: number): string {
  const abs = Math.abs(n);
  const signo = n < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${signo}$ ${fmtNum.format(abs / 1_000_000)} M`;
  if (abs >= 1_000) return `${signo}$ ${fmtNum.format(abs / 1_000)} mil`;
  return `${signo}$ ${fmtNum.format(abs)}`;
}

function textoValor(e: BarChartEntry, unit: "moneda" | "unidades", conPct: boolean): string {
  const v = unit === "unidades" ? `${fmtNum.format(e.value)} u.` : fmt(e.value);
  return conPct && e.pct !== undefined ? `${v} · ${Math.round(e.pct)}%` : v;
}

/** Escribe el valor al final de cada barra, sin tener que pasar el mouse. */
function pluginValores(textos: string[]): Plugin<"bar"> {
  return {
    id: "valoresAlFinal",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      ctx.save();
      ctx.fillStyle = "#F1EEE9";
      ctx.font = "600 11px sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      chart.getDatasetMeta(0).data.forEach((barra, i) => {
        const b = barra as unknown as { x: number; y: number; base: number };
        ctx.fillText(textos[i] ?? "", Math.max(b.x, b.base) + 6, b.y);
      });
      ctx.restore();
    },
  };
}

export function BarChart({
  entries,
  unit = "moneda",
  detallado = false,
  axisTitle,
  pctEnBarra = false,
}: {
  entries: BarChartEntry[];
  unit?: "moneda" | "unidades";
  /** Valor al final de cada barra, eje con nombre y formato compacto, altura según cantidad de barras. */
  detallado?: boolean;
  axisTitle?: string;
  /** Con detallado: agrega el porcentaje del total al texto de cada barra (p. ej. medios de pago). */
  pctEnBarra?: boolean;
}) {
  if (entries.length === 0) {
    return <p className="empty">No hay datos todavía.</p>;
  }

  const data = {
    labels: entries.map((e) => (e.sublabel ? [e.label, e.sublabel] : e.label)),
    datasets: [
      {
        data: entries.map((e) => e.value),
        backgroundColor: entries.map((e) => (e.value < 0 ? "#E2685C" : "#FF914E")),
        borderRadius: 4,
      },
    ],
  };

  const textos = entries.map((e) => textoValor(e, unit, pctEnBarra));
  const margenDerecho = detallado ? Math.max(...textos.map((t) => t.length)) * 6.6 + 14 : 0;
  const altoPorBarra = entries.some((e) => e.sublabel) ? 46 : 34;

  const grafico = (
    <Bar
      data={data}
      plugins={detallado ? [pluginValores(textos)] : []}
      options={{
        indexAxis: "y" as const,
        responsive: true,
        maintainAspectRatio: !detallado,
        layout: detallado ? { padding: { right: margenDerecho } } : undefined,
        // Con barras en cero no hay dónde apuntar: alcanza con pasar por la fila.
        interaction: { mode: "nearest" as const, axis: "y" as const, intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const extra = entries[ctx.dataIndex]?.tooltip;
                if (extra) return extra;
                return unit === "unidades" ? `${ctx.parsed.x ?? 0} u.` : fmt(ctx.parsed.x ?? 0);
              },
            },
          },
        },
        scales: {
          x: {
            grid: { color: "#3E3E3E" },
            ticks: {
              color: "#ACA9A2",
              ...(detallado && unit === "moneda" ? { callback: (v: string | number) => fmtCompacto(Number(v)) } : {}),
            },
            title: detallado && axisTitle ? { display: true, text: axisTitle, color: "#ACA9A2" } : undefined,
          },
          y: {
            grid: { display: false },
            ticks: { color: "#F1EEE9" },
          },
        },
      }}
    />
  );

  if (!detallado) return grafico;
  return <div style={{ position: "relative", height: Math.max(220, entries.length * altoPorBarra + 70) }}>{grafico}</div>;
}
