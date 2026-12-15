"use client";

import { useMemo, useState, useTransition } from "react";
import { IconTrash, IconPlus, IconCopy, IconPencil } from "@tabler/icons-react";
import { fmt, fmtDateTime } from "@/lib/format";
import { esAgotado, esStockBajo } from "@/lib/stock";
import {
  actualizarProducto,
  actualizarCostoTodosTalles,
  crearProducto,
  buscarDuplicadosProducto,
  agregarTalle,
  type DuplicadoProducto,
  eliminarProducto,
  sumarStock,
} from "@/lib/actions/productos";
import { confirmarConNombre } from "@/lib/client/confirmar";
import type { Role } from "@/lib/auth";

type ProductoDTO = {
  id: string;
  nombre: string;
  tipo: string;
  color: string;
  marca: string;
  proveedor: { id: string; nombre: string } | null;
  talle: string;
  costo: number;
  stock: number;
  stockMin: number;
  codigo: string | null;
  observaciones: string | null;
  createdAt: string;
};

type Props = {
  role: Role;
  productos: ProductoDTO[];
  tiposCalzado: string[];
  tiposAccesorio: string[];
  /** tipo -> talles de la lista que le corresponde (configurable en Resumen), en su orden. */
  tallesPorTipo: Record<string, string[]>;
  proveedoresNombres: string[];
  marcasProductos: string[];
  sinMovimientoIds: string[];
};

/** Talles de la lista asignada a ese tipo (se configura en Resumen), en el orden elegido. */
function ordenTallesPara(tipo: string, tallesPorTipo: Record<string, string[]>): string[] {
  return tallesPorTipo[tipo] ?? [];
}

