"use server";

import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { getTallesData, compararTallesEnLista } from "@/lib/talles";
import { toNumber } from "@/lib/format";
import { getConfig, getCoeficientesPorMarca } from "@/lib/config";
import { MEDIOS, precioUnitario, resolverCoeficientes } from "@/lib/pricing";
import { registrarAuditoria } from "@/lib/actions/auditoria";
import { revalidatePath } from "next/cache";

type TalleInput = { talle: string; stock: number; codigo?: string };

export type ProductoBusqueda = {
  id: string;
  nombre: string;
  color: string;
  talle: string;
  marca: string;
  costo: number;
  stock: number;
  codigo: string | null;
  observaciones: string | null;
};

function aBusqueda(p: {
  id: string;
  nombre: string;
  color: string;
  talle: string;
  marca: string;
  costo: unknown;
  stock: number;
  codigo: string | null;
  observaciones: string | null;
}): ProductoBusqueda {
  return {
    id: p.id,
    nombre: p.nombre,
    color: p.color,
    talle: p.talle,
    marca: p.marca,
    costo: toNumber(p.costo as never),
    stock: p.stock,
    codigo: p.codigo,
    observaciones: p.observaciones,
  };
}

/** Búsqueda server-side para el autocompletado de Ventas: no manda el catálogo entero al cliente. */
export async function buscarProductos(query: string): Promise<ProductoBusqueda[]> {
  await requireRole("admin", "empleada");
  const q = query.trim();
  if (!q) return [];

  const productos = await prisma.producto.findMany({
    where: { nombre: { contains: q, mode: "insensitive" }, stock: { gt: 0 } },
    orderBy: { nombre: "asc" },
    take: 15,
  });
  return productos.map(aBusqueda);
}

export async function buscarProductoPorCodigo(codigo: string): Promise<ProductoBusqueda | null> {
  await requireRole("admin", "empleada");
  const c = codigo.trim();
  if (!c) return null;

  const producto = await prisma.producto.findUnique({ where: { codigo: c } });
  return producto ? aBusqueda(producto) : null;
}

export type PrecioBusqueda = {
  id: string;
  nombre: string;
  color: string;
  talle: string;
  marca: string;
  stock: number;
  codigo: string | null;
  observaciones: string | null;
  precios: { medio: string; precio: number }[];
};

/**
 * Búsqueda para la pestaña Precios: por nombre, color, código de barras u observaciones,
 * sin filtrar por stock (así también sirve para avisar "no hay talle"). Devuelve el precio
 * ya calculado en todos los medios de pago — nunca el costo, esta pantalla es para
 * Vendedor también y el costo tiene que seguir siendo solo de admin.
 */
export async function buscarVariantesPrecios(query: string): Promise<PrecioBusqueda[]> {
  await requireRole("admin", "empleada");
  const q = query.trim();
  if (!q) return [];

  const [productos, config, coeficientesPorMarca] = await Promise.all([
    prisma.producto.findMany({
      where: {
        OR: [
          { nombre: { contains: q, mode: "insensitive" } },
          { color: { contains: q, mode: "insensitive" } },
          { codigo: { contains: q, mode: "insensitive" } },
          { observaciones: { contains: q, mode: "insensitive" } },
        ],
      },
      orderBy: { nombre: "asc" },
      take: 30,
    }),
    getConfig(),
    getCoeficientesPorMarca(),
  ]);

  return productos.map((p) => {
    const coef = resolverCoeficientes(p.marca, config, coeficientesPorMarca);
    return {
      id: p.id,
      nombre: p.nombre,
      color: p.color,
      talle: p.talle,
      marca: p.marca,
      stock: p.stock,
      codigo: p.codigo,
      observaciones: p.observaciones,
      precios: MEDIOS.map((medio) => ({ medio, precio: precioUnitario(p.costo, medio, coef) })),
    };
  });
}

