import { prisma } from "@/lib/prisma";
import { toNumber } from "@/lib/format";

export type ChartEntry = { label: string; value: number };

function topN(map: Map<string, number>, n: number): ChartEntry[] {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([label, value]) => ({ label, value }));
}

export async function getVentasCharts() {
  const ventas = await prisma.venta.findMany({
    select: {
      nombre: true,
      proveedor: true,
      vendedor: true,
      cantidad: true,
      precioVenta: true,
      pagos: { select: { medio: true, monto: true } },
    },
  });

  const porProducto = new Map<string, number>();
  const porProveedor = new Map<string, number>();
  const porVendedor = new Map<string, number>();
  const porMedio = new Map<string, number>();

  for (const v of ventas) {
    porProducto.set(v.nombre, (porProducto.get(v.nombre) ?? 0) + v.cantidad);
    if (v.proveedor) porProveedor.set(v.proveedor, (porProveedor.get(v.proveedor) ?? 0) + v.cantidad);
    const total = toNumber(v.precioVenta) * v.cantidad;
    porVendedor.set(v.vendedor, (porVendedor.get(v.vendedor) ?? 0) + total);
    for (const pago of v.pagos) {
      porMedio.set(pago.medio, (porMedio.get(pago.medio) ?? 0) + toNumber(pago.monto));
    }
  }

  return {
    topProductos: topN(porProducto, 6),
    topProveedores: topN(porProveedor, 6),
    medios: topN(porMedio, 8),
    vendedores: topN(porVendedor, 8),
  };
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

  const porVendedor = new Map<string, ComisionVendedor>();
  for (const v of ventas) {
    const entry = porVendedor.get(v.vendedor) ?? { vendedor: v.vendedor, totalComision: 0, totalGeneral: 0 };
    entry.totalGeneral += toNumber(v.precioVenta) * v.cantidad;
    for (const pago of v.pagos) {
      if (MEDIOS_COMISION.has(pago.medio)) entry.totalComision += toNumber(pago.monto);
    }
    porVendedor.set(v.vendedor, entry);
  }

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

export async function getGraficos(dias: number | null, tiposCalzado: string[]) {
  const desde = dias ? new Date(Date.now() - dias * 24 * 60 * 60 * 1000) : null;
  const [ventas, productos] = await Promise.all([
    prisma.venta.findMany({
      where: desde ? { fecha: { gte: desde } } : {},
      select: { nombre: true, cantidad: true },
    }),
    prisma.producto.findMany({ select: { nombre: true, tipo: true, stock: true, costo: true } }),
  ]);

  const vendidas = new Map<string, number>();
  for (const v of ventas) vendidas.set(v.nombre, (vendidas.get(v.nombre) ?? 0) + v.cantidad);

  const stockPorModelo = new Map<string, number>();
  const calzado = new Set(tiposCalzado);
  let capitalCalzado = 0;
  let capitalIndumentaria = 0;
  let capitalAccesorios = 0;
  for (const p of productos) {
    stockPorModelo.set(p.nombre, (stockPorModelo.get(p.nombre) ?? 0) + p.stock);
    const valor = p.stock * toNumber(p.costo);
    if (calzado.has(p.tipo)) capitalCalzado += valor;
    else if (TIPOS_INDUMENTARIA.has(p.tipo)) capitalIndumentaria += valor;
    else capitalAccesorios += valor;
  }

  const masVendidos = [...vendidas.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([label, value]) => ({ label, value }));

  // Menos vendidos: modelos con stock (aunque no se hayan vendido nunca en el período).
  const menosVendidos = [...stockPorModelo.entries()]
    .filter(([, stock]) => stock > 0)
    .map(([nombre, stock]) => ({ nombre, stock, unidades: vendidas.get(nombre) ?? 0 }))
    .sort((a, b) => a.unidades - b.unidades || b.stock - a.stock)
    .slice(0, 10)
    .map((m) => ({ label: m.nombre, value: m.unidades }));

  return {
    masVendidos,
    menosVendidos,
    capital: [
      { label: "Calzado", value: capitalCalzado },
      { label: "Indumentaria", value: capitalIndumentaria },
      { label: "Accesorios", value: capitalAccesorios },
    ],
    capitalTotal: capitalCalzado + capitalIndumentaria + capitalAccesorios,
  };
}
