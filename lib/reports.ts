import { prisma } from "@/lib/prisma";
import { fmt, toNumber } from "@/lib/format";
import { getConfig } from "@/lib/config";

export type ChartEntry = { label: string; value: number };

/** Agrupa nombres sin distinguir mayúsculas ni espacios de más ("ANA", "Ana", " ana "). */
export function claveNombre(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Nombre a mostrar para un grupo de variantes: el cargado en Configuración si existe; si no, la grafía más usada. */
function nombreCanonico(clave: string, variantes: Map<string, number>, oficiales: string[]): string {
  const oficial = oficiales.find((o) => claveNombre(o) === clave);
  if (oficial) return oficial.trim().replace(/\s+/g, " ");
  let mejor = clave;
  let max = -1;
  for (const [nombre, n] of variantes) {
    if (n > max) {
      max = n;
      mejor = nombre;
    }
  }
  return mejor.trim().replace(/\s+/g, " ");
}

export async function getRentabilidad(desde: Date, hasta: Date) {
  const where = { fecha: { gte: desde, lte: hasta } };
  const ventas = await prisma.venta.findMany({
    where,
    select: { nombre: true, proveedor: true, cantidad: true, precioVenta: true, costoUnitario: true },
  });

  let ventasTotales = 0;
  let costoMercaderia = 0;
  const porProducto = new Map<string, number>();
  const porProveedor = new Map<string, number>();

  for (const v of ventas) {
    const precioVenta = toNumber(v.precioVenta);
    const costoUnitario = toNumber(v.costoUnitario);
    const ingreso = precioVenta * v.cantidad;
    const costo = costoUnitario * v.cantidad;
    const ganancia = ingreso - costo;

    ventasTotales += ingreso;
    costoMercaderia += costo;
    porProducto.set(v.nombre, (porProducto.get(v.nombre) ?? 0) + ganancia);
    if (v.proveedor) porProveedor.set(v.proveedor, (porProveedor.get(v.proveedor) ?? 0) + ganancia);
  }

  const ganancia = ventasTotales - costoMercaderia;
  const margen = ventasTotales > 0 ? (ganancia / ventasTotales) * 100 : 0;

  return {
    ventasTotales,
    costoMercaderia,
    ganancia,
    margen,
    porProducto: [...porProducto.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value })),
    porProveedor: [...porProveedor.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value })),
  };
}

const MEDIOS_COMISION = new Set(["Efectivo", "Transferencia"]);

export type ComisionVendedor = { vendedor: string; totalComision: number; totalGeneral: number };

/** Vendido por cada vendedor, separando lo cobrado en efectivo/transferencia (base de comisión) del resto. */
export async function getComisionesVendedores(desde: Date, hasta: Date): Promise<ComisionVendedor[]> {
  const where = { fecha: { gte: desde, lte: hasta } };
  const ventas = await prisma.venta.findMany({
    where,
    select: { vendedor: true, cantidad: true, precioVenta: true, pagos: { select: { medio: true, monto: true } } },
  });

  const oficiales = (await getConfig()).vendedores;
  const variantes = new Map<string, Map<string, number>>();
  const porVendedor = new Map<string, ComisionVendedor>();
  for (const v of ventas) {
    const clave = claveNombre(v.vendedor);
    const vs = variantes.get(clave) ?? new Map<string, number>();
    vs.set(v.vendedor, (vs.get(v.vendedor) ?? 0) + 1);
    variantes.set(clave, vs);
    const entry = porVendedor.get(clave) ?? { vendedor: v.vendedor, totalComision: 0, totalGeneral: 0 };
    entry.totalGeneral += toNumber(v.precioVenta) * v.cantidad;
    for (const pago of v.pagos) {
      if (MEDIOS_COMISION.has(pago.medio)) entry.totalComision += toNumber(pago.monto);
    }
    porVendedor.set(clave, entry);
  }
  for (const [clave, entry] of porVendedor) entry.vendedor = nombreCanonico(clave, variantes.get(clave)!, oficiales);

  return [...porVendedor.values()].sort((a, b) => b.totalComision - a.totalComision);
}

export type VentaPorDia = { fecha: string; porMedio: Record<string, number>; total: number };

/**
 * Total vendido por día, desglosado por medio de pago (incluye la parte de cada medio
 * en ventas divididas). Los pagos con voucher no cuentan acá (esa plata ya entró el día
 * que se vendió el voucher); en cambio, la venta de un voucher sí, por su propio medio.
 */