/** Paso 1 de Ventas: nombres de modelo que coinciden con la búsqueda, con stock disponible. */
export async function buscarModelos(query: string): Promise<string[]> {
  await requireRole("admin", "empleada");
  const q = query.trim();
  if (!q) return [];

  const productos = await prisma.producto.findMany({
    where: { nombre: { contains: q, mode: "insensitive" }, stock: { gt: 0 } },
    select: { nombre: true },
    distinct: ["nombre"],
    orderBy: { nombre: "asc" },
    take: 15,
  });
  return productos.map((p) => p.nombre);
}

/**
 * Paso 2 de Ventas: colores disponibles de un modelo, con el stock total de cada uno.
 * Agrupa por color recortado (trim) para no mostrar como "colores" distintos filas que
 * solo difieren en un espacio de más — el mismo tipo de dato sucio que ya se vio en
 * nombres de producto (ver fix de actualizarCostoTodosTalles).
 */
export async function buscarColoresPorModelo(nombre: string): Promise<{ color: string; stock: number }[]> {
  await requireRole("admin", "empleada");
  const productos = await prisma.producto.findMany({
    where: { nombre, stock: { gt: 0 } },
    select: { color: true, stock: true },
  });

  const mapa = new Map<string, number>();
  for (const p of productos) {
    const key = p.color.trim();
    mapa.set(key, (mapa.get(key) ?? 0) + p.stock);
  }
  return [...mapa.entries()]
    .map(([color, stock]) => ({ color, stock }))
    .sort((a, b) => a.color.localeCompare(b.color, "es"));
}

/** Paso 3 de Ventas: variantes de talle de un modelo+color, ordenadas por talle. */
export async function buscarVariantesPorModeloColor(nombre: string, color: string): Promise<ProductoBusqueda[]> {
  await requireRole("admin", "empleada");
  const colorTrim = color.trim();
  const productos = await prisma.producto.findMany({ where: { nombre, stock: { gt: 0 } } });
  const filtrados = productos.filter((p) => p.color.trim() === colorTrim);
  const { tallesPorTipo } = await getTallesData();
  return filtrados
    .sort((a, b) => compararTallesEnLista(tallesPorTipo[a.tipo] ?? [], a.talle, b.talle))
    .map(aBusqueda);
}

// ---------- Búsqueda para Remitos: igual que la de Ventas, pero sin filtrar por stock>0
// (acá el caso típico es justamente reponer un modelo agotado). ----------

/** Paso 1 de Remitos: nombres de modelo que coinciden con la búsqueda, sin importar el stock. */
export async function buscarModelosParaRemito(query: string): Promise<string[]> {
  await requireRole("admin");
  const q = query.trim();
  if (!q) return [];

  const productos = await prisma.producto.findMany({
    where: { nombre: { contains: q, mode: "insensitive" } },
    select: { nombre: true },
    distinct: ["nombre"],
    orderBy: { nombre: "asc" },
    take: 15,
  });
  return productos.map((p) => p.nombre);
}

/** Paso 2 de Remitos: colores existentes de un modelo, con su stock actual (puede ser 0). */
export async function buscarColoresParaRemito(nombre: string): Promise<{ color: string; stock: number }[]> {
  await requireRole("admin");
  const productos = await prisma.producto.findMany({
    where: { nombre },
    select: { color: true, stock: true },
  });

  const mapa = new Map<string, number>();
  for (const p of productos) {
    const key = p.color.trim();
    mapa.set(key, (mapa.get(key) ?? 0) + p.stock);
  }
  return [...mapa.entries()]
    .map(([color, stock]) => ({ color, stock }))
    .sort((a, b) => a.color.localeCompare(b.color, "es"));
}

/** Paso 3 de Remitos: variantes de talle existentes de un modelo+color (puede ser lista vacía si el talle es nuevo). */
export async function buscarVariantesParaRemito(nombre: string, color: string): Promise<ProductoBusqueda[]> {
  await requireRole("admin");
  const colorTrim = color.trim();
  const productos = await prisma.producto.findMany({ where: { nombre } });
  const filtrados = productos.filter((p) => p.color.trim() === colorTrim);
  const { tallesPorTipo } = await getTallesData();
  return filtrados
    .sort((a, b) => compararTallesEnLista(tallesPorTipo[a.tipo] ?? [], a.talle, b.talle))
    .map(aBusqueda);
}

