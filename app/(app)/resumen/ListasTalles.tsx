"use client";

import { useState, useTransition } from "react";
import { IconX, IconArrowLeft, IconArrowRight, IconTrash } from "@tabler/icons-react";
import {
  crearListaTalles,
  renombrarListaTalles,
  guardarTallesLista,
  eliminarListaTalles,
  asignarListaATipo,
} from "@/lib/actions/talles";

export type ListaTallesDTO = { id: string; nombre: string; talles: string[]; tipos: string[] };
export type TipoConListaDTO = { tipo: string; grupo: "Calzado" | "Accesorio"; listaId: string; explicita: boolean };

/** Separa "S, M L\nXL" en ["S","M","L","XL"]. */
function separar(texto: string): string[] {
  return texto.split(/[,\s;]+/).map((t) => t.trim()).filter(Boolean);
}

export function ListasTallesSection({ listas, tipos }: { listas: ListaTallesDTO[]; tipos: TipoConListaDTO[] }) {
  const [nueva, setNueva] = useState(false);

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <p className="hint" style={{ marginBottom: 12 }}>
          Cada lista define qué talles se ofrecen y en qué orden. Cambiar una lista o la lista de un tipo <strong>no modifica ningún
          producto ya cargado</strong>: cada producto conserva su talle.
        </p>
        <div className="cols-2" style={{ alignItems: "start" }}>
          {listas.map((l) => (
            <ListaCard key={l.id} lista={l} />
          ))}
        </div>
        <div style={{ marginTop: 16 }}>
          {nueva ? (
            <NuevaListaForm onDone={() => setNueva(false)} />
          ) : (
            <button className="btn small" type="button" onClick={() => setNueva(true)}>
              Nueva lista de talles
            </button>
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 24 }}>
        <h3 style={{ fontSize: 13, marginBottom: 4 }}>Lista de talles de cada tipo de producto</h3>
        <p className="hint" style={{ marginBottom: 12 }}>
          Al cargar o editar stock, el formulario ofrece los talles de la lista del tipo elegido. Los tipos nuevos se agregan en
          &quot;Tipos de calzado&quot; o &quot;Tipos de accesorio&quot;.
        </p>
        <table>
          <thead>
            <tr>
              <th>Tipo</th>
              <th>Grupo</th>
              <th>Lista de talles</th>
            </tr>
          </thead>
          <tbody>
            {tipos.map((t) => (
              <TipoFila key={t.tipo} tipo={t} listas={listas} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ListaCard({ lista }: { lista: ListaTallesDTO }) {
  const [nombre, setNombre] = useState(lista.nombre);
  const [nuevo, setNuevo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function ejecutar(accion: () => Promise<void>, alTerminar?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        await accion();
        alTerminar?.();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error");
      }
    });
  }

  function mover(i: number, delta: -1 | 1) {
    const j = i + delta;
    if (j < 0 || j >= lista.talles.length) return;
    const orden = [...lista.talles];
    [orden[i], orden[j]] = [orden[j], orden[i]];
    ejecutar(() => guardarTallesLista(lista.id, orden));
  }

  function quitar(i: number) {
    ejecutar(() => guardarTallesLista(lista.id, lista.talles.filter((_, k) => k !== i)));
  }

  function agregar(e: React.FormEvent) {
    e.preventDefault();
    const agregados = separar(nuevo);
    if (agregados.length === 0) return;
    ejecutar(
      () => guardarTallesLista(lista.id, [...lista.talles, ...agregados]),
      () => setNuevo("")
    );
  }

  function borrar() {
    if (!window.confirm(`¿Borrar la lista "${lista.nombre}"? Los productos no se tocan.`)) return;
    ejecutar(() => eliminarListaTalles(lista.id));
  }

  return (
    <div style={{ border: "1px solid var(--border, #3E3E3E)", borderRadius: 8, padding: 12 }}>
      <div style={{ display: "flex", gap: 6, marginBottom: 8, alignItems: "center" }}>
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          style={{ height: 30, fontWeight: 600, flex: 1 }}
          aria-label="Nombre de la lista"
        />
        {nombre.trim() !== lista.nombre && (
          <button className="btn small" type="button" disabled={pending} onClick={() => ejecutar(() => renombrarListaTalles(lista.id, nombre))}>
            Guardar nombre
          </button>
        )}
        <button
          className="icon-btn"
          type="button"
          onClick={borrar}
          disabled={pending || lista.tipos.length > 0}
          title={lista.tipos.length > 0 ? "No se puede borrar: la usan algunos tipos" : "Borrar lista"}
        >
          <IconTrash size={14} />
        </button>
      </div>

      <div className="talles-grid" style={{ marginBottom: 8 }}>
        {lista.talles.length === 0 && <span className="hint" style={{ margin: 0 }}>Sin talles todavía.</span>}
        {lista.talles.map((t, i) => (
          <span key={t} className="tag fijo" style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
            <button
              type="button"
              onClick={() => mover(i, -1)}
              disabled={pending || i === 0}
              title="Mover antes"
              style={{ all: "unset", cursor: i === 0 ? "default" : "pointer", display: "flex", opacity: i === 0 ? 0.3 : 1 }}
            >
              <IconArrowLeft size={12} />
            </button>
            <span style={{ margin: "0 2px" }}>{t}</span>
            <button
              type="button"
              onClick={() => mover(i, 1)}
              disabled={pending || i === lista.talles.length - 1}
              title="Mover después"
              style={{
                all: "unset",
                cursor: i === lista.talles.length - 1 ? "default" : "pointer",
                display: "flex",
                opacity: i === lista.talles.length - 1 ? 0.3 : 1,
              }}
            >
              <IconArrowRight size={12} />
            </button>
            <button
              type="button"
              onClick={() => quitar(i)}
              disabled={pending}
              title="Quitar de la lista"
              style={{ all: "unset", cursor: "pointer", display: "flex", marginLeft: 4 }}
            >
              <IconX size={12} />
            </button>
          </span>
        ))}
      </div>

      <form onSubmit={agregar} style={{ display: "flex", gap: 6 }}>
        <input
          value={nuevo}
          onChange={(e) => setNuevo(e.target.value)}
          style={{ height: 30, fontSize: 12 }}
          placeholder="Agregar talles (separados por coma)..."
        />
        <button className="btn ghost small" type="submit" disabled={pending}>+</button>
      </form>

      <p className="hint" style={{ margin: "8px 0 0" }}>
        {lista.tipos.length > 0 ? `La usan: ${lista.tipos.join(", ")}.` : "No la usa ningún tipo todavía."}
      </p>
      {error && <p style={{ color: "var(--danger)", fontSize: 12, margin: "6px 0 0" }}>{error}</p>}
    </div>
  );
}

function NuevaListaForm({ onDone }: { onDone: () => void }) {
  const [nombre, setNombre] = useState("");
  const [talles, setTalles] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        await crearListaTalles(nombre, separar(talles));
        onDone();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error");
      }
    });
  }

  return (
    <form onSubmit={crear} className="inline-form" style={{ alignItems: "flex-end" }}>
      <div className="field">
        <label htmlFor="nl-nombre">Nombre de la lista</label>
        <input id="nl-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Indumentaria numérica" required />
      </div>
      <div className="field" style={{ flex: "1 1 260px" }}>
        <label htmlFor="nl-talles">Talles en el orden que quieras (letras, números o ambos)</label>
        <input id="nl-talles" value={talles} onChange={(e) => setTalles(e.target.value)} placeholder="S, M, L, XL  —  o  —  34, 36, 38" />
      </div>
      <button className="btn" type="submit" disabled={pending}>Crear lista</button>
      <button className="btn ghost" type="button" onClick={onDone} disabled={pending}>Cancelar</button>
      {error && <p style={{ color: "var(--danger)", fontSize: 13, flexBasis: "100%" }}>{error}</p>}
    </form>
  );
}

function TipoFila({ tipo, listas }: { tipo: TipoConListaDTO; listas: ListaTallesDTO[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function cambiar(listaId: string) {
    setError(null);
    startTransition(async () => {
      try {
        await asignarListaATipo(tipo.tipo, listaId);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error");
      }
    });
  }

  return (
    <tr>
      <td>{tipo.tipo}</td>
      <td>{tipo.grupo}</td>
      <td>
        <select value={tipo.listaId} onChange={(e) => cambiar(e.target.value)} disabled={pending} style={{ height: 30 }}>
          {listas.map((l) => (
            <option key={l.id} value={l.id}>{l.nombre}</option>
          ))}
        </select>
        {error && <span style={{ color: "var(--danger)", fontSize: 12, marginLeft: 8 }}>{error}</span>}
      </td>
    </tr>
  );
}
