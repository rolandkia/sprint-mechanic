# Sprint Vidéo

**Filme ton sprint au téléphone, obtiens tes chiffres appui par appui.**

Sprint Vidéo analyse une vidéo de course (100, 200, 400 m) directement dans le navigateur : nombre d'appuis,
longueur et fréquence des pas, vitesse, temps de passage, temps de contact au sol et de vol.
Pas de cellules, pas de capteurs, pas de compte : la vidéo ne quitte jamais ton appareil.

**▶ En ligne : [sprint-video.vercel.app](https://sprint-video.vercel.app)**

<p align="center">
  <img src="docs/images/mobile-accueil.png" alt="Écran d'accueil sur téléphone : ajouter la vidéo de sa course" width="250">
  &nbsp;
  <img src="docs/images/mobile-resultats.png" alt="Résultats sur téléphone : un dossard blanc à bandeau jaune fluo, le chiffre principal en très grand, puis la frise des appuis" width="250">
</p>
<p align="center">
  <img src="docs/images/ordinateur-resultats.png" alt="Résultats sur ordinateur : le dossard à gauche, les graphiques dépliés à droite" width="760">
</p>
<p align="center"><sub>Captures réalisées avec l'exemple intégré (course simulée).</sub></p>

**Documentation** : [dossier technique](docs/dossier-technique.md) (pourquoi, comment, étapes, suite) ·
[suivi, mesures et précision](docs/suivi-et-precision.md) · [protocole de validation](docs/validation.md) ·
[système visuel](DESIGN.md) · [fiche produit](PRODUCT.md)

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
| **Passages cachés** | Quand l'athlète n'est pas visible (obstacle, autre coureur), le nombre de pas faits sans être vus est estimé, puis vérifié par l'alternance des pieds |
| **Confiance** | Une note sur 5 pour chaque famille de mesures, avec ce qui la limite |
| **Vitesse le long de la piste** | Sur 100, 200 ou 400 m filmés d'un point fixe en pivotant : la forme connue de la piste et tes temps de passage donnent ta position à chaque instant (encore à valider sur de vraies courses) |
| **Technique à la pose du pied** | Pied devant le bassin, angle du tibia, inclinaison du tronc, cuisse libre, par phase (accélération, vitesse max, fin de course) et jambe par jambe, avec des repères |
| **Genou, talon, bassin, bras** | Angle du genou à la pose et son écrasement, retour du talon, oscillation du bassin, coude et balancement des bras, avec l'écart gauche / droite |
| **Ta foulée en 5 images** | Pose, milieu d'appui, décollage, vol, pose suivante : une planche à enregistrer |

Chaque appui se revoit sur la vidéo d'un toucher, et tout s'exporte en CSV (format Excel de la langue choisie).

Le site est en **français et en anglais** : la langue du navigateur si c'est le français, sinon l'anglais. Le bouton « EN » / « FR » en haut en change.
La vidéo se zoome (pincer, boutons + et −, Ctrl + molette) et le mode **Suivre** garde l'athlète au centre de
l'image, pendant l'analyse comme en relecture image par image.

**Sous la vidéo, une fiche suit le pas en cours**, en gros chiffres : longueur et durée du pas, temps de contact,
temps de vol, vitesse, puis tronc, tibia, cuisse libre, genou à la pose et pied devant le bassin. Elle reste sur un
pas jusqu'à l'appui suivant ; pendant l'appui, les angles sont aussi dessinés sur le squelette. Rien ne cache
l'athlète, et en glissant le curseur de temps l'image suit.

**La vidéo annotée s'enregistre** (« Exporter la vidéo », sous la vidéo ou dans les résultats) : la zone analysée,
redessinée image par image avec le squelette, les appuis numérotés, les angles pendant l'appui et la fiche du pas
avec un chrono. Elle se règle d'un toucher : toute la zone, la phase de vitesse max ou cinq appuis autour de celui
affiché ; image entière ou cadrage qui suit l'athlète (lissé, sans secousse à chaque foulée) ; ralenti ×2, ×4 ou ×8,
avec, au choix, une pause de 0,6 s à chaque pose du pied (angles dessinés) ; et ce qui est dessiné dessus. La fiche se range là où le téléphone a de la
place : en colonne à droite d'une vidéo en largeur, en bande sous une vidéo en hauteur. Le fichier est un MP4
(H.264) créé dans le navigateur (WebCodecs : Safari 16.4, Chrome 94 et plus récents) ; sur téléphone, « Enregistrer
ou partager » ouvre le partage (Photos, Messages, WhatsApp…). Rien n'est envoyé.

## Comment l'utiliser

1. **Ajoute ta vidéo** depuis ta pellicule. La cadence (images par seconde) est détectée toute seule : lue dans
   l'en-tête du fichier (MP4, MOV), sinon estimée en lisant quelques images. Tu peux la corriger. Si la vidéo se
   lit au ralenti (un 240 i/s exporté en 30, par exemple), indique le facteur de ralenti (ici ×8) pour que les
   temps restent réels. Si tu ne le connais pas, l'app le retrouve après l'analyse et te le propose ; elle
   prévient aussi quand la vitesse de la vidéo change en cours de route (ralenti d'iPhone incrusté à l'export).
2. **Désigne-toi au départ** : touche « Me désigner ». Les coureurs présents sur l'image sont repérés et numérotés :
   touche ta vignette (ou ton cadre sur l'image). Pas encore au départ ? Avance d'abord avec la molette. Trop petit ?
   Zoome, ou trace un cadre autour de toi. D'autres coureurs tout près ? Coche « Peloton serré » sous les vignettes :
   l'app les suit aussi, c'est plus lent mais elle te confond bien moins souvent avec eux. Tu passes derrière un mur,
   des tapis de saut, un panneau ? Mets la vidéo à ce moment, touche « Obstacle » et peins-le du doigt : l'analyse
   saura que tu es caché là.
3. **Donne les distances** :
   - *Caméra libre* (téléphone à la main, panoramique, zoom) : ta taille et au moins deux **temps de
     passage**. Pour un 100, 200 ou 400 m, choisis la course et ton couloir, mets la vidéo au bon instant et touche
     « Départ », « Sortie du virage » ou « Arrivée » : le prochain à marquer est en noir. Pour un autre repère,
     indique sa distance et touche « Marquer 60 m ici ». Un repère marqué passe au jaune, avec son temps : le toucher
     y ramène la vidéo, la croix le retire.
   - *Couloirs* (ligne droite filmée de côté, téléphone qui pivote sans se déplacer ni zoomer) : rien à mesurer, les
     lignes blanches de la piste servent de règle. Elles sont redessinées en jaune sur la vidéo pour que tu vérifies.
   - *Caméra fixe* : 4 plots au sol à deux distances connues, touchés sur la vidéo. C'est le plus précis.
4. **Lance l'analyse** : dès que c'est possible, le bouton est sous ton pouce, sans quitter la vidéo. La vue suit
   l'athlète de près pendant l'analyse et l'écran reste allumé. Les résultats s'ouvrent sur le dossard. Pressé ? Tu
   peux te passer des étapes 2 et 3 (« Analyser sans passages ») : l'app suit alors le plus grand coureur, à
   l'échelle de ta taille.
5. **Vérifie d'un coup d'œil qui a été suivi** : sous le dossard, « C'est bien toi partout ? » montre en vignettes
   la personne suivie du départ à l'arrivée. Touche celles où ce n'est pas toi : le passage est retiré des mesures, sans
   relancer l'analyse. Les vignettes marquées « à vérifier » sont celles que la relecture du suivi juge douteuses. Un
   voisin a pris ta place ? « Refaire en « Peloton » », sous les vignettes, te laisse te désigner à nouveau.
6. **Ajuste sans attendre** : changer ta taille, un temps de passage ou la course recalcule les résultats tout de
   suite, sans relire la vidéo. Pour repartir d'une autre personne, touche « Corriger le suivi » puis le bon coureur : en
   « Peloton », seul le passage en cause est refait, en quelques secondes.
7. **Compare tes séances** : chaque analyse est gardée sur ton appareil (les chiffres, jamais la vidéo), avec
   l'écart par rapport à l'analyse affichée.

L'app s'installe sur l'écran d'accueil et fonctionne ensuite sans réseau (après une première analyse en ligne, qui
garde le modèle de squelette sur l'appareil ; il se charge dès que la vidéo est ouverte, pendant que tu la regardes).

Pas de vidéo sous la main ? Le bouton « Voir un exemple de résultats » montre une analyse sur une course simulée ;
l'adresse [sprint-video.vercel.app/?demo](https://sprint-video.vercel.app/?demo) l'ouvre directement.

## Comment ça marche

```mermaid
flowchart LR
    V[Vidéo<br>du téléphone] --> M[Mouvement de la caméra<br>estimé sur le décor]
    V --> P[Squelette de l'athlète<br>MediaPipe Pose]
    M --> S[Stabilisation<br>tout dans un même repère]
    P --> S
    S --> A[Appuis<br>pied immobile au sol]
    A --> R[Pas, fréquence,<br>contact, vol]
    D[Temps de passage,<br>lignes des couloirs<br>ou plots au sol] --> R
    R --> U[Résultats,<br>graphiques, CSV,<br>vidéo annotée]
```

1. **Le squelette** de l'athlète (33 points) est lu à chaque image par MediaPipe Pose, dans une fenêtre qui le suit.
2. **Le mouvement de la caméra** est mesuré sur le décor, puis retiré : le pied d'appui redevient immobile.
3. **Les appuis** sont les périodes où la pointe d'un pied ne bouge plus. La pose et le décollage sont placés entre deux
   images.
4. **Les distances** viennent de plots au sol, des lignes des couloirs, ou de la taille de l'athlète et des temps de passage.
5. **La vitesse** est la distance divisée par le temps, sur un pas, un tronçon ou toute la course.

Le [dossier technique](docs/dossier-technique.md) explique chaque étape avec des figures.

## Technologies

| | |
|---|---|
| **Interface** | HTML, CSS et JavaScript natifs (modules ES), sans framework ni étape de construction |
| **Squelette** | [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (Pose Landmarker), exécuté dans le navigateur via WebAssembly et WebGL |
| **Suivi en peloton** | Détecteur de personnes [RTMDet](https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose) et signature d'apparence [OSNet-AIN](https://github.com/KaiyangZhou/deep-person-reid), exécutés dans le navigateur par [ONNX Runtime Web](https://onnxruntime.ai/) (WebGPU) |
| **Graphiques** | [Chart.js](https://www.chartjs.org/) |
| **Vidéo** | Élément `<video>` et Canvas 2D ; cadence lue dans l'en-tête MP4 / MOV |
| **Typographie** | Big Shoulders Display pour les chiffres et libellés du dossard, Barlow pour le texte (Google Fonts) |
| **Tests** | Lanceur de tests intégré à Node.js (`node --test`) sur des courses simulées |
| **Hébergement** | Site statique sur Vercel, déployé à chaque `git push` sur `main` |

## Précision

L'app est testée sur **151 cas** (`npm test`), sur des courses simulées au squelette volontairement bruité, et son suivi
est rejoué sur de vraies vidéos annotées à la main.

| Mesure | Caméra fixe + plots, 240 i/s | Couloirs, téléphone qui pivote | Caméra libre + temps de passage |
|---|---|---|---|
| Appuis détectés | tous, sans fausse détection | tous de côté | tous de côté ; vue de face plus fragile |
| Longueur de pas | ±1 à 3 cm | ±2 à 6 cm (une vraie vidéo entière) | ±1 à 3 % en moyenne, ±5 à 10 % pour un pas seul |
| Vitesse | ±3 à 5 % par pas, ±0,3 % en moyenne | ±1 à 3 % en moyenne | exacte par tronçon si les passages le sont |
| Temps de contact | ±8 à 14 ms | comme en caméra libre | ±10 à 20 ms de 30 à 60 i/s, sans biais |

> Ces chiffres viennent de simulations et de premiers essais réels. Ils n'ont pas encore été comparés à un chronométrage de
> référence (cellules, Freelap) : le [protocole](docs/validation.md) est prêt.

**Limites connues** : temps de contact approximatifs sous 100 i/s ; appuis estimés, et non mesurés, quand l'athlète est
caché ; confusions encore possibles entre deux coureurs au même maillot ; vue de face peu fiable pour les appuis
lointains ; angles 3D et modèle de piste validés en simulation seulement ; 3 000 images au maximum par analyse (12 s à
240 i/s).

Tous les essais, les scores du banc et les pistes écartées sont dans
[suivi, mesures et précision](docs/suivi-et-precision.md).

## Bien filmer

- **De côté** de préférence ; suivre le coureur et zoomer est accepté.
- **60 i/s minimum**, ralenti 120 ou 240 i/s pour des temps de contact précis.
- Le coureur **assez grand** à l'image, le moins souvent caché.
- Pas besoin d'être seul : un **maillot d'une couleur différente** des coureurs voisins aide beaucoup le suivi.
- **Au moins deux temps de passage** connus : le départ et l'arrivée suffisent.
- **En ligne droite**, pour le mode « Couloirs » : reste au même endroit, pivote sans zoomer, avec au moins 4 lignes de
  couloirs à l'image ; en hauteur, elles se distinguent bien mieux.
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

Captures d'écran et figures de la documentation, refaites à partir de courses simulées (il faut Google Chrome) :

```bash
sh docs/captures.sh http://localhost:8000
```

```bash
node docs/figures.mjs
```

Le banc d'essai du suivi, sur de vraies vidéos gardées hors du dépôt, est décrit
[ici](docs/suivi-et-precision.md#rejouer-le-banc-dessai).

## Structure du projet

```
index.html            page unique : vidéo, étapes, résultats, conseils
css/style.css         style : jetons de couleur, composants du « dossard », téléphone, vidéo en grand, ordinateur
js/
  app.js              interface : vues, vidéo, zoom, désignation de l'athlète, passages, résultats
  startup.js          recharge l'app si elle n'a pas démarré (mise à jour arrivée à moitié)
  pose.js             MediaPipe : coureurs présents sur une image, lecture image par image, suivi
  motion.js           mouvement de la caméra estimé sur le décor
  obstacles.js        obstacles peints sur la vidéo (pinceau), posés sur le décor pour le suivi
  analysis.js         moteur : appuis, pas, vitesses, temps de passage (sans dépendance, testé)
  relink.js           relecture du suivi dans les deux sens : trous comblés, croisements, reprises douteuses
  peloton.js          suivi en peloton, image par image : caméra, personnes vues, squelette lu voisins masqués
  pack.js             suivi en peloton : une piste par coureur, échanges, corrections (sans dépendance, testé)
  people.js           suivi en peloton : détecteur de personnes et signature d'apparence (ONNX Runtime Web)
  track.js            géométrie de la piste et position le long du couloir (caméra qui pivote)
  technique.js        posture à la pose du pied, angles 3D, genou, talon, bassin, bras, images clés
  history.js          historique des séances, sur l'appareil
  i18n.js             langue : inLang('français', 'English') pour les textes du code
  en.js               traduction anglaise des textes de index.html
  slowmo.js           vidéo ralentie : facteur retrouvé d'après la cadence des pas
  geometry.js         homographie pixels ↔ mètres
  camera.js           caméra en perspective : piste → image, image → piste
  lanes.js            calage de la caméra sur les lignes des couloirs (sans dépendance, testé)
  lanefeed.js         images de la vidéo données à ce calage
  overlay.js          dessins sur la vidéo (squelette, appuis, repères)
  wheel.js            molette image par image (écrans tactiles)
  export.js           vidéo annotée : images retenues, cadrage qui suit, fiche du pas, encodage WebCodecs
  mux.js              fichier MP4 (H.264) écrit en mémoire, sans dépendance
  charts.js           graphiques
  mp4.js              cadence exacte lue dans l'en-tête MP4 / MOV
  simulate.js         course simulée (tests et exemple)
sw.js                 service worker : app installable, utilisable sans réseau, une version entière à la fois
models/               détecteur de personnes du suivi en peloton, et sa licence
manifest.webmanifest  nom, couleurs et icônes de l'app installée
icons/                icônes
tests/                tests du moteur et des mises à jour (npm test) ; scene.js : images de synthèse d'une piste vue par une caméra connue
tests/bench/          banc d'essai du suivi sur de vraies vidéos (docs/suivi-et-precision.md)
tests/validation/     écarts entre l'app et une référence de terrain (npm run validation, docs/validation.md)
docs/                 documentation : dossier technique, suivi et précision, protocole de validation
docs/images/          captures (captures.sh) et figures (figures.mjs) de la documentation
serve.py              serveur local sans cache
PRODUCT.md            fiche produit (utilisateurs, usages, principes)
DESIGN.md             système visuel (couleurs, typographie, composants)
```

## Mise en ligne

Le site est hébergé sur Vercel et relié à ce dépôt : chaque `git push` sur `main` met à jour
[sprint-video.vercel.app](https://sprint-video.vercel.app) en une trentaine de secondes, et une autre branche obtient
sa propre adresse de prévisualisation. `.vercelignore` écarte du site les tests, le serveur local et les vidéos d'essai.

Rien à faire pour que les téléphones suivent : à chaque ouverture, `sw.js` redemande toute l'app au réseau (quelques Ko
si rien n'a changé). Arrivée en moins de 3 secondes, la nouvelle version s'ouvre. Sinon la dernière version gardée
s'ouvre sans attendre, et la nouvelle sert à l'ouverture suivante. Chaque version est gardée en entier : la page et le
code viennent toujours de la même. La liste des fichiers se déduit de la page et des modules, il n'y en a pas à tenir à
jour.

## Confidentialité

Toute l'analyse tourne dans ton navigateur. La vidéo n'est jamais envoyée : seuls le code du site et le modèle de
squelette (Google, via le CDN jsDelivr) sont téléchargés, plus un second modèle (Hugging Face) pour le suivi en peloton.
La signature d'apparence des coureurs reste en mémoire le temps de la page : elle n'est ni enregistrée ni envoyée.
L'historique des séances ne contient que des
chiffres et reste dans le stockage local de ton navigateur ; tu peux supprimer chaque séance.

## Pistes pour la suite

- Valider les mesures contre un chronométrage de référence ([protocole](docs/validation.md)), et le modèle de piste
  sur des courses aux repères connus.
- Tenir compte du zoom dans le modèle de piste (aujourd'hui supposé modéré).
- Couloirs : accepter un zoom pendant la course (il est déjà mesuré à chaque image, et c'est la première cause de refus
  sur les vidéos du banc), puis le virage.
- Couloirs : vérifier les distances sur une deuxième course aux repères connus.
- Au-delà de 3 s de perte (longue occultation), l'erreur de la prévision n'est plus mesurable : l'athlète y est
  encore cherché là où il était à l'écran. Et la zone de reprise ne borne ni les pertes de moins de 8 images, ni
  un suivi erratique (60 m), où se font encore les reprises sur un voisin.
- Suivi en peloton : mesurer sa vitesse sur un iPhone. Si elle convient, en faire le suivi ordinaire.
- Suivi en peloton : départager deux maillots identiques côte à côte par leur couloir.
- Analyse plus rapide : lecture continue de la vidéo et calculs hors du fil principal (aujourd'hui 68 ms par image
  sur un ordinateur portable, dont 25 pour le mouvement de caméra).
- Repérage automatique des marquages de piste pour placer les passages.
- Profil force-vitesse sur les 30 premiers mètres.
