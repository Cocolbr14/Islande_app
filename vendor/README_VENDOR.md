# Dépendances auto-hébergées (`vendor/`)

L'application fonctionne immédiatement via les CDNs déclarés dans `js/boot.js` **et** bascule automatiquement en local si les fichiers suivants sont présents dans `vendor/` :

- `vendor/supabase.min.js` (`@supabase/supabase-js@2` UMD)
- `vendor/Sortable.min.js` (`sortablejs@1.15.0`)
- `vendor/lucide.min.js` (`lucide` UMD)
- `vendor/leaflet/leaflet.js` (`leaflet@1.9.4`)
- `vendor/leaflet/leaflet.css` (`leaflet@1.9.4`)
- `vendor/leaflet/images/` (`marker-icon.png`, `marker-icon-2x.png`, `marker-shadow.png`)

Exécutez `./scripts/fetch-vendor.sh` depuis la racine du projet pour les télécharger d'un coup, puis décommentez la CSP 100% `'self'` dans `_headers` si vous voulez bloquer tout CDN externe.
