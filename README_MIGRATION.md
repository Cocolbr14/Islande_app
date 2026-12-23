# Guide de migration — Islande 2027 (Refonte v11)

## 1. Architecture de sécurité (ce qui protège quoi)

| Couche | Rôle exact | Limite à connaître |
|---|---|---|
| **Supabase Auth + RLS (`trip_members`)** | Verrouillage réel côté serveur : aucune lecture/écriture/téléchargement sans JWT valide de l'un de vos 2 comptes. | Nécessite une première connexion en ligne par appareil (session persistée ensuite). |
| **Code PIN local (PBKDF2-SHA256) + Biométrie WebAuthn** | Déverrouillage rapide quotidien et masquage de l'écran sur un appareil déjà connecté (anti-brute-force + reset après 8 échecs). | Confort local uniquement : ne remplace ni Supabase Auth ni la phrase secrète du coffre. |
| **Coffre-fort E2EE (AES-256-GCM + PBKDF2 250k)** | Chiffrement bout-en-bout côté client des PDF d'hébergements et papiers d'identité avant envoi vers le bucket privé `iceland_vault` et stockage IndexedDB hors-ligne. | Phrase secrète zéro-connaissance : en cas d'oubli, les fichiers sont **définitivement irrécupérables**. |

---

## 2. Mise en place Supabase (5 minutes)

1. **Désactiver les inscriptions publiques** :
   - Supabase Dashboard → *Authentication* → *Providers / Sign In* → désactivez **Allow new users to sign up**.
2. **Créer les 2 comptes** :
   - *Authentication* → *Users* → *Add user* → créez le compte de Corentin puis celui d'Amandine (cochez *Auto Confirm User*).
   - Copiez leurs **2 UUID** (`User UID`).
3. **Exécuter le schéma + migration + RLS** :
   - *SQL Editor* → collez tout le contenu de `supabase/schema_and_rls.sql`.
   - En bas du script (section 14 commentée), **décommentez** le bloc `/* ... */`, remplacez `UUID_CORENTIN` et `UUID_AMANDINE` par vos vrais UUID, vérifiez vos montants/horaires privés puis cliquez **Run**.
   - Le script crée/met à jour toutes les tables, active **RLS strict**, révoque tout droit `anon`, migre automatiquement l'ancien blob `budget_v2` vers `iceland_budget`, configure le bucket privé `iceland_vault` (RLS sur `storage.objects`) et active Realtime.
4. **Vérifier dans l'onglet Storage** :
   - Confirmez que le bucket `iceland_vault` est bien marqué **Private** (jamais *Public*).

---

## 3. Préparer les fichiers & auto-héberger les librairies (`vendor/`)

1. **Conservez vos médias existants** à la racine du dossier déployé sur Netlify :
   - Placez toutes les icônes PWA et photos dans le dossier **`images/`** :
     - `images/icon-192.png`, `images/icon-512.png`, `images/icon-maskable-512.png`, `images/apple-touch-icon.png`
     - `images/diamond-beach.jpg`, `images/jokulsarlon.jpg`, `images/reynisfjara.jpg`, `images/keflavik-airport.png`, etc.
2. **Ne publiez jamais les dossiers privés** (`supabase/`, `scripts/`, `README_MIGRATION.md`) dans votre dépôt public ou votre build Netlify (retirez-les avant déploiement ; `netlify.toml` ajoute en plus une redirection de secours 404).
3. **(Recommandé pour 100 % hors-ligne et CSP stricte `'self'`)** :
   - Depuis le dossier du projet sur votre poste, lancez :
     ```bash
     ./scripts/fetch-vendor.sh
     ```
   - Puis dans `_headers`, remplacez la ligne `Content-Security-Policy` par la version commentée ultra-stricte 100 % `'self'`.
   - *Note : sans `fetch-vendor.sh`, l'application charge automatiquement les librairies depuis `jsdelivr`/`unpkg` (mises en cache par `sw.js` après la première visite).*

