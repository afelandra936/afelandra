import "server-only";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";

export type ListaTallesDTO = { id: string; nombre: string; talles: string[]; tipos: string[] };
export type TipoConLista = { tipo: string; grupo: "Calzado" | "Accesorio"; listaId: string; explicita: boolean };

export type TallesData = {
  listas: ListaTallesDTO[];
  /** Todos los tipos de producto con la lista que les corresponde. */
  tipos: TipoConLista[];
  /** tipo -> talles de su lista, en el orden elegido. */
  tallesPorTipo: Record<string, string[]>;
};

/**
 * Lee las listas de talles y resuelve qué lista usa cada tipo. Un tipo sin asignación
 * explícita usa la lista que usan la mayoría de los tipos de su grupo (calzado / accesorio).
 * Si la base no tiene listas todavía (instalación nueva), las crea con las de Config.
 */
export async function getTallesData(): Promise<TallesData> {
  const config = await getConfig();
  let [listas, asignaciones] = await Promise.all([
    prisma.listaTalles.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.tipoTalles.findMany(),
  ]);

  if (listas.length === 0) {
    await prisma.listaTalles.createMany({
      skipDuplicates: true,
      data: [
        { id: "lista_calzado", nombre: "Calzado", talles: config.talles },
        { id: "lista_indumentaria", nombre: "Indumentaria", talles: config.tallesIndumentaria },
        { id: "lista_jeans", nombre: "Jeans", talles: config.tallesJeans },
      ],
    });
    [listas, asignaciones] = await Promise.all([
      prisma.listaTalles.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.tipoTalles.findMany(),
    ]);
  }

  const explicita = new Map(asignaciones.map((a) => [a.tipo, a.listaId]));
  const tiposGrupo: { tipo: string; grupo: "Calzado" | "Accesorio" }[] = [
    ...config.tiposCalzado.map((tipo) => ({ tipo, grupo: "Calzado" as const })),
    ...config.tiposAccesorio.map((tipo) => ({ tipo, grupo: "Accesorio" as const })),
  ];

  // Lista habitual de cada grupo: la que más tipos de ese grupo tienen asignada.
  const habitual = (grupo: "Calzado" | "Accesorio"): string => {
    const conteo = new Map<string, number>();
    for (const t of tiposGrupo.filter((x) => x.grupo === grupo)) {
      const id = explicita.get(t.tipo);
      if (id) conteo.set(id, (conteo.get(id) ?? 0) + 1);
    }
    const mejor = [...conteo.entries()].sort((a, b) => b[1] - a[1])[0];
    return mejor ? mejor[0] : listas[0].id;
  };
  const habitualPorGrupo = { Calzado: habitual("Calzado"), Accesorio: habitual("Accesorio") };

  const tipos: TipoConLista[] = tiposGrupo.map(({ tipo, grupo }) => {
    const id = explicita.get(tipo);
    return { tipo, grupo, listaId: id ?? habitualPorGrupo[grupo], explicita: Boolean(id) };
  });

  const porId = new Map(listas.map((l) => [l.id, l]));
  const tallesPorTipo: Record<string, string[]> = {};
  for (const t of tipos) tallesPorTipo[t.tipo] = porId.get(t.listaId)?.talles ?? [];

  return {
    listas: listas.map((l) => ({
      id: l.id,
      nombre: l.nombre,
      talles: l.talles,
      tipos: tipos.filter((t) => t.listaId === l.id).map((t) => t.tipo),
    })),
    tipos,
    tallesPorTipo,
  };
}

/** Compara dos talles según el orden de la lista; los que no están en ella van al final (numérico/alfabético). */
export function compararTallesEnLista(lista: string[], a: string, b: string): number {
  const ia = lista.indexOf(a);
  const ib = lista.indexOf(b);
  if (ia !== -1 || ib !== -1) return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
  const na = Number(a);
  const nb = Number(b);
  if (a !== "" && b !== "" && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return a.localeCompare(b, "es");
}