export function StockView(props: Props) {
  const { role, productos } = props;
  const isAdmin = role === "admin";
  const [showForm, setShowForm] = useState(false);
  const [seed, setSeed] = useState<ProductoDTO | null>(null);
  const [busqueda, setBusqueda] = useState("");

  const productosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return productos;
    return productos.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        p.marca.toLowerCase().includes(q) ||
        p.color.toLowerCase().includes(q) ||
        p.talle.toLowerCase().includes(q) ||
        p.tipo.toLowerCase().includes(q) ||
        (p.codigo?.toLowerCase().includes(q) ?? false)
    );
  }, [productos, busqueda]);

  const tiposAccesorioSet = useMemo(() => new Set(props.tiposAccesorio), [props.tiposAccesorio]);

  // Agrupa las filas por modelo (nombre): el grupo entero se ordena por la fecha de
  // creación más reciente de cualquiera de sus talles (no por ediciones de campos,
  // que no tocan createdAt). Dentro del grupo, se subagrupa por color (alfabético) y
  // dentro de cada color los talles siguen el orden configurado en Resumen (no
  // alfabético, para que S/M/L/XL no queden desordenados).
  const grupos = useMemo(() => {
    const mapa = new Map<string, ProductoDTO[]>();
    for (const p of productosFiltrados) {
      const arr = mapa.get(p.nombre);
      if (arr) arr.push(p);
      else mapa.set(p.nombre, [p]);
    }

    const gruposConFecha = [...mapa.entries()].map(([nombre, items]) => ({
      nombre,
      items,
      maxCreatedAt: items.reduce((max, p) => (p.createdAt > max ? p.createdAt : max), items[0].createdAt),
    }));
    gruposConFecha.sort((a, b) =>
      a.maxCreatedAt < b.maxCreatedAt ? 1 : a.maxCreatedAt > b.maxCreatedAt ? -1 : a.nombre.localeCompare(b.nombre, "es")
    );

    return gruposConFecha.map((grupo) => {
      const esAcc = tiposAccesorioSet.has(grupo.items[0].tipo);
      const ordenTalles = ordenTallesPara(grupo.items[0].tipo, props.tallesPorTipo);
      const talleIndex = (talle: string) => (talle ? ordenTalles.indexOf(talle) : -1);
      const itemsOrdenados = [...grupo.items].sort((a, b) => {
        const colorCmp = a.color.localeCompare(b.color, "es");
        if (colorCmp !== 0) return colorCmp;
        const ia = talleIndex(a.talle);
        const ib = talleIndex(b.talle);
        return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
      });
      return { nombre: grupo.nombre, tipo: grupo.items[0].tipo, esAccesorio: esAcc, items: itemsOrdenados };
    });
  }, [productosFiltrados, tiposAccesorioSet, props.tallesPorTipo]);

  // IDs de todas las variantes de talle de cada modelo, agrupadas por nombre exacto,
  // calculado sobre TODOS los productos (no solo los filtrados) para que "aplicar a
  // todos los talles" alcance también a los que estén ocultos por una búsqueda activa.
  const idsPorNombre = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const p of productos) {
      const arr = mapa.get(p.nombre);
      if (arr) arr.push(p.id);
      else mapa.set(p.nombre, [p.id]);
    }
    return mapa;
  }, [productos]);

  function abrirNuevo() {
    setSeed(null);
    setShowForm(true);
  }

  function abrirDuplicado(producto: ProductoDTO) {
    setSeed(producto);
    setShowForm(true);
  }

  // Últimos 10 artículos dados de alta: siempre por fecha de creación (editar no la toca).
  const ultimosIds = useMemo(
    () =>
      new Set(
        [...productos]
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id.localeCompare(a.id)))
          .slice(0, 10)
          .map((p) => p.id)
      ),
    [productos]
  );

  const sinMovimientoSet = useMemo(() => new Set(props.sinMovimientoIds), [props.sinMovimientoIds]);

  const metrics = useMemo(() => {
    const valorStock = productos.reduce((acc, p) => acc + p.stock * p.costo, 0);
    const agotados = productos.filter(esAgotado).length;
    const pocoStock = productos.filter(esStockBajo).length;
    const sinMovimiento = productos.filter((p) => p.stock > 0 && sinMovimientoSet.has(p.id)).length;
    return { valorStock, agotados, pocoStock, sinMovimiento };
  }, [productos, sinMovimientoSet]);

  return (
    <div className="view active">
      <header className="view-head">
        <div>
          <h1>Stock</h1>
          <p>Productos, tipos, talles y cantidad disponible.</p>
        </div>
        {isAdmin && (
          <button className="btn" type="button" onClick={() => (showForm ? setShowForm(false) : abrirNuevo())}>
            <IconPlus size={16} style={{ verticalAlign: "-3px", marginRight: 6 }} />
            {showForm ? "Cerrar" : "Nuevo producto"}
          </button>
        )}
      </header>

      {isAdmin && (
        <div className="grid-metrics">
          <div className="metric">
            <div className="label">Valor de stock</div>
            <div className="value">{fmt(metrics.valorStock)}</div>
          </div>
          <div className="metric">
            <div className="label">Agotados</div>
            <div className="value neg">{metrics.agotados}</div>
          </div>
          <div className="metric">
            <div className="label">Poco stock</div>
            <div className="value">{metrics.pocoStock}</div>
          </div>
          <div className="metric">
            <div className="label">Sin movimiento (30d)</div>
            <div className="value">{metrics.sinMovimiento}</div>
          </div>
        </div>
      )}

      {isAdmin && showForm && (
        <div className="card" style={{ marginBottom: 24 }}>
          <NuevoProductoForm
            key={seed?.id ?? "new"}
            {...props}
            seed={seed}
            onDone={() => setShowForm(false)}
          />
        </div>
      )}

      {productos.length > 0 && (
        <div className="field" style={{ maxWidth: 320, marginBottom: 12 }}>
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, marca, color, talle, código o tipo..."
          />
        </div>
      )}

      <div className="card">
        {productos.length === 0 ? (
          <p className="empty">Todavía no cargaste productos.</p>
        ) : productosFiltrados.length === 0 ? (
          <p className="empty">No se encontraron productos para &quot;{busqueda}&quot;.</p>
        ) : (
          grupos.map((grupo) => (
            <ModeloGroupSection
              key={grupo.nombre}
              grupo={grupo}
              role={role}
              onDuplicate={abrirDuplicado}
              tiposCalzado={props.tiposCalzado}
              tiposAccesorio={props.tiposAccesorio}
              marcasProductos={props.marcasProductos}
              idsMismoModelo={idsPorNombre.get(grupo.nombre) ?? []}
              sinMovimientoSet={sinMovimientoSet}
              ultimosIds={ultimosIds}
              talleOpciones={["Único", ...ordenTallesPara(grupo.tipo, props.tallesPorTipo)]}
              tallesPorTipo={props.tallesPorTipo}
            />
          ))
        )}
      </div>
    </div>
  );
}

