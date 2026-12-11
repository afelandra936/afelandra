import Link from "next/link";
import { fmt } from "@/lib/format";
import { BarChart } from "@/components/charts/BarChart";
import type { ChartEntry } from "@/lib/reports";

const OPCIONES = [
  { key: "7", label: "7 días" },
  { key: "30", label: "30 días" },
  { key: "90", label: "90 días" },
  { key: "todo", label: "Todo" },
];

export function GraficosView({
  data,
  periodoActivo,
}: {
  data: { masVendidos: ChartEntry[]; menosVendidos: ChartEntry[]; capital: ChartEntry[]; capitalTotal: number };
  periodoActivo: string;
}) {
  return (
    <div className="view active">
      <header className="view-head">
        <div>
          <h1>Gráficos</h1>
          <p>Qué se vende, qué no se mueve y cuánta plata hay parada en stock.</p>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {OPCIONES.map((o) => (
            <Link key={o.key} href={`/graficos?periodo=${o.key}`} className={`btn small ${o.key === periodoActivo ? "" : "ghost"}`}>
              {o.label}
            </Link>
          ))}
        </div>
      </header>

      <div className="cols-2">
        <div className="card">
          <h3 style={{ marginBottom: 12, fontSize: 14 }}>Lo más vendido (unidades)</h3>
          <BarChart entries={data.masVendidos} unit="unidades" />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 4, fontSize: 14 }}>Lo que menos se vende (unidades)</h3>
          <p className="hint" style={{ marginBottom: 12 }}>
            Modelos con stock, incluidos los que no se vendieron nada en el período.
          </p>
          <BarChart entries={data.menosVendidos} unit="unidades" />
        </div>
      </div>

      <div className="section-title">Capital invertido en stock</div>
      <div className="card">
        <p className="hint" style={{ marginBottom: 12 }}>
          Cantidad en stock × costo. Total: <strong>{fmt(data.capitalTotal)}</strong> (coincide con el valor de stock). No depende del
          período.
        </p>
        <BarChart entries={data.capital} />
      </div>
    </div>
  );
}