export async function getVentasPorDia(desde: Date, hasta: Date): Promise<VentaPorDia[]> {
  const where = { fecha: { gte: desde, lte: hasta } };
  const [ventas, vouchers] = await Promise.all([
    prisma.venta.findMany({
      where,
      select: { fecha: true, pagos: { select: { medio: true, monto: true } } },
    }),
    prisma.voucher.findMany({ where, select: { fecha: true, medioPago: true, montoInicial: true } }),
  ]);

  const porDia = new Map<string, Record<string, number>>();
  for (const v of ventas) {
    const key = v.fecha.toISOString().slice(0, 10);
    const entry = porDia.get(key) ?? {};
    for (const pago of v.pagos) {
      if (pago.medio === "Voucher") continue;
      entry[pago.medio] = (entry[pago.medio] ?? 0) + toNumber(pago.monto);
    }
    porDia.set(key, entry);
  }
  for (const v of vouchers) {
    const key = v.fecha.toISOString().slice(0, 10);
    const entry = porDia.get(key) ?? {};
    entry[v.medioPago] = (entry[v.medioPago] ?? 0) + toNumber(v.montoInicial);
    porDia.set(key, entry);
  }

  return [...porDia.entries()]
    .map(([fecha, porMedio]) => ({
      fecha,
      porMedio,
      total: Object.values(porMedio).reduce((acc, v) => acc + v, 0),
    }))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
}

/** Tipos que cuentan como Indumentaria en el gráfico de capital invertido; el resto de
 * lo que no es calzado (carteras, cintos, etc.) va como Accesorios, así las tres
 * categorías suman exactamente el valor total de stock. */
const TIPOS_INDUMENTARIA = new Set(["Indumentaria", "Remera", "Jeans", "Camperas"]);

export type MedidaGrafico = "unidades" | "ganancia" | "facturacion";

type Metricas = { unidades: number; facturacion: number; ganancia: number };
const CERO: Metricas = { unidades: 0, facturacion: 0, ganancia: 0 };

export type GraficoEntry = ChartEntry & {
  /** Segunda línea bajo el nombre (p. ej. stock y plata parada). */
  sublabel?: string;
  /** Porcentaje que representa sobre el total del período (de la medida elegida). */
  pct?: number;
  /** Líneas del tooltip: siempre unidades, facturación y ganancia (+ porcentaje). */
  tooltip: string[];
};

const NOMBRE_MEDIDA: Record<MedidaGrafico, string> = { unidades: "unidades", ganancia: "ganancia", facturacion: "facturación" };