/** Tipo y marca de un modelo ya existente, para pre-completar un talle nuevo de ese mismo modelo. */
export async function obtenerInfoModelo(nombre: string): Promise<{ tipo: string; marca: string } | null> {
  await requireRole("admin");
  const producto = await prisma.producto.findFirst({ where: { nombre }, select: { tipo: true, marca: true } });
  return producto ?? null;
}

export async function crearProducto(data: {
  nombre: string;
  tipo: string;
  color: string;
  marca: string;
  proveedorNombre?: string;
  costo: number;
  stockMin: number;
  observaciones?: string;
  talles: TalleInput[];
}) {
  await requireRole("admin");

  if (!data.nombre.trim()) throw new Error("El nombre es obligatorio");
  if (data.talles.length === 0) throw new Error("Elegí al menos un talle");
  if (!(data.costo > 0)) throw new Error("El costo debe ser mayor a 0");

  let proveedorId: string | undefined;
  if (data.proveedorNombre?.trim()) {
    const proveedor = await prisma.proveedor.upsert({
      where: { nombre: data.proveedorNombre.trim() },
      update: {},
      create: { nombre: data.proveedorNombre.trim() },
    });
    proveedorId = proveedor.id;
  }

  for (const t of data.talles) {
    if (t.codigo) {
      const exists = await prisma.producto.findUnique({ where: { codigo: t.codigo } });
      if (exists) throw new Error(`El código ${t.codigo} ya está en uso`);
    }
  }

  await prisma.producto.createMany({
    data: data.talles.map((t) => ({
      nombre: data.nombre.trim(),
      tipo: data.tipo,
      color: data.color.trim(),
      marca: data.marca.trim(),
      proveedorId,
      talle: t.talle === "Único" ? "" : t.talle,
      costo: data.costo,
      stock: t.stock,
      stockMin: data.stockMin,
      codigo: t.codigo || null,
      observaciones: data.observaciones?.trim() || null,
    })),
  });

  revalidatePath("/stock");
}

export async function actualizarProducto(
  id: string,
  data: Partial<{
    nombre: string;
    tipo: string;
    marca: string;
    color: string;
    talle: string;
    codigo: string | null;
    costo: number;
    stock: number;
    stockMin: number;
    observaciones: string | null;
  }>
) {
  await requireRole("admin");

  if (data.nombre !== undefined && !data.nombre.trim()) {
    throw new Error("El nombre es obligatorio");
  }
  if (data.codigo) {
    const existente = await prisma.producto.findFirst({ where: { codigo: data.codigo, NOT: { id } } });
    if (existente) throw new Error(`El código ${data.codigo} ya está en uso`);
  }

  await prisma.producto.update({
    where: { id },
    data: { ...data, nombre: data.nombre?.trim(), talle: data.talle === "Único" ? "" : data.talle },
  });
  revalidatePath("/stock");
}

/**
 * Aplica un costo a un conjunto puntual de productos (todas las variantes de talle
 * de un mismo modelo). Recibe los IDs explícitos en vez de buscar por nombre: así no
 * depende de que el texto del nombre coincida exactamente entre filas (mayúsculas,
 * espacios) — se actualiza exactamente lo que el usuario ve agrupado en la tabla.
 */
export async function actualizarCostoTodosTalles(ids: string[], costo: number) {
  await requireRole("admin");
  if (!(costo > 0)) throw new Error("El costo debe ser mayor a 0");
  if (ids.length === 0) return;

  await prisma.producto.updateMany({ where: { id: { in: ids } }, data: { costo } });
  revalidatePath("/stock");
}

export async function sumarStock(productoId: string, cantidad: number) {
  await requireRole("admin", "empleada");
  if (!(cantidad > 0)) throw new Error("Cantidad inválida");

  await prisma.producto.update({
    where: { id: productoId },
    data: { stock: { increment: Math.round(cantidad) } },
  });
  revalidatePath("/stock");
}

