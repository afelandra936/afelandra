import { requireRole } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { getGraficos } from "@/lib/reports";
import { GraficosView } from "./GraficosView";

const PERIODOS: Record<string, number | null> = { "7": 7, "30": 30, "90": 90, todo: null };

export default async function GraficosPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  await requireRole("admin");
  const { periodo } = await searchParams;
  const key = periodo && periodo in PERIODOS ? periodo : "30";
  const config = await getConfig();
  const data = await getGraficos(PERIODOS[key], config.tiposCalzado);
  return <GraficosView data={data} periodoActivo={key} />;
}
