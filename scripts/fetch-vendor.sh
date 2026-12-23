#!/usr/bin/env bash
# Télécharge les dépendances externes dans ./vendor/ pour un mode hors-ligne total
# et une Content-Security-Policy strictement 'self' (plus aucun CDN requis).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VENDOR_DIR="$ROOT_DIR/vendor"
mkdir -p "$VENDOR_DIR/leaflet" "$VENDOR_DIR/leaflet/images"

echo "Téléchargement des bibliothèques dans $VENDOR_DIR ..."
curl -fsSL "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js" -o "$VENDOR_DIR/supabase.min.js"
curl -fsSL "https://cdn.jsdelivr.net/npm/sortablejs@1.15.0/Sortable.min.js" -o "$VENDOR_DIR/Sortable.min.js"
curl -fsSL "https://unpkg.com/lucide@latest/dist/umd/lucide.min.js" -o "$VENDOR_DIR/lucide.min.js"
curl -fsSL "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" -o "$VENDOR_DIR/leaflet/leaflet.js"
curl -fsSL "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" -o "$VENDOR_DIR/leaflet/leaflet.css"
curl -fsSL "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png" -o "$VENDOR_DIR/leaflet/images/marker-icon.png"
curl -fsSL "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png" -o "$VENDOR_DIR/leaflet/images/marker-icon-2x.png"
curl -fsSL "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png" -o "$VENDOR_DIR/leaflet/images/marker-shadow.png"

echo "Terminé ! Empreintes SHA-256 (à vérifier / archiver) :"
sha256sum "$VENDOR_DIR/supabase.min.js" "$VENDOR_DIR/Sortable.min.js" "$VENDOR_DIR/lucide.min.js" "$VENDOR_DIR/leaflet/leaflet.js" "$VENDOR_DIR/leaflet/leaflet.css"
echo "Pensez à incrémenter CACHE_NAME dans sw.js si vous redéployez."