function fmtUnidades(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

function lineasTooltip(m: Metricas, medida: MedidaGrafico, total: Metricas, extra?: string[]): { pct: number; tooltip: string[] } {
  const pct = total[medida] !== 0 ? (m[medida] / total[medida]) * 100 : 0;
  return {
    pct,
    tooltip: [
      `Unidades vendidas: ${fmtUnidades(m.unidades)}`,
      `Facturación: ${fmt(m.facturacion)}`,
      `Ganancia: ${fmt(m.ganancia)}`,
      `Representa el ${pct.toFixed(1).replace(".", ",")}% de la ${NOMBRE_MEDIDA[medida]} total del período`,
      ...(extra ?? []),
    ],
  };
}

function sumar(acc: Metricas, m: Metricas, peso = 1) {
  acc.unidades += m.unidades * peso;
  acc.facturacion += m.facturacion * peso;
  acc.ganancia += m.ganancia * peso;
}

type Grupo = { m: Metricas; variantes: Map<string, number> };

function agregar(grupos: Map<string, Grupo>, clave: string, nombreOriginal: string, m: Metricas, peso = 1) {
  const g = grupos.get(clave) ?? { m: { ...CERO }, variantes: new Map<string, number>() };
  sumar(g.m, m, peso);
  g.variantes.set(nombreOriginal, (g.variantes.get(nombreOriginal) ?? 0) + 1);
  grupos.set(clave, g);
}

function rankear(grupos: Map<string, Grupo>, oficiales: string[], medida: MedidaGrafico, top: number, total: Metricas): GraficoEntry[] {
  return [...grupos.entries()]
    .map(([clave, g]) => ({ nombre: nombreCanonico(clave, g.variantes, oficiales), m: g.m }))
    .sort((a, b) => b.m[medida] - a.m[medida] || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, top)
    .map(({ nombre, m }) => {
      const { pct, tooltip } = lineasTooltip(m, medida, total);
      return { label: nombre, value: m[medida], pct, tooltip };
    });
}

/**
 * Rankings y análisis por modelo / proveedor / vendedor / medio de pago en [desde, hasta].
 * Ganancia = (precio cobrado − costo guardado en la venta) × cantidad: la misma cuenta que
 * "Ganancia por producto" de Rentabilidad. Los vendedores se agrupan sin distinguir
 * mayúsculas ni espacios; en los medios de pago, una venta con pago dividido se reparte
 * entre los medios usados en proporción a lo que se pagó con cada uno. El capital
 * invertido es el stock de hoy y no depende del período.
 */
export async function getGraficos(
  desde: Date,
  hasta: Date,
  tiposCalzado: string[],
  medida: MedidaGrafico,
  top: number,
  vendedoresOficiales: string[]
) {
  const [ventas, productos] = await Promise.all([
    prisma.venta.findMany({
      where: { fecha: { gte: desde, lte: hasta } },
      select: {
        nombre: true,
        proveedor: true,
        vendedor: true,
        medioPago: true,
        cantidad: true,
        precioVenta: true,
        costoUnitario: true,
        pagos: { select: { medio: true, monto: true } },
      },
    }),
    prisma.producto.findMany({ select: { nombre: true, tipo: true, stock: true, costo: true } }),
  ]);

  const total: Metricas = { ...CERO };
  const vendido = new Map<string, Metricas>();
  const porProveedor = new Map<string, Grupo>();
  const porVendedor = new Map<string, Grupo>();
  const porMedio = new Map<string, Grupo>();

  for (const v of ventas) {
    const ingreso = toNumber(v.precioVenta) * v.cantidad;
    const costo = toNumber(v.costoUnitario) * v.cantidad;
    const m: Metricas = { unidades: v.cantidad, facturacion: ingreso, ganancia: ingreso - costo };
    sumar(total, m);

    const modelo = vendido.get(v.nombre) ?? { ...CERO };
    sumar(modelo, m);
    vendido.set(v.nombre, modelo);

    if (v.proveedor) agregar(porProveedor, v.proveedor, v.proveedor, m);
    agregar(porVendedor, claveNombre(v.vendedor), v.vendedor, m);

    // Pago dividido: se reparte entre los medios usados, en proporción al monto de cada uno.
    const montos = v.pagos.map((p) => ({ medio: p.medio, monto: toNumber(p.monto) }));
    const suma = montos.reduce((acc, p) => acc + p.monto, 0);
    if (montos.length === 0 || suma <= 0) agregar(porMedio, v.medioPago, v.medioPago, m);
    else for (const p of montos) agregar(porMedio, p.medio, p.medio, m, p.monto / suma);
  }

  const stockPorModelo = new Map<string, { stock: number; capital: number }>();
  const calzado = new Set(tiposCalzado);
  let capitalCalzado = 0;
  let capitalIndumentaria = 0;
  let capitalAccesorios = 0;
  for (const p of productos) {
    const valor = p.stock * toNumber(p.costo);
    const s = stockPorModelo.get(p.nombre) ?? { stock: 0, capital: 0 };
    s.stock += p.stock;
    s.capital += valor;
    stockPorModelo.set(p.nombre, s);
    if (calzado.has(p.tipo)) capitalCalzado += valor;
    else if (TIPOS_INDUMENTARIA.has(p.tipo)) capitalIndumentaria += valor;
    else capitalAccesorios += valor;
  }

  const porModelo = new Map<string, Grupo>();
  for (const [nombre, m] of vendido) porModelo.set(nombre, { m, variantes: new Map([[nombre, 1]]) });
  const masVendidos = rankear(porModelo, [], medida, top, total);

  // Menos vendidos: modelos con stock (aunque no se hayan vendido nada en el período).
  // Ante igualdad —por ejemplo todos en 0 ventas— primero los que más plata tienen parada.
  const menosVendidos: GraficoEntry[] = [...stockPorModelo.entries()]
    .filter(([, s]) => s.stock > 0)
    .map(([nombre, s]) => ({ nombre, s, m: vendido.get(nombre) ?? CERO }))
    .sort((a, b) => a.m[medida] - b.m[medida] || b.s.capital - a.s.capital || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, top)
    .map(({ nombre, s, m }) => {
      const { pct, tooltip } = lineasTooltip(m, medida, total, [`En stock: ${s.stock} u. (${fmt(s.capital)} a costo)`]);
      return { label: nombre, value: m[medida], pct, sublabel: `${s.stock} u. en stock · ${fmt(s.capital)} parados`, tooltip };
    });

  return {
    masVendidos,
    menosVendidos,
    analisis: {
      productos: masVendidos,
      proveedores: rankear(porProveedor, [], medida, top, total),
      medios: rankear(porMedio, [], medida, top, total),
      vendedores: rankear(porVendedor, vendedoresOficiales, medida, top, total),
    },
    capital: [
      { label: "Calzado", value: capitalCalzado },
      { label: "Indumentaria", value: capitalIndumentaria },
      { label: "Accesorios", value: capitalAccesorios },
    ],
    capitalTotal: capitalCalzado + capitalIndumentaria + capitalAccesorios,
  };
}
