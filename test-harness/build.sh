#!/usr/bin/env bash
# สร้างชุดทดสอบ (ใช้ supabase ปลอม) → /tmp/th/  · ต้องรัน `npm install` ที่รากรีโปก่อน และ bash ft-build/build.sh live (สร้าง /tmp/ft-work) ถ้าจะทดสอบการ์ดค่าแรง FT
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(dirname "$HERE"); OUT=${OUT:-/tmp/th}; mkdir -p "$OUT"
cd "$ROOT"
npx esbuild wh-src/main.jsx --bundle --format=iife --jsx=automatic --define:process.env.NODE_ENV='"development"' \
  --alias:@supabase/supabase-js="$HERE/fake-supabase.js" --outfile="$OUT/wh.js" --log-level=error
npx esbuild gb-src/main.jsx --bundle --format=iife --jsx=automatic --define:process.env.NODE_ENV='"development"' \
  --alias:@supabase/supabase-js="$HERE/fake-supabase.js" --outfile="$OUT/gb.js" --log-level=error
npx esbuild entry.jsx --bundle --format=iife --jsx=automatic --define:process.env.NODE_ENV='"development"' \
  --alias:@supabase/supabase-js="$HERE/fake-supabase.js" --outfile="$OUT/laab.js" --log-level=error
npx esbuild backup-src/main.js --bundle --format=iife \
  --alias:@supabase/supabase-js="$HERE/fake-supabase.js" --outfile="$OUT/backup.js" --log-level=error
if [ -d /tmp/ft-work/node_modules ]; then
  cp "$ROOT/ft-build/overlay/app/wage-card.tsx" /tmp/ft-work/app/wage-card.tsx
  cp "$HERE/wage-entry.tsx" /tmp/ft-work/wage-entry.tsx
  (cd /tmp/ft-work && npx esbuild wage-entry.tsx --bundle --format=iife --jsx=automatic --define:process.env.NODE_ENV='"development"' \
    --alias:@supabase/supabase-js="$HERE/fake-supabase.js" --alias:@="/tmp/ft-work" --loader:.css=empty --define:process.env.NEXT_PUBLIC_SUPABASE_URL='""' --define:process.env="{}" --outfile="$OUT/wage.js" --log-level=error)
fi
echo "สร้างแล้ว: $OUT"
