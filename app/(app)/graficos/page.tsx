import { requireRole } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { getGraficos, type MedidaGrafico } from "@/lib/reports";
import { GraficosView } from "./GraficosView";

const MEDIDAS: MedidaGrafico[] = ["unidades", "ganancia", "facturacion"];
const TOPS = [5, 10, 20];

function fechaISO(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default async function GraficosPage({
  searchParams,
}: {
  searchParams: Promise<{ desde?: string; hasta?: string; medida?: string; top?: string }>;
}) {
  await requireRole("admin");
  const { desde: desdeParam, hasta: hastaParam, medida: medidaParam, top: topParam } = await searchParams;

  // Mismo manejo de fechas que Rentabilidad, para que las cifras coincidan en el mismo período.
  const hoy = new Date();
  const hace30 = new Date(hoy.getTime() - 30 * 24 * 60 * 60 * 1000);
  const desde = desdeParam || fechaISO(hace30);
  const hasta = hastaParam || fechaISO(hoy);
  const medida = MEDIDAS.find((m) => m === medidaParam) ?? "unidades";
  const top = TOPS.find((t) => String(t) === topParam) ?? 10;

  const config = await getConfig();
  const data = await getGraficos(
    new Date(`${desde}T00:00:00`),
    new Date(`${hasta}T23:59:59.999`),
    config.tiposCalzado,
    medida,
    top,
    config.vendedores
  );
  return <GraficosView data={data} desde={desde} hasta={hasta} medida={medida} top={top} />;
}
