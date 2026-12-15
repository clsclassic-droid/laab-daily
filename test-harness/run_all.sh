#!/usr/bin/env bash
# รันทดสอบทั้งหมดก่อน push:  bash test-harness/run_all.sh
set -e -o pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
[ -d /tmp/ft-work/node_modules ] || bash "$HERE/../ft-build/build.sh" live   # ต้องมี /tmp/ft-work สำหรับทดสอบการ์ดค่าแรง FT
bash "$HERE/build.sh"
cd "$HERE"; rc=0
for t in test_*.py; do echo "== $t"; python3 "$t" 2>&1 | grep -v "GET /" || rc=1; done
exit $rc
