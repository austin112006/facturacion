#!/bin/bash
# Ejecuta las pruebas del esquema en un PostgreSQL 15+/16 LOCAL (no en Supabase).
# Uso: ./supabase/pruebas/ejecutar.sh   (requiere psql y permisos de superusuario)
set -e
DB=${DB:-pos_pruebas}
DIR=$(cd "$(dirname "$0")" && pwd)
psql -q -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$DIR/00_stub_supabase_local.sql"
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$DIR/../migrations/0001_esquema_pos.sql"
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$DIR/../migrations/0002_storage.sql"
psql -v ON_ERROR_STOP=1 -d $DB -f "$DIR/10_pruebas_reglas_y_rls.sql" | grep -E "OK|FALLO|TODAS"
