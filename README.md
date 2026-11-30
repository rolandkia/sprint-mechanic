# Sprint Vidéo — prototype

**En ligne : https://sprint-video.vercel.app**

Site web qui analyse une vidéo de sprint (100 / 200 / 400 m) et donne, appui par appui :

- le **nombre d'appuis** et le pied (gauche / droit) ;
- la **longueur de chaque pas** ;
- la **fréquence** et la **durée** de chaque pas ;
- la **vitesse** (par pas, et une courbe continue d'après les hanches) ;
- les **temps de contact** au sol et les **temps de vol**.

Tout tourne dans le navigateur : la vidéo n'est envoyée nulle part. Le squelette est détecté
avec [MediaPipe Pose](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker).

Deux façons de filmer :

- **Caméra libre** (téléphone à la main, panoramique, zoom) : le mouvement de la caméra est compensé,
  l'athlète est suivi même parmi d'autres coureurs. Les distances viennent des **temps de passage**
  à des repères connus (départ, 100 m, arrivée…).
- **Caméra fixe + plots** : la plus précise, pour analyser finement 10-20 m de course.

## Lancer le site

```bash
npm start
```

(ou `python3 serve.py`), puis ouvrir <http://localhost:8000>.
Le site doit être servi en `http://` : ouvrir `index.html` directement ne fonctionne pas.
Une connexion internet est nécessaire au premier lancement, pour télécharger le modèle de squelette.

Le bouton **« Voir un exemple de résultats »** montre l'écran de résultats sur une course simulée, sans vidéo.

## Mise en ligne

Le site est hébergé sur Vercel et relié à ce dépôt GitHub :

- chaque `git push` sur `main` met à jour https://sprint-video.vercel.app (en une trentaine de secondes) ;
- une autre branche obtient sa propre adresse de prévisualisation, pratique pour tester avant de publier.

Le site est 100 % statique (pas d'étape de construction) ; `.vercelignore` écarte les fichiers inutiles en ligne
(tests, serveur local, vidéos d'essai).

## Utilisation

1. **Vidéo** : glisser le fichier. La cadence (images/s) est lue dans le fichier MP4/MOV.
   Si la vidéo a été exportée au ralenti (par exemple un 240 i/s qui se lit à 30 i/s), choisir le facteur (×8).
2. **Zone et athlète** : avancer au début du passage à analyser, cliquer sur « Choisir l'athlète ici »
   puis cliquer sur lui — ou tracer un cadre autour de lui s'il y a d'autres coureurs proches.
   « Fin ici » limite la fin de la zone.
3. **Distances** :
   - *Caméra libre* : saisir la taille de l'athlète et, surtout, des **temps de passage** : mettre la vidéo
     à l'instant où il passe un repère connu, saisir la distance, « Passage ici ». Au moins deux
     (départ et arrivée) ; plus il y en a, plus on voit l'évolution de la vitesse.
   - *Caméra fixe + plots* : 4 plots (2 sur chaque ligne du couloir, à deux distances connues), cliqués
     dans l'ordre du schéma. La grille jaune (1 trait = 1 m) doit suivre les lignes de la piste.
4. **Analyse** : 10 à 15 images/s analysées (≈ 1 min 30 pour un 200 m filmé à 50 i/s).

Résultats : tuiles de synthèse, temps de passage par tronçon (vitesse, nombre de pas, longueur, fréquence),
graphiques, tableau appui par appui (un clic sur une ligne amène la vidéo sur l'appui), export CSV
(format Excel français : `;` et virgule décimale).

## Bien filmer

| | Recommandé | Pourquoi |
|---|---|---|
| Angle | de côté, ou de trois quarts | de face, les appuis lointains se détectent mal |
| Caméra | à la main OK (suivre l'athlète, zoomer) ; trépied pour la précision maximale | le mouvement est compensé |
| Cadrage | athlète assez grand, le moins souvent caché | les pertes de suivi font manquer des appuis |
| Cadence | 60 i/s minimum ; ralenti 120-240 i/s idéal | à 30-50 i/s, temps de contact approximatifs |
| Repères | noter des temps de passage (départ, 100 m, arrivée…) | ils calent vitesse et longueur de pas |
| Envoi | fichier original (AirDrop, câble, Drive) | WhatsApp réduit fortement la qualité |

## Comment ça marche

```
vidéo ─► mouvement de la caméra estimé sur le décor (blocs texturés, ajustement robuste)
      ─► squelette dans une fenêtre qui suit l'athlète (MediaPipe, 33 points)
      ─► stabilisation : tout est ramené dans le repère de la première image
      ─► position au sol de la pointe des pieds (homographie, ou échelle d'après la taille de l'athlète)
      ─► appuis = périodes où le pied ne bouge plus (seuil de vitesse, puis tolérance de position)
      ─► pas, fréquence, vitesse par pas, contact, vol + courbe de vitesse des hanches
```

Quelques choix importants (détails en commentaires dans [js/analysis.js](js/analysis.js)) :

- **Projection sur la ligne de course** : avec une caméra basse, la profondeur est très sensible au bruit
  vertical du squelette. On ne garde que la position horizontale à l'image, ramenée sur la ligne de chaque pied.
- **Appuis alternés** : les appuis sont numérotés gauche / droite par alternance, ce qui corrige les
  inversions de jambes fréquentes de MediaPipe vu de profil.
- **Durée du pas mesurée entre milieux d'appui** : les erreurs sur la pose et le décollage se compensent.
- **Suivi de l'athlète** : sa position est prévue d'après sa vitesse par rapport au décor ; une personne
  immobile qu'il croise (officiel, spectateur) est écartée, ainsi que les silhouettes de taille ou de
  couleur de maillot trop différentes.
- **Temps de passage** : vitesse exacte par tronçon ; longueur des pas = vitesse × durée d'un pas.

## Précision (mesurée sur des courses simulées)

`npm test` lance 9 scénarios (caméra basse, caméra en tribune en biais, 30 i/s, inversion des jambes,
sans calibration, téléphone qui suit l'athlète, temps de passage, vue de face) avec un squelette bruité :

| Mesure | 240 i/s | 30 i/s |
|---|---|---|
| Appuis détectés | tous, aucune fausse détection | tous |
| Longueur de pas | ±1-3 cm | ±4 cm |
| Durée du pas | ±5-12 ms | ±11 ms |
| Temps de contact | ±13-22 ms | ±25 ms |
| Vitesse par pas | ±3-5 % (moyenne sur la zone ±0,3 %) | ±5 % (moyenne ±0,3 %) |

Sans calibration (échelle d'après la taille de l'athlète) : longueurs de pas à ±15 cm environ (≈ 7 %).
Téléphone qui suit l'athlète, de côté : tous les appuis retrouvés, longueurs à ±15 cm.

⚠️ Ces chiffres viennent de simulations. Premier essai réel : un 200 m filmé des tribunes (50 i/s,
panoramique et zoom) — athlète suivi sur environ 70 % des images, 77 appuis détectés sur ~97,
vitesse et longueur moyennes calées sur les temps de passage. À comparer avec un chronométrage.

## Limites du prototype

- Le suivi peut perdre l'athlète quand il est caché (abri, autres coureurs) : des appuis manquent alors,
  mais la vitesse par tronçon (temps de passage) reste juste.
- Vue de face : appuis lointains mal détectés, longueurs uniquement grâce aux temps de passage.
- Un seul athlète analysé à la fois.
- Format vidéo : celui que lit le navigateur. Les `.mov` HEVC d'iPhone passent dans Safari et Chrome sur Mac ;
  sinon, choisir « Le plus compatible » dans les réglages de l'appareil photo.
- 3 000 images maximum par analyse (12 s à 240 i/s).

## Fichiers

| Fichier | Rôle |
|---|---|
| [index.html](index.html), [css/style.css](css/style.css) | page et style |
| [js/app.js](js/app.js) | interface : vidéo, clics, lancement, résultats |
| [js/pose.js](js/pose.js) | MediaPipe : modèle, lecture image par image, suivi de l'athlète |
| [js/motion.js](js/motion.js) | mouvement de la caméra estimé sur le décor |
| [js/mp4.js](js/mp4.js) | cadence exacte lue dans l'en-tête MP4 / MOV |
| [js/analysis.js](js/analysis.js) | moteur : appuis et mesures (sans dépendance, testé) |
| [js/geometry.js](js/geometry.js) | homographie pixels ↔ mètres |
| [js/overlay.js](js/overlay.js), [js/charts.js](js/charts.js) | dessins sur la vidéo, graphiques |
| [js/simulate.js](js/simulate.js) | course simulée (tests + exemple) |
| [tests/analysis.test.js](tests/analysis.test.js) | tests du moteur (`npm test`) |
| [serve.py](serve.py) | petit serveur local sans cache |
| `samples/` | vidéos d'essai (non nécessaires au site) |

## Pistes pour la suite

- Valider sur de vraies vidéos du club, avec un chronométrage de référence.
- Suivi plus robuste (plusieurs coureurs suivis en parallèle pour ne jamais confondre).
- Repérage automatique des lignes de la piste (100 m, zones de relais) pour placer les passages tout seul.
- Profil force-vitesse (méthode Samozino) sur les 30 premiers mètres.
- Historique par athlète et comparaison entre séances.
