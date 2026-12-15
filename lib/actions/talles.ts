"use server";

import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { revalidatePath } from "next/cache";

function revalidateTalles() {
  for (const path of ["/resumen", "/stock", "/ventas", "/proveedores", "/precios", "/cambios"]) revalidatePath(path);
}

/** Limpia y valida una lista de talles: sin vacíos, sin repetidos, máx. 12 caracteres cada uno. */
function limpiarTalles(talles: string[]): string[] {
  const resultado: string[] = [];
  for (const t of talles) {
    const talle = t.trim();
    if (!talle) continue;
    if (talle.length > 12) throw new Error(`El talle "${talle}" es demasiado largo (máximo 12 caracteres)`);
    if (talle.toLowerCase() === "único") continue; // "Único" se ofrece siempre, no hace falta cargarlo
    if (resultado.some((r) => r.toLowerCase() === talle.toLowerCase())) continue;
    resultado.push(talle);
  }
  return resultado;
}

function validarNombre(nombre: string): string {
  const n = nombre.trim().replace(/\s+/g, " ");
  if (!n) throw new Error("Ponele un nombre a la lista");
  if (n.length > 40) throw new Error("El nombre es demasiado largo (máximo 40 caracteres)");
  return n;
}

export async function crearListaTalles(nombre: string, talles: string[]) {
  await requireRole("admin");
  const n = validarNombre(nombre);
  const existente = await prisma.listaTalles.findFirst({ where: { nombre: { equals: n, mode: "insensitive" } } });
  if (existente) throw new Error(`Ya existe una lista llamada "${existente.nombre}"`);
  await prisma.listaTalles.create({ data: { nombre: n, talles: limpiarTalles(talles) } });
  revalidateTalles();
}

export async function renombrarListaTalles(id: string, nombre: string) {
  await requireRole("admin");
  const n = validarNombre(nombre);
  const otra = await prisma.listaTalles.findFirst({ where: { nombre: { equals: n, mode: "insensitive" }, NOT: { id } } });
  if (otra) throw new Error(`Ya existe una lista llamada "${otra.nombre}"`);
  await prisma.listaTalles.update({ where: { id }, data: { nombre: n } });
  revalidateTalles();
}

/** Guarda los talles de una lista exactamente en el orden recibido (sirve para agregar, quitar y reordenar). */
export async function guardarTallesLista(id: string, talles: string[]) {
  await requireRole("admin");
  await prisma.listaTalles.update({ where: { id }, data: { talles: limpiarTalles(talles) } });
  revalidateTalles();
}

export async function eliminarListaTalles(id: string) {
  await requireRole("admin");
  const lista = await prisma.listaTalles.findUnique({ where: { id }, include: { tipos: true } });
  if (!lista) return;
  if (lista.tipos.length > 0) {
    throw new Error(`No se puede borrar: la usan ${lista.tipos.map((t) => t.tipo).join(", ")}. Asignales otra lista primero.`);
  }
  if ((await prisma.listaTalles.count()) <= 1) throw new Error("Tiene que quedar al menos una lista de talles");
  await prisma.listaTalles.delete({ where: { id } });
  revalidateTalles();
}

/** Cambia qué lista usa un tipo de producto. No toca ningún producto ya cargado. */
export async function asignarListaATipo(tipo: string, listaId: string) {
  await requireRole("admin");
  const lista = await prisma.listaTalles.findUnique({ where: { id: listaId } });
  if (!lista) throw new Error("La lista no existe");
  await prisma.tipoTalles.upsert({ where: { tipo }, update: { listaId }, create: { tipo, listaId } });
  revalidateTalles();
}