function ModeloGroupSection({
  grupo,
  role,
  onDuplicate,
  tiposCalzado,
  tiposAccesorio,
  marcasProductos,
  idsMismoModelo,
  sinMovimientoSet,
  ultimosIds,
  talleOpciones,
  tallesPorTipo,
}: {
  grupo: { nombre: string; tipo: string; esAccesorio: boolean; items: ProductoDTO[] };
  role: Role;
  onDuplicate: (producto: ProductoDTO) => void;
  tiposCalzado: string[];
  tiposAccesorio: string[];
  marcasProductos: string[];
  idsMismoModelo: string[];
  sinMovimientoSet: Set<string>;
  ultimosIds: Set<string>;
  talleOpciones: string[];
  tallesPorTipo: Record<string, string[]>;
}) {
  const isAdmin = role === "admin";
  const nuevosEnGrupo = grupo.items.filter((p) => ultimosIds.has(p.id));
  const cargadoEn = nuevosEnGrupo.reduce((max, p) => (p.createdAt > max ? p.createdAt : max), "");
  const stockTotal = grupo.items.reduce((acc, p) => acc + p.stock, 0);
  const costoMin = Math.min(...grupo.items.map((p) => p.costo));
  const costoMax = Math.max(...grupo.items.map((p) => p.costo));

  // Los items ya vienen ordenados por color (y talle dentro de cada color), así que
  // alcanza con cortar en un nuevo renglón cada vez que cambia el color.
  const filasPorColor: { color: string; items: ProductoDTO[] }[] = [];
  for (const producto of grupo.items) {
    const fila = filasPorColor[filasPorColor.length - 1];
    if (fila && fila.color === producto.color) fila.items.push(producto);
    else filasPorColor.push({ color: producto.color, items: [producto] });
  }

  return (
    <div className="modelo-group">
      <div className="modelo-header">
        <h3>{grupo.nombre}</h3>
        <span className={`tag ${grupo.esAccesorio ? "accesorio" : "calzado"}`}>{grupo.tipo}</span>
        {nuevosEnGrupo.length > 0 && (
          <span
            className="tag"
            style={{ background: "var(--gold-soft)", color: "var(--gold)", border: "1px solid var(--gold)" }}
            title="Entre los últimos 10 artículos cargados"
          >
            Nuevo · cargado {fmtDateTime(cargadoEn)}
          </span>
        )}
        {isAdmin && (
          <span className="num" style={{ fontSize: 14, fontWeight: 600 }}>
            {costoMin === costoMax ? fmt(costoMin) : `${fmt(costoMin)} – ${fmt(costoMax)}`}
          </span>
        )}
        {isAdmin && costoMin !== costoMax && (
          <span className="hint" style={{ margin: 0, color: "var(--danger)" }}>
            Costos distintos — el costo de cada color está debajo de su nombre
          </span>
        )}
        <span className="hint" style={{ margin: 0 }}>
          {grupo.items[0].marca} · {grupo.items.length} {grupo.items.length === 1 ? "variante" : "variantes"} · {stockTotal} en stock
        </span>
        {isAdmin && (
          <button className="btn ghost small" type="button" onClick={() => onDuplicate(grupo.items[0])} title="Duplicar modelo">
            <IconCopy size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
            Duplicar
          </button>
        )}
      </div>
      {filasPorColor.map((fila) => (
        <div className="color-row" key={fila.color}>
          <span className="color-row-label">
            {fila.color || "—"}
            {isAdmin && costoMin !== costoMax && (
              <span className="num" style={{ display: "block", fontSize: 11, fontWeight: 600, color: "var(--leaf)" }}>
                {[...new Set(fila.items.map((p) => p.costo))].length === 1
                  ? fmt(fila.items[0].costo)
                  : fila.items.map((p) => `${p.talle || "Único"}: ${fmt(p.costo)}`).join(" · ")}
              </span>
            )}
          </span>
          <div className="variantes-grid">
            {fila.items.map((producto) => (
              <VarianteChip
                key={producto.id}
                producto={producto}
                role={role}
                onDuplicate={onDuplicate}
                tiposCalzado={tiposCalzado}
                tiposAccesorio={tiposAccesorio}
                marcasProductos={marcasProductos}
                tallesPorTipo={tallesPorTipo}
                idsMismoModelo={idsMismoModelo}
                sinMovimiento={producto.stock > 0 && sinMovimientoSet.has(producto.id)}
                nuevo={ultimosIds.has(producto.id)}
              />
            ))}
            <AgregarTalle
              base={fila.items[0]}
              talleOpciones={talleOpciones}
              existentes={fila.items.map((p) => p.talle || "Único")}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function AgregarTalle({
  base,
  talleOpciones,
  existentes,
}: {
  base: ProductoDTO;
  talleOpciones: string[];
  existentes: string[];
}) {
  const faltantes = talleOpciones.filter((t) => !existentes.includes(t));
  const [abierto, setAbierto] = useState(false);
  const [talle, setTalle] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!abierto) {
    return (
      <button
        className="btn ghost small"
        type="button"
        style={{ alignSelf: "center" }}
        onClick={() => {
          setTalle(faltantes[0] ?? "");
          setAbierto(true);
        }}
        title="Agregar un talle que todavía no está cargado en este color"
      >
        + Talle
      </button>
    );
  }

  function guardar() {
    setError(null);
    startTransition(async () => {
      try {
        await agregarTalle(base.id, talle, Number(cantidad));
        setAbierto(false);
        setCantidad("1");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error");
      }
    });
  }

  return (
    <div className="variante-chip" style={{ minWidth: 150 }}>
      <div className="variante-label">Nuevo talle</div>
      <div className="variante-controls">
        <select value={talle} onChange={(e) => setTalle(e.target.value)} disabled={pending} style={{ height: 30 }}>
          {faltantes.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <input
          className="variante-stock"
          type="number"
          min={1}
          value={cantidad}
          onChange={(e) => setCantidad(e.target.value)}
          disabled={pending}
          title="Cantidad"
        />
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn small" type="button" onClick={guardar} disabled={pending || !talle}>OK</button>
        <button className="btn ghost small" type="button" onClick={() => setAbierto(false)} disabled={pending}>Cancelar</button>
      </div>
      {error && <div style={{ color: "var(--danger)", fontSize: 11 }}>{error}</div>}
    </div>
  );
}

function VarianteChip({
  producto,
  role,
  sinMovimiento,
  nuevo,
  onDuplicate,
  tiposCalzado,
  tiposAccesorio,
  marcasProductos,
  tallesPorTipo,
  idsMismoModelo,
}: {
  producto: ProductoDTO;
  role: Role;
  sinMovimiento: boolean;
  nuevo: boolean;
  onDuplicate: (producto: ProductoDTO) => void;
  tiposCalzado: string[];
  tiposAccesorio: string[];
  marcasProductos: string[];
  tallesPorTipo: Record<string, string[]>;
  idsMismoModelo: string[];
}) {
  const isAdmin = role === "admin";
  const [editing, setEditing] = useState(false);
  const [stock, setStock] = useState(String(producto.stock));
  const [sumando, setSumando] = useState(false);
  const [cantidadASumar, setCantidadASumar] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function commitStock() {
    const nuevoStock = Number(stock);
    if (nuevoStock === producto.stock) return;
    setError(null);
    startTransition(async () => {
      try {
        await actualizarProducto(producto.id, { stock: nuevoStock });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al guardar");
      }
    });
  }

  function handleSumar() {
    const cantidad = Number(cantidadASumar);
    setError(null);
    startTransition(async () => {
      try {
        await sumarStock(producto.id, cantidad);
        setSumando(false);
        setCantidadASumar("1");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error");
      }
    });
  }

  if (editing) {
    return (
      <EditProductoRow
        producto={producto}
        tiposCalzado={tiposCalzado}
        tiposAccesorio={tiposAccesorio}
        marcasProductos={marcasProductos}
        tallesPorTipo={tallesPorTipo}
        idsMismoModelo={idsMismoModelo}
        onDuplicate={onDuplicate}
        onDone={() => setEditing(false)}
        onCancel={() => setEditing(false)}
      />
    );
  }

  const estado = esAgotado(producto) ? "out" : esStockBajo(producto) ? "low" : "";

  return (
    <div className={`variante-chip ${estado}`}>
      <div className="variante-label">
        {producto.talle || "Único"}
        {nuevo && (
          <span title={`Cargado ${fmtDateTime(producto.createdAt)}`} style={{ marginLeft: 6, fontSize: 10, color: "var(--gold)", fontWeight: 700 }}>
            NUEVO
          </span>
        )}
      </div>
      <div className="variante-controls">
        {isAdmin ? (
          <>
            <input
              className="variante-stock"
              type="number"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              onBlur={commitStock}
              disabled={pending}
            />
            <button className="icon-btn" type="button" onClick={() => setEditing(true)} disabled={pending} title="Editar">
              <IconPencil size={14} />
            </button>
          </>
        ) : sumando ? (
          <>
            <input
              className="variante-stock"
              type="number"
              min={1}
              value={cantidadASumar}
              onChange={(e) => setCantidadASumar(e.target.value)}
              autoFocus
            />
            <button className="btn small" type="button" onClick={handleSumar} disabled={pending}>
              OK
            </button>
          </>
        ) : (
          <>
            <span className="num">{esAgotado(producto) ? "Agotado" : producto.stock}</span>
            <button className="btn ghost small" type="button" onClick={() => setSumando(true)}>
              + Stock
            </button>
          </>
        )}
      </div>
      {error && <div style={{ color: "var(--danger)", fontSize: 11 }}>{error}</div>}
      {producto.observaciones && (
        <div className="hint" style={{ margin: 0 }} title={producto.observaciones}>
          {producto.observaciones}
        </div>
      )}
      {sinMovimiento && isAdmin && <div className="hint" style={{ margin: 0 }}>Sin movimiento</div>}
    </div>
  );
}

function EditProductoRow({
  producto,
  tiposCalzado,
  tiposAccesorio,
  marcasProductos,
  tallesPorTipo,
  idsMismoModelo,
  onDuplicate,
  onDone,
  onCancel,
}: {
  producto: ProductoDTO;
  tiposCalzado: string[];
  tiposAccesorio: string[];
  marcasProductos: string[];
  tallesPorTipo: Record<string, string[]>;
  idsMismoModelo: string[];
  onDuplicate: (producto: ProductoDTO) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [nombre, setNombre] = useState(producto.nombre);
  const [tipo, setTipo] = useState(producto.tipo);
  const [marca, setMarca] = useState(producto.marca);
  const [color, setColor] = useState(producto.color);
  const [talle, setTalle] = useState(producto.talle || "Único");
  const [codigo, setCodigo] = useState(producto.codigo ?? "");
  const [costo, setCosto] = useState(String(producto.costo));
  const [stock, setStock] = useState(String(producto.stock));
  const [observaciones, setObservaciones] = useState(producto.observaciones ?? "");
  const [aplicarCostoATodos, setAplicarCostoATodos] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advertencia, setAdvertencia] = useState<{ porNombre: DuplicadoProducto[]; porCodigo: DuplicadoProducto[] } | null>(null);
  const [pending, startTransition] = useTransition();

  const costoCambio = Number(costo) !== producto.costo;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAdvertencia(null);
    const nombreCambio = nombre.trim().toLowerCase() !== producto.nombre.trim().toLowerCase();
    const codigoCambio = codigo.trim() !== (producto.codigo ?? "") && codigo.trim() !== "";
    if (!nombreCambio && !codigoCambio) {
      startTransition(() => guardarAhora());
      return;
    }
    startTransition(async () => {
      try {
        const dup = await buscarDuplicadosProducto({
          nombre: nombreCambio ? nombre : undefined,
          codigos: codigoCambio ? [codigo] : [],
          excluirId: producto.id,
        });
        if (dup.porNombre.length > 0 || dup.porCodigo.length > 0) setAdvertencia(dup);
        else await guardarAhora();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al guardar");
      }
    });
  }

  async function guardarAhora() {
    setAdvertencia(null);
    try {
      await actualizarProducto(producto.id, {
        nombre,
        tipo,
        marca,
        color,
        talle,
        codigo: codigo || null,
        ...(aplicarCostoATodos && costoCambio ? {} : { costo: Number(costo) }),
        stock: Number(stock),
        observaciones: observaciones.trim() || null,
      });
      if (aplicarCostoATodos && costoCambio) {
        await actualizarCostoTodosTalles(idsMismoModelo, Number(costo));
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar");
    }
  }

  function handleEliminar() {
    const nombreResponsable = confirmarConNombre(`¿Eliminar ${producto.nombre} (talle ${producto.talle || "Único"})?`);
    if (!nombreResponsable) return;
    setError(null);
    startTransition(async () => {
      try {
        await eliminarProducto(producto.id, nombreResponsable);
        onDone();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error");
      }
    });
  }

  return (
    <div className="variante-edit">
      <form className="inline-form" onSubmit={handleSubmit} style={{ marginBottom: 0 }}>
          <div className="field">
            <label htmlFor={`ep-nombre-${producto.id}`}>Nombre</label>
            <input id={`ep-nombre-${producto.id}`} value={nombre} onChange={(e) => setNombre(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor={`ep-tipo-${producto.id}`}>Tipo</label>
            <select id={`ep-tipo-${producto.id}`} value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <optgroup label="Calzado">
                {tiposCalzado.map((t) => <option key={t} value={t}>{t}</option>)}
              </optgroup>
              <optgroup label="Accesorios">
                {tiposAccesorio.map((t) => <option key={t} value={t}>{t}</option>)}
              </optgroup>
            </select>
          </div>
          <div className="field">
            <label htmlFor={`ep-marca-${producto.id}`}>Marca</label>
            <input
              id={`ep-marca-${producto.id}`}
              value={marca}
              onChange={(e) => setMarca(e.target.value)}
              list="marcas-list-edit"
              style={{ width: 90 }}
            />
            <datalist id="marcas-list-edit">
              {marcasProductos.map((n) => <option key={n} value={n} />)}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor={`ep-color-${producto.id}`}>Color</label>
            <input id={`ep-color-${producto.id}`} value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 110 }} />
          </div>
          <div className="field">
            <label htmlFor={`ep-talle-${producto.id}`}>Talle</label>
            <input
              id={`ep-talle-${producto.id}`}
              list={`ep-talles-${producto.id}`}
              value={talle}
              onChange={(e) => setTalle(e.target.value)}
              style={{ width: 70 }}
            />
            <datalist id={`ep-talles-${producto.id}`}>
              <option value="Único" />
              {ordenTallesPara(tipo, tallesPorTipo).map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor={`ep-codigo-${producto.id}`}>Código</label>
            <input id={`ep-codigo-${producto.id}`} value={codigo} onChange={(e) => setCodigo(e.target.value)} style={{ width: 100 }} />
          </div>
          <div className="field">
            <label htmlFor={`ep-costo-${producto.id}`}>Costo</label>
            <input id={`ep-costo-${producto.id}`} type="number" step="0.01" min="0" value={costo} onChange={(e) => setCosto(e.target.value)} style={{ width: 100 }} required />
          </div>
          <div className="field">
            <label htmlFor={`ep-stock-${producto.id}`}>Stock</label>
            <input id={`ep-stock-${producto.id}`} type="number" min="0" value={stock} onChange={(e) => setStock(e.target.value)} style={{ width: 70 }} required />
          </div>
          <div className="field" style={{ minWidth: 200 }}>
            <label htmlFor={`ep-obs-${producto.id}`}>Observaciones</label>
            <input id={`ep-obs-${producto.id}`} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
          </div>
          {costoCambio && (
            <div className="checkbox-row" style={{ flexBasis: "100%" }}>
              <input
                id={`ep-costo-todos-${producto.id}`}
                type="checkbox"
                checked={aplicarCostoATodos}
                onChange={(e) => setAplicarCostoATodos(e.target.checked)}
              />
              <label htmlFor={`ep-costo-todos-${producto.id}`}>
                ¿Aplicar este costo a todos los talles de este modelo?
              </label>
            </div>
          )}
          {advertencia && (
            <AdvertenciaDuplicados
              duplicados={advertencia}
              pending={pending}
              onContinuar={() => startTransition(() => guardarAhora())}
              onCancelar={() => setAdvertencia(null)}
            />
          )}
          {error && <p style={{ color: "var(--danger)", fontSize: 13, flexBasis: "100%" }}>{error}</p>}
          <button className="btn" type="submit" disabled={pending}>Guardar</button>
          <button className="btn ghost" type="button" onClick={onCancel} disabled={pending}>Cancelar</button>
          <button
            className="btn ghost"
            type="button"
            onClick={() => {
              onDuplicate(producto);
              onCancel();
            }}
            disabled={pending}
          >
            <IconCopy size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
            Duplicar
          </button>
          <button className="btn danger" type="button" onClick={handleEliminar} disabled={pending}>
            <IconTrash size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
            Eliminar
          </button>
        </form>
      </div>
  );
}

function NuevoProductoForm(props: Props & { seed: ProductoDTO | null; onDone: () => void }) {
  const { seed } = props;
  const [nombre, setNombre] = useState(seed?.nombre ?? "");
  const [tipo, setTipo] = useState(seed?.tipo ?? props.tiposCalzado[0] ?? "");
  const [color, setColor] = useState("");
  const [marca, setMarca] = useState(seed?.marca ?? "");
  const [proveedorNombre, setProveedorNombre] = useState(seed?.proveedor?.nombre ?? "");
  const [costo, setCosto] = useState(seed ? String(seed.costo) : "");
  const [stockMin, setStockMin] = useState(seed ? String(seed.stockMin) : "2");
  const [observaciones, setObservaciones] = useState(seed?.observaciones ?? "");
  const [seleccion, setSeleccion] = useState<Record<string, { activo: boolean; stock: string; codigo: string }>>({});
  const [cantidadRapida, setCantidadRapida] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [advertencia, setAdvertencia] = useState<{ porNombre: DuplicadoProducto[]; porCodigo: DuplicadoProducto[] } | null>(null);
  const [pending, startTransition] = useTransition();

  function tallesElegidos() {
    return Object.entries(seleccion)
      .filter(([, v]) => v.activo)
      .map(([talle, v]) => ({ talle, stock: Number(v.stock) || 0, codigo: v.codigo.trim() || undefined }));
  }

  const esAccesorio = props.tiposAccesorio.includes(tipo);
  const chips = ["Único", ...ordenTallesPara(tipo, props.tallesPorTipo)];

  function toggleChip(talle: string) {
    setSeleccion((prev) => ({
      ...prev,
      [talle]: {
        activo: !(prev[talle]?.activo ?? false),
        stock: prev[talle]?.stock ?? "1",
        codigo: prev[talle]?.codigo ?? "",
      },
    }));
  }

  function updateChip(talle: string, field: "stock" | "codigo", value: string) {
    setSeleccion((prev) => ({
      ...prev,
      [talle]: { activo: prev[talle]?.activo ?? true, stock: prev[talle]?.stock ?? "1", codigo: prev[talle]?.codigo ?? "", [field]: value },
    }));
  }

  function aplicarCantidadRapida() {
    setSeleccion((prev) => {
      const next = { ...prev };
      for (const talle of Object.keys(next)) {
        if (next[talle].activo) next[talle] = { ...next[talle], stock: cantidadRapida };
      }
      return next;
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAdvertencia(null);
    const talles = tallesElegidos();

    const faltantes: string[] = [];
    if (!nombre.trim()) faltantes.push("Nombre");
    if (!color.trim()) faltantes.push("Color");
    if (!(Number(costo) > 0)) faltantes.push("Costo");
    if (talles.length === 0) faltantes.push("al menos un talle");

    if (faltantes.length > 0) {
      setError(`Faltan completar: ${faltantes.join(", ")}.`);
      return;
    }

    startTransition(async () => {
      try {
        const dup = await buscarDuplicadosProducto({
          nombre,
          codigos: talles.map((t) => t.codigo).filter((c): c is string => !!c),
        });
        if (dup.porNombre.length > 0 || dup.porCodigo.length > 0) {
          setAdvertencia(dup);
          return;
        }
        await guardarAhora();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al guardar");
      }
    });
  }

  async function guardarAhora() {
    setAdvertencia(null);
    try {
      await crearProducto({
        nombre,
        tipo,
        color,
        marca,
        proveedorNombre: proveedorNombre || undefined,
        costo: Number(costo),
        stockMin: Number(stockMin) || 0,
        observaciones: observaciones || undefined,
        talles: tallesElegidos(),
      });
      props.onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar");
    }
  }

  return (
    <form className="inline-form" onSubmit={handleSubmit}>
      {seed && (
        <p className="hint" style={{ flexBasis: "100%", margin: 0 }}>
          Duplicando &quot;{seed.nombre}&quot; — elegí el talle nuevo y la cantidad.
        </p>
      )}
      <div className="field">
        <label htmlFor="p-nombre">Nombre</label>
        <input id="p-nombre" placeholder="Bota cuero negra" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="p-tipo">Tipo</label>
        <select id="p-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <optgroup label="Calzado">
            {props.tiposCalzado.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </optgroup>
          <optgroup label="Accesorios">
            {props.tiposAccesorio.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </optgroup>
        </select>
      </div>
      <div className="field">
        <label htmlFor="p-color">Color</label>
        <input id="p-color" placeholder="Negro" value={color} onChange={(e) => setColor(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="p-marca">Marca</label>
        <input id="p-marca" placeholder="Grimoldi" value={marca} onChange={(e) => setMarca(e.target.value)} list="marcas-list" />
        <datalist id="marcas-list">
          {props.marcasProductos.map((n) => <option key={n} value={n} />)}
        </datalist>
      </div>
      <div className="field">
        <label htmlFor="p-proveedor">Proveedor</label>
        <input id="p-proveedor" value={proveedorNombre} onChange={(e) => setProveedorNombre(e.target.value)} list="proveedores-list" />
        <datalist id="proveedores-list">
          {props.proveedoresNombres.map((n) => <option key={n} value={n} />)}
        </datalist>
      </div>
      <div className="field">
        <label htmlFor="p-costo">Costo</label>
        <input id="p-costo" type="number" step="0.01" min="0" value={costo} onChange={(e) => setCosto(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="p-stock-min">Stock mínimo</label>
        <input id="p-stock-min" type="number" min="0" value={stockMin} onChange={(e) => setStockMin(e.target.value)} />
      </div>
      <div className="field" style={{ minWidth: 200 }}>
        <label htmlFor="p-obs">Observaciones</label>
        <input id="p-obs" placeholder="Opcional" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
      </div>

      <div style={{ flexBasis: "100%" }}>
        <div className="field" style={{ marginBottom: 8 }}>
          <label>Talles</label>
        </div>
        <div className="talles-grid">
          {chips.map((talle) => {
            const activo = seleccion[talle]?.activo ?? false;
            return (
              <div key={talle} className={`talle-chip ${activo ? "active" : ""}`}>
                <label>
                  <input type="checkbox" checked={activo} onChange={() => toggleChip(talle)} />
                  {talle}
                </label>
                {activo && (
                  <>
                    <input
                      type="number"
                      min={0}
                      value={seleccion[talle]?.stock ?? "1"}
                      onChange={(e) => updateChip(talle, "stock", e.target.value)}
                      title="Cantidad"
                    />
                    <input
                      placeholder="Código"
                      value={seleccion[talle]?.codigo ?? ""}
                      onChange={(e) => updateChip(talle, "codigo", e.target.value)}
                      style={{ width: 80, height: 26, fontSize: 11 }}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
        <div className="pago-row" style={{ marginTop: 10 }}>
          <input type="number" min={1} value={cantidadRapida} onChange={(e) => setCantidadRapida(e.target.value)} style={{ width: 70 }} />
          <button type="button" className="btn ghost small" onClick={aplicarCantidadRapida}>
            Aplicar cantidad a los tildados
          </button>
        </div>
      </div>

      {advertencia && (
        <AdvertenciaDuplicados
          duplicados={advertencia}
          pending={pending}
          onContinuar={() => startTransition(() => guardarAhora())}
          onCancelar={() => setAdvertencia(null)}
        />
      )}

      {error && <p style={{ color: "var(--danger)", fontSize: 13, flexBasis: "100%" }}>{error}</p>}

      <button className="btn" type="submit" disabled={pending}>
        Guardar producto
      </button>
    </form>
  );
}

function AdvertenciaDuplicados({
  duplicados,
  pending,
  onContinuar,
  onCancelar,
}: {
  duplicados: { porNombre: DuplicadoProducto[]; porCodigo: DuplicadoProducto[] };
  pending: boolean;
  onContinuar: () => void;
  onCancelar: () => void;
}) {
  const fuerte = duplicados.porCodigo.length > 0;
  const color = fuerte ? "var(--danger)" : "var(--gold)";
  return (
    <div
      role="alert"
      style={{
        flexBasis: "100%",
        border: `2px solid ${color}`,
        background: fuerte ? "var(--danger-soft)" : "var(--gold-soft)",
        borderRadius: 8,
        padding: 12,
      }}
    >
      {fuerte && (
        <div style={{ marginBottom: 10 }}>
          <p style={{ color, fontWeight: 700, margin: "0 0 6px" }}>
            Atención: ese código de barras ya está cargado en otro producto.
          </p>
          <p className="hint" style={{ margin: "0 0 6px" }}>
            El código tiene que ser único (el lector lo usa para encontrar el producto), por eso no se puede guardar repetido. Cambialo
            o corregí el otro producto.
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {duplicados.porCodigo.map((d) => (
              <li key={d.id}>
                Código {d.codigo} — {d.nombre} · {d.color || "sin color"} · talle {d.talle || "Único"} · cargado {fmtDateTime(d.createdAt)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {duplicados.porNombre.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <p style={{ fontWeight: 600, margin: "0 0 6px" }}>
            Ya existe un producto con ese nombre. Compará antes de guardar:
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {duplicados.porNombre.map((d) => (
              <li key={d.id}>
                {d.nombre} · {d.color || "sin color"} · talle {d.talle || "Único"} · cargado {fmtDateTime(d.createdAt)}
                {d.codigo ? ` · código ${d.codigo}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {!fuerte && (
          <button className="btn" type="button" onClick={onContinuar} disabled={pending}>
            Es correcto, guardar igual
          </button>
        )}
        <button className="btn ghost" type="button" onClick={onCancelar} disabled={pending}>
          Cancelar, voy a revisar
        </button>
      </div>
    </div>
  );
}
