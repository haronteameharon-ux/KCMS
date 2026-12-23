#!/bin/bash
# Joins supabase/sql/*.sql into one file for a new project. Run it after changing any of them.
cd "$(dirname "$0")/../supabase" || exit 1
{
  echo "-- KCMS: the whole database in one file, for a NEW Supabase project only."
  echo "-- Made by scripts/build_sql.sh from supabase/sql/. Don't edit it here."
  for f in sql/[0-9]*.sql; do echo; echo "-- >>> $f"; cat "$f"; done
} > setup_everything.sql
echo "Wrote supabase/setup_everything.sql"
