import Link from "next/link";
import { fmt, fmtDate } from "@/lib/format";
import { BarChart } from "@/components/charts/BarChart";
import type { ChartEntry, GraficoEntry, MedidaGrafico } from "@/lib/reports";

function haceDiasISO(hoy: Date, n: number): string {
  return new Date(hoy.getTime() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const MEDIDAS: { key: MedidaGrafico; label: string }[] = [
  { key: "unidades", label: "Unidades vendidas" },
  { key: "ganancia", label: "Ganancia ($)" },
  { key: "facturacion", label: "Facturación ($)" },
];

/** Texto entre paréntesis del título: qué se está midiendo. */
function medidaEnTitulo(medida: MedidaGrafico, medios = false): string {
  if (medida === "unidades") return "unidades vendidas";
  if (medida === "ganancia") return "ganancia en $";
  return medios ? "monto cobrado en $" : "facturación en $";
}

function tituloEje(medida: MedidaGrafico, medios = false): string {
  if (medida === "unidades") return "Unidades vendidas";
  if (medida === "ganancia") return "Ganancia ($)";
  return medios ? "Monto cobrado ($)" : "Facturación ($)";
}

type Data = {
  masVendidos: GraficoEntry[];
  menosVendidos: GraficoEntry[];
  analisis: { productos: GraficoEntry[]; proveedores: GraficoEntry[]; medios: GraficoEntry[]; vendedores: GraficoEntry[] };
  capital: ChartEntry[];
  capitalTotal: number;
};

export function GraficosView({
  data,
  desde,
  hasta,
  medida,
  top,
}: {
  data: Data;
  desde: string;
  hasta: string;
  medida: MedidaGrafico;
  top: number;
}) {
  const hoy = new Date();
  const hoyISO = hoy.toISOString().slice(0, 10);
  const ATAJOS = [
    { key: "7", label: "7 días", desde: haceDiasISO(hoy, 7), hasta: hoyISO },
    { key: "30", label: "30 días", desde: haceDiasISO(hoy, 30), hasta: hoyISO },
    { key: "90", label: "90 días", desde: haceDiasISO(hoy, 90), hasta: hoyISO },
    { key: "todo", label: "Todo", desde: "2000-01-01", hasta: hoyISO },
  ];
  const atajoActivo = ATAJOS.find((o) => o.desde === desde && o.hasta === hasta)?.key ?? null;
  const unidadChart = medida === "unidades" ? "unidades" : "moneda";
  const todosEnCero = data.menosVendidos.length > 0 && data.menosVendidos.every((e) => e.value === 0);
  const href = (p: { desde?: string; hasta?: string; medida?: MedidaGrafico; top?: number }) =>
    `/graficos?desde=${p.desde ?? desde}&hasta=${p.hasta ?? hasta}&medida=${p.medida ?? medida}&top=${p.top ?? top}`;
  const periodo = `Mostrando del ${fmtDate(`${desde}T12:00:00`)} al ${fmtDate(`${hasta}T12:00:00`)}`;

  return (
    <div className="view active">
      <header className="view-head">
        <div>
          <h1>Gráficos</h1>
          <p>Qué se vende, qué no se mueve y cuánta plata hay parada en stock.</p>
        </div>
        <div style={{ display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
          <form action="/graficos" method="get" style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <input type="hidden" name="medida" value={medida} />
            <input type="hidden" name="top" value={top} />
            <div className="field">
              <label htmlFor="gf-desde">Desde</label>
              <input id="gf-desde" type="date" name="desde" defaultValue={desde} max={hasta} />
            </div>
            <div className="field">
              <label htmlFor="gf-hasta">Hasta</label>
              <input id="gf-hasta" type="date" name="hasta" defaultValue={hasta} min={desde} />
            </div>
            <button className="btn small" type="submit">Ver</button>
          </form>
          <div style={{ display: "flex", gap: 6 }}>
            {ATAJOS.map((o) => (
              <Link
                key={o.key}
                href={href({ desde: o.desde, hasta: o.hasta })}
                className={`btn small ${o.key === atajoActivo ? "" : "ghost"}`}
              >
                {o.label}
              </Link>
            ))}
          </div>
        </div>
      </header>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
        <span className="hint" style={{ margin: 0 }}>Medir:</span>
        {MEDIDAS.map((m) => (
          <Link key={m.key} href={href({ medida: m.key })} className={`btn small ${m.key === medida ? "" : "ghost"}`}>
            {m.label}
          </Link>
        ))}
        <span className="hint" style={{ margin: "0 0 0 12px" }}>Mostrar:</span>
        {[5, 10, 20].map((n) => (
          <Link key={n} href={href({ top: n })} className={`btn small ${n === top ? "" : "ghost"}`}>
            Top {n}
          </Link>
        ))}
      </div>
      <p className="hint" style={{ marginBottom: 16 }}>
        {periodo}. Al pasar el mouse por una barra ves siempre unidades, facturación y ganancia, y qué porcentaje del total del período
        representa. Los modelos se agrupan por nombre (todos los colores juntos), igual que en Rentabilidad.
      </p>

      <div className="cols-2">
        <div className="card">
          <h3 style={{ marginBottom: 4, fontSize: 14 }}>Lo más vendido ({medidaEnTitulo(medida)})</h3>
          <p className="hint" style={{ marginBottom: 12 }}>
            Ganancia = precio cobrado − costo guardado en cada venta; es la misma cuenta que &quot;Ganancia por producto&quot; de Rentabilidad.
          </p>
          <BarChart entries={data.masVendidos} unit={unidadChart} detallado axisTitle={tituloEje(medida)} />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 4, fontSize: 14 }}>Lo que menos se vende ({medidaEnTitulo(medida)})</h3>
          <p className="hint" style={{ marginBottom: 12 }}>
            Modelos con stock, incluidos los que no se vendieron nada en el período. Si hay empate, van primero los que más plata tienen
            parada (stock × costo).
            {todosEnCero && " Ninguno de estos vendió en el período, por eso las barras están vacías: mirá debajo del nombre cuánto stock y plata tiene cada uno."}
          </p>
          <BarChart entries={data.menosVendidos} unit={unidadChart} detallado axisTitle={tituloEje(medida)} />
        </div>
      </div>

      <div className="section-title">Análisis de ventas</div>
      <p className="hint" style={{ marginBottom: 12 }}>{periodo}.</p>
      <div className="cols-2">
        <div className="card">
          <h3 style={{ marginBottom: 12, fontSize: 14 }}>Top productos ({medidaEnTitulo(medida)})</h3>
          <BarChart entries={data.analisis.productos} unit={unidadChart} detallado axisTitle={tituloEje(medida)} />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 12, fontSize: 14 }}>Top proveedores ({medidaEnTitulo(medida)})</h3>
          <BarChart entries={data.analisis.proveedores} unit={unidadChart} detallado axisTitle={tituloEje(medida)} />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 4, fontSize: 14 }}>Medios de pago ({medidaEnTitulo(medida, true)})</h3>
          <p className="hint" style={{ marginBottom: 12 }}>
            Las ventas con pago dividido se reparten entre los medios usados, según lo que se pagó con cada uno.
          </p>
          <BarChart entries={data.analisis.medios} unit={unidadChart} detallado pctEnBarra axisTitle={tituloEje(medida, true)} />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 4, fontSize: 14 }}>Top vendedores ({medidaEnTitulo(medida)})</h3>
          <p className="hint" style={{ marginBottom: 12 }}>
            Se agrupan sin distinguir mayúsculas ni espacios de más: &quot;ANA&quot; y &quot;Ana&quot; son la misma persona.
          </p>
          <BarChart entries={data.analisis.vendedores} unit={unidadChart} detallado axisTitle={tituloEje(medida)} />
        </div>
      </div>

      <div className="section-title">Capital invertido en stock</div>
      <div className="card">
        <p className="hint" style={{ marginBottom: 12 }}>
          Cantidad en stock × costo. Total: <strong>{fmt(data.capitalTotal)}</strong> (coincide con el valor de stock). Muestra el stock
          de hoy, por eso <strong>no depende del período elegido</strong> arriba.
        </p>
        <BarChart entries={data.capital} detallado axisTitle="Capital a costo ($)" />
      </div>
    </div>
  );
}
