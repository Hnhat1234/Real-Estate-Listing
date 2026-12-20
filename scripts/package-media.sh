#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MEDIA_PYTHON="${MEDIA_PYTHON:-python}"
for tool in npm "$MEDIA_PYTHON" mktemp; do
  command -v "$tool" >/dev/null || { echo "$tool is required for packaging." >&2; exit 1; }
done
mkdir -p "$ROOT_DIR/.build/media"
PACKAGE_DIR="$(mktemp -d "$ROOT_DIR/.build/media/package.XXXXXX")"
cp "$ROOT_DIR/backend/ingester.js" "$ROOT_DIR/backend/package.json" "$ROOT_DIR/backend/package-lock.json" "$PACKAGE_DIR/"
cp -R "$ROOT_DIR/backend/src" "$PACKAGE_DIR/src"
(
  cd "$PACKAGE_DIR"
  npm ci --omit=dev --no-audit --no-fund
)
"$MEDIA_PYTHON" - "$PACKAGE_DIR" "$ROOT_DIR/.build/media/worker.zip" <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys

source = Path(sys.argv[1]).resolve()
target = Path(sys.argv[2]).resolve()
with ZipFile(target, 'w', compression=ZIP_DEFLATED) as archive:
    for file in sorted(source.rglob('*')):
        if file.is_file():
            archive.write(file, file.relative_to(source).as_posix())
PY
echo "Local worker archive: .build/media/worker.zip. No AWS requests were made."
