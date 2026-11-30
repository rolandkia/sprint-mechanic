# Sprint Vidéo

**Filme ton sprint au téléphone, obtiens tes chiffres appui par appui.**

Sprint Vidéo analyse une vidéo de course (100, 200, 400 m) directement dans le navigateur : nombre d'appuis,
longueur et fréquence des pas, vitesse, temps de passage, temps de contact au sol et de vol.
Pas de cellules, pas de capteurs, pas de compte : la vidéo ne quitte jamais ton appareil.

**▶ En ligne : [sprint-video.vercel.app](https://sprint-video.vercel.app)**

<p align="center">
  <img src="docs/mobile-accueil.png" alt="Écran d'accueil sur téléphone : ajouter la vidéo de sa course" width="250">
  &nbsp;
  <img src="docs/mobile-resultats.png" alt="Résultats sur téléphone : vitesse, longueur de pas, fréquence, temps de contact" width="250">
</p>
<p align="center">
  <img src="docs/ordinateur-resultats.png" alt="Résultats sur ordinateur : résumé de la course et graphiques" width="760">
</p>
<p align="center"><sub>Captures réalisées avec l'exemple intégré (course simulée).</sub></p>

---

## Ce que ça mesure

| Mesure | Comment |
|---|---|
| **Appuis** (pied gauche / droit) | Moments où la pointe du pied reste immobile au sol |
| **Longueur de pas** | Distance entre deux appuis successifs |
| **Fréquence** | Nombre de pas par seconde, pas à pas |
| **Vitesse** | Par pas, par tronçon, et en continu d'après les hanches |
| **Temps de passage** | Temps et vitesse entre des repères que tu indiques (départ, 100 m, arrivée…) |
| **Temps de contact et de vol** | Durée de chaque appui au sol et de chaque phase en l'air |

Chaque appui se revoit sur la vidéo d'un toucher, et tout s'exporte en CSV (format Excel français).

## Comment l'utiliser

1. **Ajoute ta vidéo** depuis ta pellicule. La cadence (images par seconde) est lue dans le fichier.
2. **Désigne-toi au départ** : touche « C'est moi, ici », puis touche-toi sur l'image (ou trace un cadre
   s'il y a d'autres coureurs tout près).
3. **Donne les distances** :
   - *Caméra libre* (téléphone à la main, panoramique, zoom) : ta taille et au moins deux **temps de
     passage** — mets la vidéo à l'instant où tu passes un repère connu et touche « Passage ici ».
   - *Caméra fixe* : 4 plots au sol à deux distances connues, touchés sur la vidéo. C'est le plus précis.
4. **Lance l'analyse** avec le bouton au pouce, puis lis tes résultats.

Pas de vidéo sous la main ? Le bouton « Voir un exemple de résultats » montre une analyse sur une course simulée.

## Comment ça marche

```mermaid
flowchart LR
    V[Vidéo<br>du téléphone] --> M[Mouvement de la caméra<br>estimé sur le décor]
    V --> P[Squelette de l'athlète<br>MediaPipe Pose]
    M --> S[Stabilisation<br>tout dans un même repère]
    P --> S
    S --> A[Appuis<br>pied immobile au sol]
    A --> R[Pas, fréquence,<br>contact, vol]
    D[Temps de passage<br>ou plots au sol] --> R
    R --> U[Résultats,<br>graphiques, CSV]
```

1. **Le squelette** de l'athlète (33 points : hanches, genoux, chevilles, pointes de pied…) est détecté image
   par image avec MediaPipe Pose. La détection se fait dans une fenêtre qui suit l'athlète : un coureur lointain,
   petit à l'image, reste détectable.
2. **Le mouvement de la caméra** (panoramique, zoom, main qui tremble) est mesuré sur le décor : des blocs
   d'image texturés, hors des coureurs, sont retrouvés d'une image à l'autre, puis un ajustement robuste écarte
   ceux qui bougent pour de vrai.
3. **La stabilisation** ramène chaque squelette dans le repère de la première image : le pied d'appui redevient
   immobile, même si le téléphone a suivi la course.
4. **Les appuis** sont les périodes où la pointe d'un pied ne bouge plus. Ils alternent gauche / droite, ce qui
   corrige les inversions de jambes fréquentes quand on est filmé de profil.
5. **Les distances** viennent soit des plots au sol (une homographie convertit les pixels en mètres sur la piste),
   soit des temps de passage, complétés par la taille de l'athlète.

Le suivi de l'athlète écarte les personnes immobiles qu'il croise (officiels, spectateurs) et s'appuie sur la
couleur du maillot, apprise au départ, pour ne pas confondre l'athlète avec un coureur voisin.

## Technologies

| | |
|---|---|
| **Interface** | HTML, CSS et JavaScript natifs (modules ES), sans framework ni étape de construction |
| **Squelette** | [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (Pose Landmarker), exécuté dans le navigateur via WebAssembly et WebGL |
| **Graphiques** | [Chart.js](https://www.chartjs.org/) |
| **Vidéo** | Élément `<video>` et Canvas 2D ; cadence lue dans l'en-tête MP4 / MOV |
| **Typographie** | Nunito (Google Fonts) |
| **Tests** | Lanceur de tests intégré à Node.js (`node --test`) sur des courses simulées |
| **Hébergement** | Site statique sur Vercel, déployé à chaque `git push` sur `main` |

## Précision

Le moteur est testé sur **10 courses simulées** (`npm test`), avec un squelette volontairement bruité :
caméra basse, caméra en tribune en biais, 30 i/s, jambes inversées, sans calibration, téléphone qui suit
l'athlète, temps de passage, vue de face.

| Mesure | Caméra fixe + plots, 240 i/s | Caméra libre + temps de passage |
|---|---|---|
| Appuis détectés | tous, sans fausse détection | tous de côté ; vue de face plus fragile |
| Longueur de pas | ±1 à 3 cm | ±5 à 10 % |
| Vitesse | ±3 à 5 % par pas, ±0,3 % en moyenne | exacte par tronçon si les passages le sont |
| Temps de contact | ±13 à 22 ms | ±25 ms et plus sous 100 i/s |

Premier essai réel : un 200 m filmé des tribunes à 50 i/s, avec panoramique, zoom et quatre coureurs.
L'athlète est suivi sur 82 % des images sans être confondu avec ses voisins, 86 appuis sont détectés,
et la course ressort à environ 99 pas de 2,0 m à 4,3 pas par seconde (4,4 dans le virage, 3,7 dans la dernière
ligne droite), calés sur les temps de passage.

> Ces chiffres viennent de simulations et d'un premier essai : ils n'ont pas encore été comparés à un chronométrage
> de référence (cellules, Freelap).

**Limites connues** : temps de contact approximatifs sous 100 i/s ; appuis manqués quand l'athlète est caché ;
vue de face peu fiable pour les appuis lointains ; 3 000 images au maximum par analyse (12 s à 240 i/s).

## Bien filmer

- **De côté** de préférence ; suivre le coureur et zoomer est accepté.
- **60 i/s minimum**, ralenti 120 ou 240 i/s pour des temps de contact précis.
- Le coureur **assez grand** à l'image, le moins souvent caché.
- Pas besoin d'être seul : un **maillot d'une couleur différente** des coureurs voisins aide beaucoup le suivi.
- **Au moins deux temps de passage** connus : le départ et l'arrivée suffisent.
- Le **fichier d'origine** (AirDrop, câble, Drive) plutôt que WhatsApp, qui dégrade la vidéo.

## Lancer le projet en local

```bash
git clone git@github.com:rolandkia/sprint-mechanic.git
cd sprint-mechanic
npm start
```

Puis ouvrir <http://localhost:8000>. Le site doit être servi en `http://` : ouvrir `index.html` directement
ne fonctionne pas. Une connexion est nécessaire au premier lancement, pour télécharger le modèle de squelette.

Tests du moteur d'analyse :

```bash
npm test
```

## Structure du projet

```
index.html            page unique : vidéo, étapes, résultats, conseils
css/style.css         style (jetons de couleur, mise en page téléphone puis ordinateur)
js/
  app.js              interface : vues, vidéo, désignation de l'athlète, passages, résultats
  pose.js             MediaPipe : lecture image par image, suivi de l'athlète
  motion.js           mouvement de la caméra estimé sur le décor
  analysis.js         moteur : appuis, pas, vitesses, temps de passage (sans dépendance, testé)
  geometry.js         homographie pixels ↔ mètres
  overlay.js          dessins sur la vidéo (squelette, appuis, repères)
  charts.js           graphiques
  mp4.js              cadence exacte lue dans l'en-tête MP4 / MOV
  simulate.js         course simulée (tests et exemple)
tests/                tests du moteur (npm test)
docs/                 captures d'écran du README
serve.py              serveur local sans cache
PRODUCT.md            fiche produit (utilisateurs, usages, principes)
DESIGN.md             système visuel (couleurs, typographie, composants)
```

## Mise en ligne

Le site est hébergé sur Vercel et relié à ce dépôt : chaque `git push` sur `main` met à jour
[sprint-video.vercel.app](https://sprint-video.vercel.app) en une trentaine de secondes, et une autre branche obtient
sa propre adresse de prévisualisation. `.vercelignore` écarte du site les tests, le serveur local et les vidéos d'essai.

## Confidentialité

Toute l'analyse tourne dans ton navigateur. La vidéo n'est jamais envoyée : seuls le code du site et le modèle de
squelette (Google, via le CDN jsDelivr) sont téléchargés.

## Pistes pour la suite

- Valider les mesures contre un chronométrage de référence.
- Suivi encore plus robuste quand les coureurs se croisent.
- Repérage automatique des marquages de piste (100 m, zones de relais) pour placer les passages.
- Profil force-vitesse sur les 30 premiers mètres.
- Historique de tes courses et comparaison d'une séance à l'autre.
