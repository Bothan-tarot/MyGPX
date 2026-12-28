# MyGpx

Outil de création, import, édition et export de fichiers GPX.
Application web (React + TypeScript + Vite + MapLibre GL JS), conçue pour devenir
une application desktop (Electron ou Tauri) plus tard.

## Démarrer

```bash
npm install
npm run dev        # serveur de développement → http://localhost:5173
npm test           # tests unitaires (lecture/écriture GPX, statistiques)
npm run build      # vérification des types + build de production dans dist/
```

Un fichier de test est fourni : `samples/exemple-boucle.gpx`.

## Fonctionnalités actuelles

- Import de fichiers GPX 1.0 / 1.1 (bouton ou glisser-déposer, plusieurs fichiers à la fois)
- Affichage des traces, itinéraires et points de passage, avec couleur et visibilité par fichier
- 8 fonds de carte : Liberty, Bright, Positron (OpenFreeMap), OpenStreetMap, IGN Plan,
  OpenTopoMap, Satellite Esri, IGN Photos aériennes
- Statistiques : distance, durée, D+ / D−, altitudes min / max
- Profil altimétrique interactif, synchronisé avec la carte
- Export en GPX 1.1
- Édition (barre d'outils sur la carte) :
  - **Modifier** (M) : glisser un point pour le déplacer, glisser une poignée blanche pour insérer
    un point, clic droit ou Suppr pour supprimer, clic sur un point de passage pour le renommer
  - **Tracer** (T) : clic pour ajouter des points en fin de trace (ou en début si le premier point
    est sélectionné) ; « Nouveau » crée une trace vide et active cet outil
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
    geojson.ts      conversion pour l'affichage MapLibre
  lib/basemaps.ts   définition des fonds de carte
  lib/fileio.ts     ouverture / enregistrement (à remplacer pour la version desktop)
  lib/useHistory.ts historique annuler / rétablir
  components/       carte, barre latérale, profil, sélecteur de fond
```

## Notes techniques

- MapLibre 6 charge son worker depuis une URL relative à son propre module, ce qui ne
  fonctionne pas une fois regroupé par Vite : l'URL est fournie explicitement
  (`setWorkerUrl`, dans `MapView.tsx`).
- En mode développement, l'instance de carte est exposée sur `window.__mygpxMap`
  pour les tests de bout en bout.

## Vers la version desktop

Tout l'accès aux fichiers passe par `src/lib/fileio.ts`. Pour Electron ou Tauri, il suffira
de réimplémenter ces trois fonctions avec les boîtes de dialogue natives. Le build utilise
déjà des chemins relatifs (`base: './'`), ce qui permet de le charger en `file://`.

## Fonds de carte : conditions d'utilisation

- **OpenFreeMap** : gratuit, sans clé.
- **OpenStreetMap** : soumis à la [politique d'usage des tuiles](https://operations.osmfoundation.org/policies/tiles/).
  Pas d'usage intensif ni de téléchargement en masse.
- **Esri World Imagery** : usage raisonnable, l'attribution doit rester affichée.
- **IGN (Géoplateforme)** : données ouvertes, sans clé.
- **OpenTopoMap** : CC-BY-SA, usage raisonnable.

## Pistes pour la suite

- Tracé qui suit les routes et sentiers (BRouter, OSRM, GraphHopper)
- Sélection d'une portion de trace (suppression, export partiel)
- Édition tactile (tablette)
- Ajout d'altitude depuis un modèle numérique de terrain
- Relief 3D, export de plusieurs fichiers fusionnés
- Conservation des extensions GPX (Garmin, Strava…) à l'export
