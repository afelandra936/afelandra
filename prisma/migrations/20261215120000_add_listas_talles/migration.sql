-- Listas de talles configurables y su asignacion por tipo de producto.
CREATE TABLE "ListaTalles" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "talles" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ListaTalles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ListaTalles_nombre_key" ON "ListaTalles"("nombre");

CREATE TABLE "TipoTalles" (
    "tipo" TEXT NOT NULL,
    "listaId" TEXT NOT NULL,
    CONSTRAINT "TipoTalles_pkey" PRIMARY KEY ("tipo")
);
CREATE INDEX "TipoTalles_listaId_idx" ON "TipoTalles"("listaId");
ALTER TABLE "TipoTalles" ADD CONSTRAINT "TipoTalles_listaId_fkey" FOREIGN KEY ("listaId") REFERENCES "ListaTalles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Se copian las 3 listas de hoy tal cual estan (mismo contenido y orden)...
INSERT INTO "ListaTalles" ("id", "nombre", "talles") SELECT 'lista_calzado', 'Calzado', "talles" FROM "Config" WHERE "id" = 1;
INSERT INTO "ListaTalles" ("id", "nombre", "talles") SELECT 'lista_indumentaria', 'Indumentaria', "tallesIndumentaria" FROM "Config" WHERE "id" = 1;
INSERT INTO "ListaTalles" ("id", "nombre", "talles") SELECT 'lista_jeans', 'Jeans', "tallesJeans" FROM "Config" WHERE "id" = 1;

-- ...y se asignan igual que lo que estaba fijo en el codigo: calzado -> Calzado,
-- Jeans -> Jeans, el resto de los tipos (accesorios, indumentaria, remeras...) -> Indumentaria.
INSERT INTO "TipoTalles" ("tipo", "listaId") SELECT t, 'lista_calzado' FROM "Config", unnest("tiposCalzado") AS t WHERE "id" = 1;
INSERT INTO "TipoTalles" ("tipo", "listaId") SELECT t, 'lista_jeans' FROM "Config", unnest("tiposAccesorio") AS t WHERE "id" = 1 AND t = 'Jeans' ON CONFLICT DO NOTHING;
INSERT INTO "TipoTalles" ("tipo", "listaId") SELECT t, 'lista_indumentaria' FROM "Config", unnest("tiposAccesorio") AS t WHERE "id" = 1 AND t <> 'Jeans' ON CONFLICT DO NOTHING;
