# MyGpx

Outil de création, import, édition et export de fichiers GPX.
Application web (React + TypeScript + Vite + MapLibre GL JS), conçue pour devenir
une application desktop (Electron ou Tauri) plus tard.

## Démarrer

```bash
npm install
npm run dev        # serveur de développement → http://localhost:5180
npm test           # tests unitaires (lecture/écriture GPX, statistiques)
npm run build      # vérification des types + build de production dans dist/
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
- Statistiques : distance, durée, D+ / D−, altitudes min / max
- Profil altimétrique interactif, synchronisé avec la carte, repliable (flèche du volet)
- Session conservée : les traces ouvertes, la sélection et la position de la carte sont
  retrouvées au rechargement (stockage local du navigateur)
- Bornes kilométriques sur toutes les traces affichées (bouton « Bornes km »)
- Export en GPX 1.1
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
  - **Couper** (C) : coupe une trace en deux au point cliqué
  - **Point** (P) : ajoute un point de passage
  - **Inverser**, **Simplifier** (Douglas-Peucker avec aperçu), **Fusionner** les traces
  - Annuler / rétablir : Ctrl+Z, Ctrl+Y (ou Ctrl+Maj+Z) ; Échap pour sortir de l'outil

## Structure

```
src/
  lib/gpx/          cœur GPX, sans dépendance à l'interface
    types.ts        modèle de données
    parse.ts        lecture GPX → modèle
    serialize.ts    modèle → GPX 1.1
    stats.ts        distance, dénivelé, profil, emprise
    edit.ts         opérations d'édition (pures, immuables)
    control.ts      points de contrôle du tracé assisté et recalcul des étapes
    geojson.ts      conversion pour l'affichage MapLibre
  lib/basemaps.ts   définition des fonds de carte
  lib/fileio.ts     ouverture / enregistrement (à remplacer pour la version desktop)
  lib/useHistory.ts historique annuler / rétablir
  lib/session.ts    sauvegarde de la session (IndexedDB)
  lib/mapView.ts    dernière vue de la carte
  lib/routing.ts    calcul d'itinéraire (BRouter)
  components/       carte, barre latérale, profil, sélecteur de fond
```

## Notes techniques

- Points de contrôle : un point cliqué en mode Tracer porte la propriété interne `ctrl`
  (profil de l'étape qui y arrive). Elle n'est pas exportée : une fois le GPX réimporté,
  la trace redevient une trace ordinaire (tous ses points sont éditables).
- Le profil « Course à pied » n'existe pas sur le serveur BRouter public : c'est le profil
  `hiking-mountain` avec des réglages passés dans l'URL (sentiers limités au niveau T2,
  sans préférence pour les itinéraires de randonnée).

- MapLibre 6 charge son worker depuis une URL relative à son propre module, ce qui ne
  fonctionne pas une fois regroupé par Vite : l'URL est fournie explicitement
  (`setWorkerUrl`, dans `MapView.tsx`).
- En mode développement, l'instance de carte est exposée sur `window.__mygpxMap`
  pour les tests de bout en bout.

## Vers la version desktop

Tout l'accès aux fichiers passe par `src/lib/fileio.ts`, et la sauvegarde de session par
`src/lib/session.ts`. Pour Electron ou Tauri, il suffira
de réimplémenter ces trois fonctions avec les boîtes de dialogue natives. Le build utilise
déjà des chemins relatifs (`base: './'`), ce qui permet de le charger en `file://`.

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

- Conserver les points de contrôle à l'export (extension GPX), pour pouvoir rééditer une
  trace assistée après réimport
- Sélection d'une portion de trace (suppression, export partiel)
- Édition tactile (tablette)
- Ajout d'altitude depuis un modèle numérique de terrain
- Relief 3D, export de plusieurs fichiers fusionnés
- Conservation des extensions GPX (Garmin, Strava…) à l'export