export async function eliminarProducto(id: string, responsable: string) {
  await requireRole("admin");
  let eliminado;
  try {
    eliminado = await prisma.producto.delete({ where: { id } });
  } catch {
    throw new Error("No se puede eliminar: el producto tiene ventas o cambios asociados");
  }
  await registrarAuditoria(
    "Producto",
    id,
    `${eliminado.nombre}${eliminado.color ? ` · ${eliminado.color}` : ""}${eliminado.talle ? ` · Talle ${eliminado.talle}` : ""}`,
    responsable
  );
  revalidatePath("/stock");
}

export type DuplicadoProducto = {
  id: string;
  nombre: string;
  color: string;
  talle: string;
  codigo: string | null;
  createdAt: string;
};

/**
 * Para la advertencia (no bloqueante) al cargar o renombrar un producto: qué ya existe con
 * ese nombre, y qué ya usa alguno de esos códigos de barras. excluirId evita que un
 * producto se marque como duplicado de sí mismo al editarlo.
 */
export async function buscarDuplicadosProducto(data: {
  nombre?: string;
  codigos: string[];
  excluirId?: string;
}): Promise<{ porNombre: DuplicadoProducto[]; porCodigo: DuplicadoProducto[] }> {
  await requireRole("admin");
  const nombre = data.nombre?.trim();
  const codigos = data.codigos.map((c) => c.trim()).filter(Boolean);
  const excluir = data.excluirId ? { NOT: { id: data.excluirId } } : {};

  const aDTO = (p: { id: string; nombre: string; color: string; talle: string; codigo: string | null; createdAt: Date }): DuplicadoProducto => ({
    id: p.id,
    nombre: p.nombre,
    color: p.color,
    talle: p.talle,
    codigo: p.codigo,
    createdAt: p.createdAt.toISOString(),
  });

  const [porNombre, porCodigo] = await Promise.all([
    nombre
      ? prisma.producto.findMany({
          where: { nombre: { equals: nombre, mode: "insensitive" }, ...excluir },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 30,
        })
      : Promise.resolve([]),
    codigos.length > 0
      ? prisma.producto.findMany({ where: { codigo: { in: codigos }, ...excluir }, take: 30 })
      : Promise.resolve([]),
  ]);

  return { porNombre: porNombre.map(aDTO), porCodigo: porCodigo.map(aDTO) };
}

/**
 * Agrega un talle que todavia no existe para un modelo+color ya cargado, con su stock
 * inicial. Lo puede usar la empleada: los datos del producto (costo, marca, proveedor,
 * tipo, minimo, observaciones) se copian de una variante existente del mismo color,
 * asi que ella no necesita ver ni tipear el costo.
 */
export async function agregarTalle(baseId: string, talle: string, cantidad: number) {
  await requireRole("admin", "empleada");
  const cant = Math.round(cantidad);
  if (!(cant > 0)) throw new Error("La cantidad tiene que ser mayor a 0");
  const talleDB = talle.trim() === "Único" ? "" : talle.trim();
  if (talle.trim() === "") throw new Error("Elegí un talle");

  const base = await prisma.producto.findUnique({ where: { id: baseId } });
  if (!base) throw new Error("No se encontró el producto de referencia");

  const existente = await prisma.producto.findFirst({
    where: { nombre: base.nombre, color: base.color, talle: { equals: talleDB, mode: "insensitive" } },
  });
  if (existente) throw new Error(`El talle ${talle.trim()} ya existe en este color — usá "+ Stock" para sumarle`);

  await prisma.producto.create({
    data: {
      nombre: base.nombre,
      tipo: base.tipo,
      color: base.color,
      marca: base.marca,
      proveedorId: base.proveedorId,
      talle: talleDB,
      costo: base.costo,
      stock: cant,
      stockMin: base.stockMin,
      observaciones: base.observaciones,
    },
  });
  revalidatePath("/stock");
}
