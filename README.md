# MyGpx

Outil de création, import, édition et export de fichiers GPX.
Une seule base de code (React + TypeScript + Vite + MapLibre GL JS), utilisable de deux façons :
dans le navigateur (hébergée sur Cloudflare) ou en application desktop (Electron).

## Démarrer

```bash
npm install
npm run dev        # serveur de développement → http://localhost:5180
npm test           # tests unitaires (lecture/écriture GPX, statistiques)
npm run build      # vérification des types + build de production dans dist/

npm run desktop:dev    # version desktop en développement (Electron + Vite, rechargement à chaud)
npm run desktop:start  # version desktop sur le build de production
npm run desktop:build  # installeur Windows dans release/ (MyGpx-Setup-x.y.z.exe)

npm run deploy     # build + mise en ligne de la version web sur Cloudflare
```

Un fichier de test est fourni : `samples/exemple-boucle.gpx`.

## Fonctionnalités actuelles

- Import de fichiers GPX 1.0 / 1.1 (bouton ou glisser-déposer, plusieurs fichiers à la fois)
- Affichage des traces, itinéraires et points de passage, avec couleur et visibilité par fichier :
  bouton œil, « Tout afficher » / « Tout masquer », « Afficher seulement cette trace » ;
  double-clic sur un nom pour le renommer
- Création d'une trace : fenêtre de choix du nom et de la couleur, puis tracé
- 8 fonds de carte : Liberty, Bright, Positron (OpenFreeMap), OpenStreetMap, IGN Plan,
  OpenTopoMap, Satellite Esri, IGN Photos aériennes
- Tactile (téléphone, tablette) : toucher un point pour le sélectionner, puis le glisser, ou glisser
  une poignée voisine pour insérer un point ; boutons « Supprimer le point » et « Terminer le tracé ».
  Sur petit écran, la liste des traces s'ouvre avec le bouton « Traces »
- Version web installable et utilisable hors ligne (voir « Hors ligne »)
- Statistiques : distance, D+ / D−, altitudes min / max
- Profil altimétrique interactif, synchronisé avec la carte, repliable (flèche du volet)
- Session conservée : les traces ouvertes, la sélection et la position de la carte sont
  retrouvées au rechargement (stockage local du navigateur)
- Bornes kilométriques sur toutes les traces affichées (bouton « Bornes km »)
- Export en GPX 1.1
- Enregistrement (bouton ou Ctrl+S) dans le fichier de la trace, sans redemander où ; un point orange
  signale les modifications non enregistrées.
  Firefox, Safari et les téléphones ne permettent pas de réécrire un fichier : Ctrl+S y télécharge une copie