---

## 4. Déploiement sur Netlify

1. Déployez le dossier (glisser-déposer Netlify Drop ou Git) avec :
   - `index.html`, `styles.css`, `fx.js`, `sw.js`, `manifest.json`, `_headers`, `netlify.toml`
   - `css/`, `js/`, `partials/`, `vendor/` (si généré)
   - Le dossier `images/` (toutes vos photos `.jpg`/`.png` et icônes PWA)
2. Vérifiez les **en-têtes HTTP** dans l'onglet *Network* du navigateur (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-Robots-Tag: noindex, nofollow`, `Content-Security-Policy`).
3. Incrémentez `CACHE_SHELL` dans `sw.js` (ex. `v12`) à chaque mise à jour ultérieure : l'app affichera automatiquement le bandeau *« Nouvelle version disponible — Actualiser »*.

---

## 5. Premier démarrage sur chaque téléphone

1. Ouvrez l'URL Netlify **en ligne** → connectez-vous avec votre e-mail / mot de passe Supabase.
2. Créez un **code PIN local** (4 ou 6 chiffres).
3. Cliquez sur l'icône cadenas en haut à droite → **Biométrie → Activer** pour lier empreinte digitale / Face ID (WebAuthn Passkey plateforme).
4. Ouvrez le **Coffre-fort** (`VI·B`, accessible depuis le Chapitre VI *Valises*) :
   - Le premier des deux crée la **phrase secrète partagée** (min. 8 caractères, idéalement une phrase de 16+ caractères) et notez-la hors-ligne (gestionnaire de mots de passe type Vaultwarden).
   - Le second saisit exactement la même phrase secrète pour lire/ajouter des PDF.
   - Cochez **« Conserver la copie chiffrée hors-ligne »** sur vos PDF critiques (passeports, réservations, assurance, voiture) avant le départ !
5. Visitez une fois la **Météo** et la **Carte** (les tracés OSRM + prévisions 10 jours sont alors mis en cache localement).

---

## 6. Checklist de vérification complète

- **Affichage mobile & PC** : vérifier `document.documentElement.scrollWidth <= window.innerWidth` en `320px`, `360px`, `390px`, `768px`, `1024px`, `1440px` avec tous les tiroirs dépliés, `#addPlaceBox` ouvert, modales ouvertes, visionneuse et coffre-fort ouverts.
- **Sécurité serveur** : tester un appel `GET` vers `https://<projet>.supabase.co/rest/v1/iceland_budget` avec uniquement la clé `anon` (sans JWT utilisateur) → doit retourner `[]` ou `401/403`.
- **XSS** : saisir un nom de dépense ou d'étape contenant `"><img src=x onerror=alert(1)>` → doit s'afficher comme texte brut, aucune alerte.
- **Coffre-fort** : envoyer un PDF + une image, vérifier dans Supabase Storage qu'ils sont des fichiers `.bin` illisibles, tester une mauvaise phrase secrète (erreur propre), fermer la modale et vérifier que l'URL blob est révoquée.
- **Hors-ligne & multi-écrans** : passer en mode avion, ajouter une dépense / cocher un article valise / supprimer une étape → recharger l'app → vérifier que les changements persistent et remontent dès le retour réseau sans résurrection. Modifier 2 dépenses différentes simultanément sur 2 onglets/téléphones → aucune perte.
- **Fluidité** : scroll mobile fluide, pas de scintillement périodique, zéro boucle 404 image dans l'onglet *Network*, zéro erreur console.
- **Point à noter (environnement de build)** : l'archive `.zip` a été vérifiée statiquement (structure, références de fichiers, absence de handlers/styles inline, absence de données personnelles publiques, JSON valide, équilibre syntaxique de base). Un test final dans un vrai navigateur (Chrome/Firefox/Safari iOS) avec votre projet Supabase actif reste indispensable (notamment pour WebAuthn et les règles RLS).
