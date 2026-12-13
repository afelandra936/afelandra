-- Color de la variante vendida, guardado al registrar la venta (snapshot).
ALTER TABLE "Venta" ADD COLUMN "color" TEXT NOT NULL DEFAULT '';

-- Ventas anteriores: se completa con el color del producto vinculado.
UPDATE "Venta" v SET "color" = p."color" FROM "Producto" p WHERE p."id" = v."productoId";