- Édition (barre d'outils sur la carte) :
  - **Modifier** (M) : glisser un point pour le déplacer, glisser une poignée blanche pour insérer
    un point, clic droit ou Suppr pour supprimer, clic sur un point de passage pour le renommer
  - **Tracer** (T) : clic pour ajouter des points en fin de trace (ou en début si le premier point
    est sélectionné) ; « Nouveau » crée une trace vide et active cet outil.
    Le tracé peut **suivre les routes et sentiers** : profils Course à pied (par défaut),
    Randonnée, VTT, Vélo route (ou Ligne droite). Chaque clic ajoute une étape calculée, avec
    l'altitude ; Ctrl+Z annule l'étape entière ; clic droit ou Échap pour terminer.
    Sur une trace tracée ainsi, seuls les points cliqués (points de contrôle) sont affichés :
    les déplacer, en insérer (poignée au milieu d'une étape) ou en supprimer recalcule les
    étapes voisines
  - **Couper** (C) : glisser sur le profil (ou cliquer deux fois sur la trace) pour choisir un
    intervalle, ajustable par ses poignées, puis **Supprimer** (Suppr), **Garder** (retire le reste)
    ou **Extraire** (copie dans une nouvelle trace). Un seul clic choisit une position, où l'on peut
    **couper en deux** traces distinctes. Supprimer au milieu laisse un vide ; « Fusionner » le comble
    par une ligne droite
  - **Point** (P) : ajoute un point de passage
  - **Inverser**, **Simplifier** (Douglas-Peucker avec aperçu), **Fusionner** les traces
  - Annuler / rétablir : flèches, Ctrl+Z, Ctrl+Y (ou Ctrl+Maj+Z) ; Échap pour sortir de l'outil

## Structure

```
src/
  lib/gpx/          cœur GPX, sans dépendance à l'interface
    types.ts        modèle de données
    parse.ts        lecture GPX → modèle
    serialize.ts    modèle → GPX 1.1
    stats.ts        distance, dénivelé, profil, emprise
    edit.ts         opérations d'édition (pures, immuables)
    cut.ts          coupe par intervalle de distance
    control.ts      points de contrôle du tracé assisté et recalcul des étapes
    geojson.ts      conversion pour l'affichage MapLibre
  lib/basemaps.ts   définition des fonds de carte
  lib/fileio.ts     ouverture / enregistrement (navigateur ou dialogues natifs desktop)
  lib/useHistory.ts historique annuler / rétablir
  lib/useMedia.ts   détection petit écran / tactile
  lib/pwa.ts        activation du mode hors ligne
  lib/saved.ts      suivi des modifications non enregistrées
  lib/session.ts    sauvegarde de la session (IndexedDB)
  lib/mapView.ts    dernière vue de la carte
  lib/routing.ts    calcul d'itinéraire (BRouter)
  components/       carte, barre latérale, profil, sélecteur de fond
  types/desktop.d.ts  contrat de l'API exposée par Electron
electron/
  main.mjs          processus principal : fenêtre, dialogues natifs, fichiers ouverts par le système
  preload.cjs       pont vers la page (window.mygpxDesktop)
scripts/desktop-dev.mjs  lancement Vite + Electron en développement
public/_headers     en-têtes HTTP servis par Cloudflare
public/manifest.webmanifest  installation de la version web (nom, icônes)
pwa/sw.js           service worker (complété au build par vite.config.ts)
wrangler.jsonc      configuration Cloudflare
build/              icônes de l'application desktop (icon.ico, icon.png)
electron-builder.yml  empaquetage desktop
```

## Données enregistrées

MyGpx sert à préparer des parcours, pas à archiver des activités. Il ne lit et n'écrit que :

- pour chaque point : latitude, longitude, altitude, et le point de contrôle d'un tracé assisté ;
- pour chaque point de passage : position et nom ;
- le nom du fichier, des traces et des itinéraires.

Tout le reste (heures, fréquence cardiaque, cadence, descriptions, auteur, symboles, liens…) est
ignoré : **enregistrer par-dessus le fichier d'une montre efface ces données, sans avertissement**.

## Notes techniques

- Points de contrôle : un point cliqué en mode Tracer porte la propriété `ctrl` (profil de
  l'étape qui y arrive). À l'export, elle est écrite dans une extension GPX propre à MyGpx
  (`<extensions><mygpx:ctrl>running</mygpx:ctrl></extensions>`, espace de noms
  `https://github.com/Bothan-tarot/MyGPX/xmlns/1`) : le fichier reste conforme au schéma
  GPX 1.1, les autres logiciels l'ignorent, et MyGpx retrouve une trace éditable avec
  recalcul au réimport. Si un autre logiciel réenregistre le fichier sans ses extensions,
  la trace redevient une trace ordinaire.
- Le profil « Course à pied » n'existe pas sur le serveur BRouter public : c'est le profil
  `hiking-mountain` avec des réglages passés dans l'URL (sentiers limités au niveau T2,
  sans préférence pour les itinéraires de randonnée).

- MapLibre 6 charge son worker depuis une URL relative à son propre module, ce qui ne
  fonctionne pas une fois regroupé par Vite : l'URL est fournie explicitement
  (`setWorkerUrl`, dans `MapView.tsx`).
- En mode développement, l'instance de carte est exposée sur `window.__mygpxMap`
  pour les tests de bout en bout.

## Web et desktop

Les deux versions partagent tout le code de `src/`. La seule différence passe par
`src/lib/fileio.ts` : si `window.mygpxDesktop` existe (exposé par `electron/preload.cjs`),
l'ouverture et l'export utilisent les dialogues natifs ; sinon, les API du navigateur.
La session (IndexedDB) et les préférences (localStorage) fonctionnent à l'identique.

### Version web (Cloudflare)

Le site est un ensemble de fichiers statiques (`dist/`) servi par Cloudflare Workers
(`wrangler.jsonc`), sans code serveur. Deux façons de publier :

- **Automatique (recommandé)** : dans le tableau de bord Cloudflare, *Workers & Pages →
  Créer → Importer un dépôt Git*, choisir `Bothan-tarot/MyGPX`, commande de build
  `npm run build`, commande de déploiement `npx wrangler deploy`. Chaque push sur `main`
  met le site en ligne, et chaque branche obtient une URL de prévisualisation.
- **Manuelle** : `npx wrangler login` une fois, puis `npm run deploy`.

Le site est servi sur `https://mygpx.<compte>.workers.dev` ; un domaine personnalisé
s'ajoute dans *Paramètres → Domaines et routes*.

#### Hors ligne

Après une première visite, l'application s'ouvre sans réseau, et peut être installée depuis le
menu du navigateur (« Installer » ou « Ajouter à l'écran d'accueil »). Une nouvelle version est
téléchargée en arrière-plan et s'affiche à l'ouverture suivante.

- Disponibles hors ligne : ouverture, affichage, édition et export des traces.
- Non disponibles : le calcul d'itinéraire (rester en « Ligne droite ») et les fonds de carte, dont
  les conditions d'usage limitent le téléchargement. Si le fond ne charge pas, les traces
  s'affichent sur un fond uni, et la carte revient avec le réseau.
- Le service worker n'est actif que sur le build de production (`npm run build && npm run preview`).

### Version desktop (Electron)

- L'interface est servie par un protocole `app://mygpx/` plutôt que `file://` : origine
  stable, donc IndexedDB, localStorage, workers et requêtes réseau fonctionnent comme sur le web.
- La page n'a aucun accès à Node (`contextIsolation`, `sandbox`) : seules les fonctions de
  `window.mygpxDesktop` sont disponibles.
- L'installeur associe les fichiers `.gpx` à MyGpx : un double-clic ouvre le fichier, dans la
  fenêtre existante si l'appli tourne déjà (instance unique).
- Les liens externes (attributions des cartes) s'ouvrent dans le navigateur par défaut.
- À faire avant une diffusion : une signature de code (sans elle, Windows SmartScreen affiche un avertissement).
  Les installeurs macOS (`dmg`) et Linux (`AppImage`) sont configurés mais doivent être
  construits sur leur système respectif.

## Fonds de carte : conditions d'utilisation

- **OpenFreeMap** : gratuit, sans clé.
- **OpenStreetMap** : soumis à la [politique d'usage des tuiles](https://operations.osmfoundation.org/policies/tiles/).
  Pas d'usage intensif ni de téléchargement en masse.
- **Esri World Imagery** : usage raisonnable, l'attribution doit rester affichée.
- **IGN (Géoplateforme)** : données ouvertes, sans clé.
- **OpenTopoMap** : CC-BY-SA, usage raisonnable.

## Calcul d'itinéraire

Le tracé assisté utilise le serveur public [BRouter](https://brouter.de) (données OpenStreetMap,
altitude SRTM), gratuit et sans clé. C'est un service communautaire : une requête par clic,
jamais d'appels en masse. Pour un usage intensif, BRouter peut être auto-hébergé
(il suffit alors de changer `BROUTER_URL` dans `src/lib/routing.ts`).

## Pistes pour la suite

- Sélection d'une portion de trace (suppression, export partiel)
- Ajout d'altitude depuis un modèle numérique de terrain
- Relief 3D, export de plusieurs fichiers fusionnés
