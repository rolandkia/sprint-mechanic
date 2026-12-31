# Sprint Vidéo

**Filme ton sprint au téléphone, obtiens tes chiffres appui par appui.**

Sprint Vidéo analyse une vidéo de course (100, 200, 400 m) directement dans le navigateur : nombre d'appuis,
longueur et fréquence des pas, vitesse, temps de passage, temps de contact au sol et de vol.
Pas de cellules, pas de capteurs, pas de compte : la vidéo ne quitte jamais ton appareil.

**▶ En ligne : [sprint-video.vercel.app](https://sprint-video.vercel.app)**

<p align="center">
  <img src="docs/mobile-accueil.png" alt="Écran d'accueil sur téléphone : ajouter la vidéo de sa course" width="250">
  &nbsp;
  <img src="docs/mobile-resultats.png" alt="Résultats sur téléphone : un dossard blanc à bandeau jaune fluo, le chiffre principal en très grand, puis la frise des appuis" width="250">
</p>
<p align="center">
  <img src="docs/ordinateur-resultats.png" alt="Résultats sur ordinateur : le dossard à gauche, les graphiques dépliés à droite" width="760">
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

## À quoi ça ressemble

L'interface se lit comme un **dossard** : noir sur blanc, pour le plein soleil, avec un seul objet dessiné, la
feuille épinglée qui porte tes chiffres clés.

- **Le dossard** : le chiffre principal en très grand (le temps si tu as donné tes passages, sinon la vitesse ou
  la fréquence), puis trois lignes libellé-valeur et la confiance, sur 5, dans le bandeau.
- **Trois couleurs, trois métiers** : le bouton noir est à toucher, le jaune fluo montre ce qui est choisi ou fait,
  le rouge signale une erreur. Le pied gauche est bleu et le pied droit orange, partout : vidéo, frise, graphiques,
  tableau, vidéo exportée (une paire que les daltoniens distinguent aussi).
- **Un seul bouton dit la suite** : « Me désigner », puis « Marquer mes passages », « Lancer l'analyse », « Voir mes
  résultats ». Sur ordinateur, il reste visible avec la vidéo, la fiche du pas et les commandes, sans défiler.
- **Sur téléphone, tout se fait dans la vidéo en grand** : te désigner, marquer tes passages, lancer l'analyse,
  revoir tes appuis. Une **molette** sous l'image avance d'une image par cran ; ◀ et ▶ maintenus font défiler. Sur
  ordinateur, les flèches du clavier font de même.
- **La frise des appuis**, sous le dossard : un trait par appui à son instant, hachures là où tu n'es pas visible. Un
  toucher sur la frise, ou sur une ligne du tableau, ouvre la vidéo sur cet appui.
- **Le reste est replié** : vérification du suivi, confiance, temps de passage, technique, graphiques, tableau et
  séances tiennent chacun sur une ligne avec son résumé, et se déplient au besoin. Sur ordinateur, le dossard
  reste collé à gauche et les graphiques sont dépliés.
- **Les étapes** forment un accordéon : celle à faire est dépliée, les autres se résument en une ligne
  (« 50 i/s », « athlète choisi », « 2 passages · 200 m »).
- **Un chiffre qui change** après une correction (vignette retirée, passage ajouté) reste passé au surligneur
  jusqu'au calcul suivant.

Les trois onglets ne changent pas : Vidéo, Résultats, Conseils. Le détail du système visuel (couleurs, polices,
composants) est dans [DESIGN.md](DESIGN.md).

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

1. **Le squelette** de l'athlète (33 points : hanches, genoux, chevilles, pointes de pied…) est détecté image
   par image avec MediaPipe Pose. La détection se fait dans une fenêtre qui suit l'athlète : un coureur lointain,
   petit à l'image, reste détectable.
2. **Le mouvement de la caméra** (panoramique, zoom, main qui tremble) est mesuré sur le décor : des blocs
   d'image texturés, hors des coureurs, sont retrouvés d'une image à l'autre, puis un ajustement robuste écarte
   ceux qui bougent pour de vrai. Quand ils ne s'accordent plus (panoramique très rapide, arrêt net), la recherche
   repart de zéro, jusqu'à un quart d'image dans chaque sens.
3. **La stabilisation** ramène chaque squelette dans le repère de la première image : le pied d'appui redevient
   immobile, même si le téléphone a suivi la course.
4. **Les appuis** sont les périodes où la pointe d'un pied ne bouge plus. Ils alternent gauche / droite, ce qui
   corrige les inversions de jambes fréquentes quand on est filmé de profil. Pour les temps de contact et de vol,
   la pose et le décollage sont ensuite placés entre deux images : juste avant la pose, le pied descend vers le sol
   à vitesse à peu près constante ; on prolonge cette descente jusqu'au sol (et la remontée, au décollage).
5. **Les distances** viennent des plots au sol (une homographie convertit les pixels en mètres sur la piste), des lignes
   des couloirs (la caméra est retrouvée à chaque image), ou des temps de passage, complétés par la taille de l'athlète.

**Désigner l'athlète** : toutes les personnes de l'image sont cherchées par fenêtres de deux tailles (les grandes
pour les coureurs proches, les petites pour les lointains), dans la partie affichée si l'on a zoomé. Toucher son
cadre donne au suivi la position, la taille et la couleur du maillot de l'athlète dès la première image.

**La technique** est mesurée à l'instant précis où le pied se pose : la détection des appuis le situe à une image
près, et autour de la pose le tibia tourne d'environ 1° par milliseconde ; on prolonge donc l'approche du pied jusqu'au
point d'appui, puis la posture est interpolée entre les deux images qui encadrent cet instant. Seuls les appuis vus de
côté comptent (avec un téléphone qui pivote, ceux vus trop en biais sont écartés). La part de l'appui faite devant
le bassin (distance pied - bassin à la pose ÷ déplacement du bassin pendant l'appui) ne dépend d'aucune échelle :
elle reste juste même quand le téléphone suit l'athlète.

Le suivi de l'athlète écarte les personnes immobiles qu'il croise (officiels, spectateurs) et s'appuie sur cette
couleur de maillot pour ne pas confondre l'athlète avec un coureur voisin. **Les coureurs au maillot semblable**
(même club, par exemple) ont leur propre trace dès qu'ils passent près de l'athlète : quand celui-ci est caché, le
suivi ne peut pas lui attribuer la détection d'un « sosie » qu'il suivait déjà. Et **chaque reprise après une perte
est mise à l'essai** : si la personne reprise va nettement moins vite que l'athlète jusque-là (quelqu'un qui marche
au bord de la piste), la reprise est annulée — l'essai se prolonge par-dessus les pertes d'une ou deux images, pour
juger le passage d'un bloc. Quand l'athlète disparaît derrière un
coureur au maillot différent, le suivi accompagne ce coureur et attend que l'athlète réapparaisse à côté de lui,
plutôt que de sauter sur un coureur plus loin au maillot semblable. **Un athlète perdu est attendu là où sa course le
mène** : sur sa lancée, ou resté là où il était à l'écran si la personne qui filme le suit, selon ce qui a le mieux
prédit les dernières secondes ; et personne n'est repris au-delà de l'erreur que cette prévision vient de faire, avec
une marge. **Un athlète perdu et petit à l'image est
cherché en mosaïque** : pendant une perte, la fenêtre de recherche s'agrandit, et le détecteur, qui la réduit à
224 px, n'y voit plus un coureur de 60 px. La même zone est alors aussi balayée par des fenêtres plus petites, où il
reste assez grand ; ce qu'elles trouvent ne sert qu'à retrouver l'athlète, près de l'endroit où on l'attend. **Un
obstacle peint** (mur, tapis de saut, panneau) n'est pas effacé de la vidéo : la caméra n'a rien filmé derrière, et
inventer l'athlète inventerait aussi ses appuis. Il est posé sur le décor (la caméra peut tourner ensuite) et dit
au suivi où l'athlète peut disparaître : perdu contre l'obstacle, et tant qu'il devrait encore être derrière, il n'est
repris qu'à son bord, pas sur un coureur vu ailleurs. Chaque correction faite d'un toucher relance le suivi
sur la bonne personne à partir de cette image.

**Dans un peloton serré**, tout cela ne suffit pas : un second suivi, au choix, suit chaque coureur au lieu de choisir
l'athlète à chaque image (voir « Suivi en peloton »).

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

### Relecture du suivi dans les deux sens

Pendant l'analyse, un athlète perdu n'est repris qu'avec prudence. Une fois toute la vidéo lue, `js/relink.js`
relit le suivi à partir de toutes les personnes vues à chaque image, sans rien recalculer :

- **Trous comblés** : en remontant le temps depuis l'image où l'athlète a été retrouvé, de proche en proche. Si la
  remontée rejoint l'endroit où il avait été perdu, c'est lui d'un bout à l'autre. Le maillot reste comparé à
  celui de l'athlète, jamais à celui de la chaîne : sinon elle glisse sur le coureur qui le cache.
- **Croisement avec un sosie** (même maillot) : quand deux coureurs se superposent, le détecteur n'en voit plus
  qu'un, tantôt l'un, tantôt l'autre. La trajectoire de chacun avant et après le croisement dit à qui rendre
  chaque image ; celles tombées sur le sosie sont écartées.
- **Reprises douteuses** : si la personne reprise après un trou se trouvait ailleurs que l'athlète quand celui-ci
  était encore suivi, ce sont deux personnes différentes. Rien n'est supprimé d'office : ses vignettes sont
  marquées « à vérifier ».

### Suivi en peloton

Le suivi ordinaire choisit l'athlète à chaque image, parmi les squelettes vus près de l'endroit où il est attendu. Dans
un peloton, c'est ce choix qui échoue : caché un instant, l'athlète est remplacé par un voisin au maillot semblable. Le
suivi « Peloton » (« Peloton serré » quand tu te désignes, ou « Suivi » à l'étape 4) raisonne autrement :

- **Chacun garde sa piste** (`js/pack.js`). Un détecteur donne le cadre de chaque personne autour de l'athlète, et
  chaque coureur est suivi, pas seulement lui. Quelqu'un vu en même temps que l'athlète, à côté de lui, est quelqu'un
  d'autre : il ne peut plus prendre sa place quand l'athlète disparaît. Sorti de l'image, l'athlète est attendu par le
  même bord, et au milieu : celui qui filme l'a peut-être rattrapé.
- **Une signature d'apparence** (`js/people.js`) résume chaque personne en 512 nombres, proches quand la silhouette et la
  tenue sont les mêmes. Elle sert à reprendre l'athlète après une perte. Et si un voisin lui ressemble durablement plus
  que la personne suivie, c'est qu'ils ont été confondus : les images passées sont corrigées.
- **Le squelette est lu tous voisins masqués** (`js/peloton.js`) : MediaPipe ne voit que le cadre de l'athlète, le reste
  est gris. Au 60 m du banc, il trouve alors un squelette sur 90 % des images où le cadre est bon, au lieu de 35 %. Seul,
  un squelette est lissé d'une image à l'autre par MediaPipe : ce lissage est neutralisé, il datait les poses du pied une
  image trop tard.
- **Une correction ne refait que ce qu'elle change.** Toucher l'athlète dit que le suivi était faux, mais ni depuis quand,
  ni jusqu'à quand. L'app le suit donc à partir de ce toucher, dans les deux sens, parmi les personnes déjà vues ; la
  vidéo n'est relue que s'il sort de la zone regardée la première fois. Puis elle compare les deux suivis à ce que tu as
  désigné du doigt : le nouveau ne remplace l'ancien que là où il te ressemble plus. Le reste est gardé.
- Les coureurs proposés quand tu te désignes viennent du même détecteur : il sépare des coureurs côte à côte que
  MediaPipe réunit parfois en un seul squelette (juste après le départ du 60 m, il montre les cinq coureurs du groupe là
  où MediaPipe donne deux cadres faux). Les obstacles peints suivent les mêmes règles que le suivi ordinaire.
- Il marche aussi avec « Couloirs » : sur la vidéo de référence, la caméra retrouvée est la même, et la longueur des pas
  aussi juste (2,0 cm d'erreur médiane, 2,4 en suivi simple). Après une correction, les chaussures sont relues aussi.

Sur le banc (instants annotés justes / sur un autre coureur / manqués, mêmes départs que plus bas) :

| Vidéo | Suivi simple | Suivi en peloton |
|---|---|---|
| 60 m en salle, 6 coureurs, 3 départs | 17 / 22 / 20 | 35 / 16 / 8 |
| Finale du 100 m de l'Universiade 2015, télévisée | 4 / 8 / 9 | 20 / 0 / 1 |
| 200 m, 3 départs | 102 / 1 / 11 | 114 / 0 / 0 |
| 300 m de nuit, 3 départs | 127 / 1 / 19 | 144 / 1 / 2 |
| Départs de blocs, 4K et portrait | 29 / 3 / 0 | 32 / 0 / 0 |
| **Total** | **279 / 35 / 59** | **345 / 17 / 11** |

Une septième vidéo sert de contrôle : un 100 m de garçons à Enugu, au Nigeria (Wikimedia Commons), six coureurs côte à
côte, chacun désigné à son tour, et une caméra qui pivote très vite. Suivi simple : 10 / 18 / 30. En peloton : 39 / 1 / 18.
C'est bien mieux, pas gagné : dans un peloton aussi serré, il faut encore corriger. (Gardée à l'écart des premiers
réglages, elle a fait trouver trois défauts depuis : elle n'est plus tout à fait neutre.)

**Avec des corrections**, au 60 m, dans l'app (toucher l'athlète au premier instant faux ou manqué, puis au suivant) :

| Touchers | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| Suivi en peloton | 15 / 3 / 1 | 16 / 2 / 1 | 19 / 0 / 0 | | | | |
| Le même, désigné en pleine mêlée | 10 / 4 / 4 | 11 / 3 / 4 | 12 / 3 / 3 | 14 / 1 / 3 | 15 / 1 / 2 | 15 / 0 / 3 | 17 / 0 / 1 |
| Suivi simple | 7 / 3 / 9 | 2 / 0 / 17 | 12 / 0 / 7 | 12 / 1 / 6 | 9 / 6 / 4 | 9 / 5 / 5 | 13 / 2 / 4 |

En peloton, un toucher prend de 2 à 11 s sur un MacBook Pro M1 Pro, pour une analyse d'une minute : il ne refait que ce
qu'il change. Avant, il refaisait toute la suite (15 à 65 s), et en plein croisement il pouvait remplacer un passage juste
par un faux. Sur des centaines de courses rejouées avec des cadres légèrement bruités, les instants justes après 1, 2, 3 et
4 touchers passent de 70, 58, 67 et 82 % à 80, 86, 92 et 97 % au 60 m, et de 68, 84, 95 et 96 % à 79, 91, 97 et 99 % à
Enugu. Un toucher qui rend la suite moins bonne, c'était un sur trois au 60 m ; c'est un sur cent.

Un seul essai dépend beaucoup de la chance : au 60 m, selon l'instant de départ, de 5 à 15 instants justes sur 20. Sur
des centaines de départs rejoués avec des cadres légèrement bruités, la moyenne est de 67 % d'instants justes au 60 m (et
17 % sur un autre coureur), de 58 % à Enugu (et 24 %). C'est cette moyenne qui départage deux règles, pas un passage du
banc.

**Ce qu'il coûte.** Une image prend jusqu'à deux fois plus de temps (au 60 m, 126 ms au lieu de 72 sur un MacBook
Pro M1 Pro), et 18 Mo sont téléchargés la première fois, puis gardés sur l'appareil. Il lui faut WebGPU, donc une page en
https et un navigateur récent (Chrome, Edge, Safari 26). Sans cela, le réglage est grisé et l'app dit pourquoi : sans
la puce graphique, une image prendrait 0,2 à 0,6 s sur le même ordinateur. Il fonctionne dans le moteur de Safari sur
Mac, mais **sa vitesse sur un iPhone n'a pas été mesurée** : c'est pour cela qu'il reste facultatif.

**Ce qui reste difficile** : un voisin du même club, au même maillot, collé à l'athlète (leurs signatures se
confondent) ; un athlète accroupi et petit avant le départ, que le détecteur ne voit pas toujours ; et un croisement dans
la seconde qui suit celle où tu te désignes, car c'est là que l'app apprend à te reconnaître.

**Licences des modèles.** RTMDet-nano (OpenMMLab) : Apache 2.0, le fichier et sa licence sont dans `models/`. OSNet-AIN
(Torchreid) : MIT, téléchargé chez Hugging Face à une version figée ; il a été entraîné sur MSMT17, un jeu d'images
réservé à la recherche : à vérifier avant un usage commercial. ONNX Runtime : MIT. L'empreinte des deux modèles est
contrôlée au chargement.

### Course sur piste, caméra qui pivote

Sur un 200 ou un 400 m filmé à la main, l'échelle d'après la taille ne suffit pas : virage, zoom, athlète qui vient
vers la caméra. `js/track.js` utilise la forme connue de la piste (lignes droites de 84,39 m, virages de 36,50 m
de rayon, couloirs de 1,22 m). Vue d'un point fixe, chaque position sur le couloir correspond à une direction et à
une distance : on cherche l'emplacement de la caméra qui explique le mieux la position et la taille apparente de
l'athlète tout au long de la course, en passant par tes temps de passage.

En simulation (vraie perspective, zoom ×1,5, trou de 3 s, échelle bruitée), la position est retrouvée à 0,3 à 2 m
près et la vitesse à 0,15 à 0,55 m/s près sur 200 m avec 3 passages. **Sur la première vraie vidéo testée, la
courbe obtenue n'était pas plausible** (zoom ×9, athlète caché 4 s en venant vers la caméra, repères posés à
l'œil) : un garde-fou l'écarte alors et les vitesses restent données par tronçon. Ce modèle reste donc à valider
sur des courses aux repères connus.

Quand les distances d'après la taille sortent des longueurs humaines (pas de 5 m, vitesse au-delà de 12,5 m/s),
elles ne sont plus affichées du tout : l'app demande des temps de passage plutôt que de montrer des chiffres faux.

### Caméra libre : l'échelle calée sur les temps de passage

L'échelle d'après la taille est corrigée pour que le bassin parcoure la bonne distance entre le premier et le dernier
repère (vue de face, ou pas incohérents entre eux : longueur = vitesse du tronçon × durée d'un pas).

- **Vitesse moyenne** : distance ÷ temps entre les repères, même si la durée d'aucun pas n'est sûre (départ à 60 i/s).
- **Longueur et fréquence** : tous les pas mesurés entre les repères comptent. La durée d'un pas est sa longueur divisée par
  la vitesse du bassin pendant ces mêmes pas ; lue sur les appuis, elle est moins sûre, le premier étant souvent coupé par
  le début de la zone.
- **Vitesse max** : celle tenue pendant une seconde entre les repères, ou celle du tronçon le plus rapide si elle est
  plus haute.
- **Gauche et droite ne se comparent pas** : filmé de biais, un pied paraît toujours plus loin que l'autre, et un pas sur
  deux semble trop long. La place de chaque appui est moyennée avec celles de ses deux voisins (1-2-1), ce qui annule cet
  écart ; une vraie différence disparaît avec lui. Le mode « Couloirs », lui, la mesure.

Sur la vraie course de 43 m vérifiée appui par appui (60 i/s), écart moyen avec les vraies valeurs :

| | Avant ces règles | Avec |
|---|---|---|
| Vitesse moyenne (60 essais, repères au hasard) | 7,6 %, et « — » au départ | exacte |
| Longueur de pas moyenne | 9,8 % (13,3 % si l'athlète est caché 0,5 s) | 1,1 % (2,9 %) |
| Fréquence | 5,8 % (19,1 %) | 1,1 % (3,1 %) |
| Longueur d'un pas seul | 13 % | 8 % |
| Vitesse d'un pas seul | 22 %, et plus d'un pas sur deux sans valeur | 11 % |
| Vitesse max | 5,5 %, parfois sous la moyenne | 1,7 % |

### Ligne droite : la caméra calée sur les couloirs

La taille de l'athlète donne une échelle approximative : sur la première vidéo vérifiée appui par appui, la longueur
d'un pas s'y trompait de 28 cm en général, et jusqu'à 94 cm. En ligne droite, la piste offre mieux : des lignes blanches
parallèles, tous les 1,22 m. `js/lanes.js` en déduit où est la caméra, sa focale et où elle regarde à chaque image. La
position d'un pied posé se lit alors en mètres sur la piste.

- **Pendant l'analyse**, chaque image est comparée à la précédente (une centaine de blocs du décor) et, tous les
  150 px de panoramique, les lignes blanches sont relevées. `js/lanefeed.js` relit seulement les images si l'analyse a
  déjà été faite dans un autre mode : le squelette n'est pas recalculé.
- **La focale** se lit dans le décor : quand la caméra pivote, les bords de l'image défilent plus vite que le centre.
- **La distance et la hauteur** viennent de l'écart entre les lignes. Plusieurs solutions peuvent s'en approcher ; la
  bonne explique le plus de lignes, au plus près, avec un athlète de taille normale.
- **Rien d'assez sûr : pas de réponse.** Les distances viennent alors de la taille, et l'app dit pourquoi : caméra fixe,
  zoom de plus de 8 % (avec l'instant où il change), pas assez de lignes, caméra déplacée. Chaque partie de la course
  doit être expliquée par la caméra trouvée, pas seulement l'ensemble : sinon un déplacement au départ passerait
  inaperçu.
- **D'une pointe de chaussure à l'autre** (`js/toe.js`) : le point « pointe du pied » du squelette est en fait 3 à 4 cm
  derrière le bout, et il se lit mal en vue de biais, où un pixel de haut vaut 3 cm de long. Les images de chaque appui sont
  superposées, la chaussure est séparée de la piste par sa couleur, et son bout est lu sur son contour. Illisible (ligne
  blanche, chaussure de la couleur de la piste) : l'appui garde le point du squelette, avancé du même décalage que les autres.
- **Les lignes sont redessinées** en jaune sur la vidéo, avec un repère tous les mètres. Là où le virage rejoint la
  ligne droite, elles suivent les tirets, pas les courbes.
- **À la main** : si elles tombent à côté, quatre lignes de couloir touchées sur une image remplacent la recherche.

Dans ce mode, les moyennes comptent tous les pas dont la longueur est mesurée, même si la pose ou le décollage est mal
vu (chaque pas va alors d'un milieu d'appui au suivant). La vitesse affichée pour un pas est celle du bassin pendant ce
pas, bien plus régulière que « longueur ÷ durée », et la vitesse max est celle tenue pendant une seconde.

| Essai | Résultat |
|---|---|
| Vraie course de 43 m, 60 i/s, vérifiée appui par appui | de pointe à pointe, toute la course : longueur de pas à 2 cm près en général, 6 cm au pire, distance à −0,9 % ; extrait de 3 s : 3 cm en général, 9 cm au pire, distance à −2,3 % |
| Un extrait de cette course dans le moteur de Safari (celui de l'iPhone) | même caméra que dans Chrome, distances à 1 % près entre les deux |
| Images de synthèse : grand angle, zoom ×3, portrait, ralenti, caméra basse, deux sens de course | échelle à 0,1 % près |
| Ligne droite du 200 m du banc (autre piste, caméscope) | refusée à cause du zoom au départ ; sans cette demi-seconde, 5 couloirs retrouvés à 0,3 pixel près (distances non vérifiées) |
| 60 m en salle, fin du 300 m, finale télévisée, course sur terre battue | refusées : zoom, incrustations de la télévision, lignes tracées à la main |

Limites : une ligne droite, au moins 4 lignes visibles, une caméra qui pivote sans se déplacer ni zoomer. Un extrait de
3 s se trompe jusqu'à 5 % sur la distance.

### Technique en 3D et mesures complémentaires

Le modèle de squelette fournit aussi une estimation en 3D. Elle sert à orienter le plan de la course : les angles
sont lus dans ce plan, et non dans celui de l'image, ce qui les rend moins sensibles à une vue en biais. Les points
sont lissés dans le temps avant la mesure. Les nouvelles mesures (genou, talon, bassin, bras) n'ont pas de verdict,
faute de normes sûres : elles se suivent d'une séance à l'autre.

La profondeur de ce squelette est devinée par le modèle, pas mesurée. Sur les vidéos du banc d'essai, elle est
fausse de façon visible : d'une image à l'autre, le bassin tourne de 15° ou plus une fois sur dix, et les pieds se
retrouvent couramment à 20 ou 30 cm sur le côté. C'est pourquoi l'app ne montre pas l'athlète en 3D, vu de dessus
ou de face. La simulation reproduit ces erreurs (`MEDIAPIPE_3D` dans `js/simulate.js`). Avec elles, pour une caméra
à 40° de biais, le tronc passe de −2,7° d'erreur avec l'image seule à −0,6° en 3D ; l'oscillation du bassin et le
balancement des bras sont corrigés de même. En revanche, la valeur d'un seul appui est peu précise : en biais,
d'un appui à l'autre, le tibia et le genou à la pose varient deux fois plus qu'avec l'image seule, et le coude huit
fois plus. Le retour du talon reste surestimé d'environ 5 points, en 3D comme avec l'image seule. Filmé en biais, mieux vaut donc lire la
valeur d'une phase (plusieurs appuis) que celle d'un appui. Cette voie 3D n'a pas encore été comparée à une capture
du mouvement de référence.

### Vidéo ralentie : le facteur retrouvé d'après la cadence

Un coureur pose le pied toutes les 0,17 à 0,40 s. Dans une vidéo ralentie, ses pas durent 2, 4 ou 8 fois plus
longtemps. Après l'analyse, `js/slowmo.js` refait donc le calcul des appuis à chaque facteur (×1, ×2, ×4, ×8),
sans relire la vidéo, et ne retient que les suites régulières d'au moins 4 pas : à un mauvais facteur, le calcul
ne trouve que du bruit. Si un seul facteur donne une cadence de course et que ce n'est pas celui indiqué, l'app le
propose d'un toucher. Si deux facteurs conviennent sur des passages différents (normal, ralenti, puis normal :
c'est le ralenti d'iPhone incrusté à l'export), elle prévient qu'aucun facteur unique n'est juste. Vérifié sur des
courses simulées, pas encore sur un vrai fichier d'iPhone.

### Passages cachés et note de confiance

Quand l'athlète disparaît (derrière un sautoir, un autre coureur, ou un passage retiré sur les vignettes), le
moteur ne laisse plus un trou : il divise la durée du trou par la durée d'un pas mesurée juste avant et juste
après, ce qui donne le nombre de pas faits sans être vus. **Ce nombre est vérifié par l'alternance des pieds** :
entre deux passages bien vus, le pied que le squelette voit à la reprise dit si le nombre de pas cachés est pair
ou impair. S'il contredit le compte, le nombre voisin de la bonne parité est retenu (« nombre ajusté d'après le
pied vu à la reprise »). La longueur de ces pas vient de la distance parcourue pendant le trou (caméra calibrée),
de la vitesse du tronçon (temps de passage), ou à défaut de la vitesse des pas voisins. Les pas estimés sont
signalés dans le tableau et comptés à part ; ils n'entrent pas dans les moyennes.

La **note de confiance** (1 à 5) ne mesure pas la qualité de la course mais celle de la mesure : cadence de la
vidéo (une image de 20 ms à 50 i/s pour un contact de 100 ms), repère de distance (plots, temps de passage, ou
seulement la taille), part de la course où l'athlète est vu, nombre de pas mesurés. Chaque note dit ce qui la
limite et donc quoi changer au prochain tournage.

## Précision

L'app est testée sur **145 cas** (`npm test`), dont des courses simulées, avec un squelette volontairement bruité :
caméra basse, caméra en tribune en biais, 30 i/s, jambes inversées, sans calibration, téléphone qui suit
l'athlète, temps de passage, vue de face, passages cachés, relecture du suivi (trous, sosie, croisements),
course sur piste vue d'une caméra qui pivote, calage sur les couloirs, technique en 2D et en 3D, mises à jour de
l'app sur un réseau lent.

| Mesure | Caméra fixe + plots, 240 i/s | Couloirs, téléphone qui pivote | Caméra libre + temps de passage |
|---|---|---|---|
| Appuis détectés | tous, sans fausse détection | tous de côté | tous de côté ; vue de face plus fragile |
| Longueur de pas | ±1 à 3 cm | ±2 à 6 cm (une vraie vidéo entière) | ±1 à 3 % en moyenne, ±5 à 10 % pour un pas seul |
| Vitesse | ±3 à 5 % par pas, ±0,3 % en moyenne | ±1 à 3 % en moyenne | exacte par tronçon si les passages le sont |
| Temps de contact | ±8 à 14 ms | comme en caméra libre | ±10 à 20 ms de 30 à 60 i/s, sans biais |

Essai réel : un 200 m filmé des tribunes à 50 i/s, avec panoramique, zoom ×9 et quatre coureurs, dont deux avec
le même maillot de club. Sur le banc d'essai (45 instants annotés à l'œil) :

| | Suivi pendant l'analyse | Après relecture |
|---|---|---|
| Images où l'athlète est suivi | 70,3 % | 73,2 % |
| Instants où c'est bien lui | 36 sur 39 | 37 sur 39 |
| Instants sur un autre coureur | 1 (le sosie, au croisement) | 1 (le même, à 22,2 s) |
| Instants où il est caché et à raison non suivi | 6 sur 6 | 6 sur 6 |

L'instant du croisement bascule d'un côté ou de l'autre au moindre changement du suivi : avant la prévision pendant
les pertes (voir plus bas), la relecture le laissait vide (38 sur 39 et 0), mais en partant à 1,2 s au lieu de 0,2 s,
le suivi restait 4 instants sur le sosie.

Les 27 % restants sont de vraies occultations : un abri près de la piste, puis près de 4 s derrière un coureur
qui vient vers la caméra devant lui. Leurs pas sont estimés (voir « Passages cachés »). Sur cette vidéo, les
distances d'après la taille ne sont pas affichées (modèle inadapté). Le temps, lui, ne vient jamais de l'analyse :
il vaut l'écart entre les deux passages indiqués. Posés à l'œil, ils s'écartaient de 0,91 s du temps officiel
(départ marqué 0,33 s trop tard, au premier mouvement et non au coup de pistolet ; arrivée 0,58 s trop tôt).
Relus sur le panneau de chronométrage filmé à l'arrivée, ils redonnent le temps officiel ; la fréquence, elle,
ne change presque pas (0,01 Hz).

> Cette vérité vient en grande partie du suivi lui-même, contrôlé à l'œil vignette par vignette : le banc d'essai
> protège surtout contre les régressions.

Quatre autres vidéos ont rejoint le banc, avec des instants annotés à l'œil sur des planches d'images (ceux du
60 m entièrement à la main). L'athlète y est supposé être le plus proche de la caméra, au couloir 2 pour le 60 m :
c'est encore à confirmer ; au 300 m, c'est l'athlète lui-même qui s'est désigné. Après relecture du suivi :

| Vidéo | C'est bien lui | Sur un autre coureur | Ce qui coince |
|---|---|---|---|
| Départ de blocs de nuit, de face, 4K à 60 i/s, 3 coureurs | 8 sur 10 | 2 | sur un autre coureur à 3,0 et 3,2 s, juste avant de sortir de l'image ; une fois sorti, le suivi reste sur un autre coureur (3 instants sur 3) |
| Départ de blocs au crépuscule, portrait 30 i/s, 3 t-shirts noirs | 21 sur 22 | 1 | croisement avec un coureur au même t-shirt (2,9 à 3,0 s) |
| 60 m en salle, 480×272 à 50 i/s, 6 coureurs | 5 sur 20 (2 avant) | 4 (10 avant) | passe sur le voisin du couloir 3, puis sur les coureurs de devant ; coureurs de 50 à 80 px, deux maillots rouges voisins |
| 300 m de nuit, portrait 30 i/s, téléphone à la main dans les tribunes | 50 sur 53 (48 avant la prévision pendant les pertes, 15 sans la reprise en mosaïque, 0 avant) | 0 (avant : une joggeuse, un spectateur, un passant) | coureur de 50 à 90 px ; il passe sous la caméra au milieu de joggeurs (39-40 s) ; d'autres instants de départ donnent un peu moins (voir plus bas) |

Le 60 m montre la limite du suivi simple (le suivi en peloton, décrit plus haut, y répond en grande partie) : vidéo
très réduite (envoyée par Google Photos) et peloton serré. Le squelette
n'y est souvent pas trouvé (coureurs de 50 à 60 px), et après quelques images perdues la zone de recherche
s'élargit assez pour prendre un voisin à une ou deux tailles. Deux corrections ont été essayées puis écartées,
parce qu'elles cassaient le 200 m :

- resserrer cette zone (5 tailles par seconde au lieu de 17,5) a donné au 60 m, selon le passage, 5 ou 13 instants
  sur un autre coureur au lieu de 10, et l'athlète du 200 m n'était plus retrouvé après son occultation et le
  zoom (28 sur 39) ;
- suivre comme voisins tous les coureurs, et plus seulement ceux au même maillot, posait des voisins
  « fantômes » sur l'athlète lui-même (16 sur 39 au 200 m).

Seul changement gardé : au-delà de 50 i/s (ralentis à 120 ou 240 i/s), cette zone ne grandit plus plus vite, par
seconde réelle, qu'à 50 i/s ; jusqu'à 50 i/s, rien ne change.

Il n'existe pas de version du 60 m en meilleure définition. Les corrections « c'est moi, là » ne suffisent pas
non plus : simulées sur le banc (une touche au premier instant faux ou perdu, puis on rejoue), 8 touches donnent
10 instants justes sur 20, 2 sur un autre coureur et 8 perdus. Les pas qui en sortent ne tiennent pas (24 pas
estimés sur 37, fréquence de 6,8 pas/s, pas de 1,14 m). Pourtant, à chaque instant annoté, une personne est
trouvée à l'endroit de l'athlète dans 5 à 10 images sur 10 : c'est surtout le choix du suivi qui échoue (maillot
rouge lu brun-orangé, position prévue trop loin), pas la détection. Sur cette vidéo, seuls le temps et les vitesses
par tronçon, qui viennent des passages, sont fiables.

Le banc redonne maintenant le même score à chaque passage. Avant, le même code donnait au 60 m de 0 à 9 instants
justes selon le passage : en mode vidéo, MediaPipe garde en mémoire les personnes suivies à l'image précédente, et le
même détecteur servait d'une analyse à l'autre, qui partait donc de la dernière image de la précédente. Chaque
analyse a maintenant son propre détecteur, dans l'app aussi (une correction du suivi ne dépend plus de ce qui a été
analysé avant). Les scores du tableau ont été remesurés ainsi (le 4K donne 8 sur 10 ; un passage précédent en
donnait 9).

Le 300 m a fait apparaître deux défauts, corrigés depuis :

- **L'athlète qui attend au départ était écarté.** Accroupi, immobile, il est trop petit pour que le squelette soit
  stable : le tremblement de la détection (quelques pixels par image) passait pour une vitesse, et l'image où il
  tremblait moins le faisait écarter comme « immobile », puis juger « trop lent » à la reprise. La vitesse de course
  et ces deux règles n'entrent maintenant en jeu qu'une fois l'athlète éloigné d'une taille et demie de sa position
  de départ (ou de l'endroit où il a été désigné). Avant : juste pendant une seconde et demie, puis sur une joggeuse en noir, un
  spectateur et un passant ; après : tenu pendant l'attente et le départ, jusqu'à 11 s au moins.
- **Un haut blanc ressemblait à un t-shirt noir.** Le maillot était comparé par sa seule teinte (couleur
  normalisée), qui est la même pour le blanc, le gris et le noir. Entre deux maillots sans couleur franche, dont l'un
  au moins est clair, la clarté compte aussi, avec une large tolérance (×2,2 : buste penché ou bras devant, le même
  haut blanc varie de 83 à 213). Entre deux maillots sombres, la lecture est trop bruitée (le même t-shirt noir lu
  de 13 à 115 au crépuscule) : seule la teinte compte. Plus aucun instant du 300 m sur un joggeur en noir.

Avec ces deux corrections : 200 m 38 sur 39, 4K 9 sur 10, portrait 21 sur 22 (deux passages), comme avant. Au
300 m, en milieu de course, le suivi restait fragile : perdu longtemps, l'athlète de 60 px n'était plus détecté dans
sa fenêtre pendant des secondes, et le suivi reprenait un joggeur du premier plan trois fois plus grand, ou l'un des
coureurs en bleu, que l'éclairage de nuit rend presque blancs.

**Troisième correction : la reprise en mosaïque.** Pendant une perte, la fenêtre de recherche grandit jusqu'à 5,2 fois
la taille de l'athlète. Le détecteur de MediaPipe la réduit à 224 px : un coureur de 60 px n'y fait plus qu'une
quarantaine de pixels. La même zone est maintenant aussi balayée par des fenêtres de 3,2 tailles (4 en général), sans
mémoire d'une image à l'autre. Ce qu'elles trouvent ne sert qu'à retrouver l'athlète, à moins de 1,5 taille de
l'endroit où on l'attend, plus 2 tailles par seconde de perte. Voisins, coureur qui le cache, mouvement de la caméra
et relecture du suivi ne voient que la fenêtre principale : quand la mosaïque ne retient personne, le suivi est
exactement le même qu'avant. Au 300 m, selon l'instant de départ :

| Départ | Sans la mosaïque | Avec |
|---|---|---|
| 0,3 s (accroupi, en attente) | 15 sur 53, 0 sur un autre coureur | 48 sur 53, 1 |
| 3,4 s | 24 sur 47, 4 | 14 sur 47, 4 |
| 3,55 s | 20 sur 47, 0 | 43 sur 47, 0 |

La reprise décisive a lieu à 11,6 s, devant le groupe de personnes debout : la mosaïque trouve l'athlète à 0,1 taille
de sa position prévue, quand la fenêtre principale ne voit qu'un autre coureur à 2,9 tailles. Au départ de 3,4 s, elle
le retrouve à 16,8 s, une image avant qu'il passe derrière les tapis de saut ; pendant cette longue perte, il est
cherché là où il était à l'écran, mais il glisse vers la gauche et ressort hors de portée (sans la mosaïque, perdu un
peu plus tôt et un peu plus à gauche, il restait à portée). Balayer plus large pendant les longues pertes a été
essayé : plus de reprises fausses (8 justes et 9 fausses à ce départ). Les quatre autres vidéos ne changent pas : la
mosaïque y cherche (sur 56 images au 200 m), mais n'y retient personne, ou personne d'assez proche (au 60 m, un
voisin à 2,9 tailles après 0,16 s de perte). Elle allonge l'analyse du 300 m de 15 à 30 % selon le départ (148 s au
lieu de 127, 158 au lieu de 121), et à peine celle des autres vidéos : perdu depuis plus de 2 s (caché, hors champ),
l'athlète n'est cherché en mosaïque qu'une image sur trois.

Il restait à corriger à la main le passage sous la caméra, au milieu des joggeurs (39-40 s), et, selon l'instant de
départ, la sortie des tapis de saut (corrigée depuis, voir ci-dessous).

**Quatrième correction : prévoir où est l'athlète perdu, et ne reprendre personne trop loin de là.** Jusqu'ici,
l'athlète perdu était cherché sur sa lancée pendant 8 images, puis là où il était à l'écran. Il est maintenant attendu
selon deux hypothèses : il garde sa vitesse sur la piste (repère stabilisé), ou la personne qui filme le garde dans
l'image. Sur ce qui vient d'être suivi, chacune est mise à l'épreuve à la même échéance (qu'aurait-elle prévu, autant
d'images plus tôt, pour les dernières positions vues ?) et pèse à l'inverse de son erreur. Sur des pertes simulées
dans les 5 vidéos, l'athlète est à moins d'une taille de la position prévue dans 92 % des cas après 1 s de perte
(85 % avant) ; sur les vraies pertes de 0,5 à 2 s, l'erreur médiane passe de 1,7 à 0,45 taille.

Seule, cette prévision ne change rien au banc : les pertes durent autant (elles finissent quand l'athlète redevient
détectable) et la fenêtre de recherche le contenait déjà. Elle sert à borner la reprise : la même mise à l'épreuve dit
quelle erreur la prévision fait à cette échéance, et personne n'est repris au-delà de 1,5 fois cette erreur plus
0,8 taille (hors ligne, la vraie position y tombe dans 98 à 100 % des cas jusqu'à 2 s de perte). Avant, la zone
acceptée grandissait de 10 à 17,5 tailles par seconde. Au 300 m, vers 25,5 s, après 1 à 1,5 s de perte, elle écarte
à chaque départ un coureur à 2 tailles de la position prévue, que l'ancienne zone laissait reprendre ; l'athlète est
repris une demi-seconde plus tard, au bon endroit. Elle n'entre en jeu qu'au-delà de 8 images perdues (avant, décaler
la fenêtre d'un pixel change tout le cours du suivi, sans gain), et tant que l'historique permet de mesurer l'erreur
(environ 3 s de perte). Sur un suivi erratique (60 m), l'erreur mesurée est grande et la zone ne se resserre pas.

Jugé sur 11 passages (instants annotés justes / sur un autre coureur / manqués, après relecture) :

| Vidéo, instants de départ | Avant | Avec la prévision et la zone |
|---|---|---|
| 200 m, 0,2, 0,7 et 1,2 s | 100 / 4 / 10 | 102 / 1 / 11 |
| 60 m, 0,8, 1,0 et 1,5 s | 13 / 20 / 26 | 14 / 15 / 30 |
| 300 m, 0,3, 3,4 et 3,55 s | 105 / 5 / 37 | 127 / 1 / 19 |
| 4K et portrait | 29 / 3 / 0 | 29 / 3 / 0 |

Au 300 m, l'athlète n'est plus perdu derrière les tapis de saut, quel que soit le départ (50, 41 et 36 instants
justes au lieu de 48, 14 et 43). Au 200 m, au départ de référence, l'instant du croisement change de camp (voir plus
haut). Resserrer aussi la fenêtre de recherche sur cette zone a été essayé : le détecteur y voit l'athlète plus
grand, mais le suivi le perdait bien plus souvent (200 m : 85 instants justes au lieu de 102 ; 300 m : 99 au lieu
de 127).

**Obstacles peints.** Perdu à moins de 0,75 taille d'un obstacle peint (sa dernière position vue ou sa position
prévue), l'athlète est réputé derrière : il n'est repris qu'à moins d'une taille de l'obstacle, en plus des règles
ordinaires, et le suivi ne croit pas qu'un coureur qui passe le cache. Ce mode cesse quand sa position prévue
s'éloigne de l'obstacle de plus de 2 tailles, ou après 4 s. Sans obstacle peint, le suivi est inchangé (mêmes scores
au banc). Les vidéos du banc n'ont pas de mur : le banc en simule un (rectangle opaque posé sur le décor, qui cache
l'athlète sur 0,8 s de course), rejoué sans puis avec ce mur peint au pinceau 0,3 s après sa disparition :

| Mur simulé | Sans l'obstacle peint | Avec |
|---|---|---|
| 200 m, à 5,2 s | 27 / 4 / 6 | 35 / 0 / 2 |
| 200 m, à 10,2 s | 17 / 12 / 8 | 18 / 6 / 13 |
| 200 m, à 22,2 s (croisement du coéquipier) | 28 / 4 / 6 | 28 / 6 / 4 |
| 300 m, à 8, 20,7 et 30 s | 119 / 9 / 26 | 118 / 8 / 28 |

Le gain vient des reprises sur un coureur vu ailleurs pendant que l'athlète est derrière. Un coureur au même maillot
juste au bord du mur (le coéquipier du 200 m) peut encore être pris pour lui. Sur un vrai obstacle, les tapis de saut
du 300 m peints à 17 s, les scores ne bougent presque pas (50 / 0 / 3, 41 / 0 / 6 et 37 / 0 / 10 aux trois départs,
au lieu de 50 / 0 / 3, 41 / 0 / 6 et 36 / 1 / 10) : la prévision pendant les pertes l'y retrouvait déjà.

Technique à la pose du pied (valeur médiane d'une course, 12 courses simulées par cas) :

| Mesure | Caméra fixe, 240 i/s | Caméra fixe, 50 i/s | Téléphone qui suit, 120 i/s |
|---|---|---|---|
| Tronc | ±1° | ±3° | ±2° |
| Part de l'appui devant le bassin | ±3 points | ±3 points | ±3 points |
| Pied devant le bassin (cm) | ±3 cm | ±7 cm | sous-estimé de 5 à 10 cm |
| Tibia | ±5° | ±5° | ±8° |
| Cuisse libre | ±6° | ±12° | ±9° |

Sous 100 i/s, tibia et cuisse libre n'ont pas de verdict : l'instant de la pose n'est pas assez précis.

Les repères de technique (« dans la norme », « à la limite », « à travailler », en vitesse max seulement) viennent du
[rapport biomécanique World Athletics du 100 m des Mondiaux 2017](https://www.worldathletics.org/download/download?filename=51b04ff3-8549-4747-b066-5bd77aeaee38.pdf&urlslug=Men%27s%20100m%20-%202017%20IAAF%20World%20Championships%20Biomechanical%20report),
de [Miyashiro, Nagahara et al. (2019)](https://www.frontiersin.org/articles/10.3389/fspor.2019.00037/full), 79 sprinteurs de 10,30
à 12,14 s, et de [Nagahara et al. (2014)](https://pmc.ncbi.nlm.nih.gov/articles/PMC4133722/) pour l'accélération. Ce sont de petits
groupes d'hommes : des ordres de grandeur, pas des notes. L'onglet Conseils propose aussi des vidéos de sprinteurs filmés
de côté pour se comparer.

> Ces chiffres viennent de simulations et d'un premier essai : ils n'ont pas encore été comparés à un chronométrage
> de référence (cellules, Freelap). Le protocole pour le faire est dans [docs/validation.md](docs/validation.md).

**Limites connues** : temps de contact approximatifs sous 100 i/s ; appuis estimés, et non mesurés, quand
l'athlète est caché ; deux coureurs au même maillot peuvent encore être confondus hors des croisements nets (à
retirer d'un toucher sur les vignettes) ; vue de face peu fiable pour les appuis lointains ; modèle de piste et
angles 3D validés en simulation seulement (avec des erreurs 3D mesurées sur de vraies vidéos ; en biais, la valeur
d'un seul appui est peu précise) ; 3 000 images au maximum par analyse (12 s à 240 i/s) ; mode hors
ligne et installation non essayés sur un vrai téléphone.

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

Captures d'écran du README, refaites à partir de l'exemple simulé (il faut Google Chrome) :

```bash
sh docs/captures.sh http://localhost:8000
```

Banc d'essai du suivi sur de vraies vidéos (elles restent dans `samples/`, jamais dans le dépôt) : ouvrir
<http://localhost:8000/tests/bench/>, puis dans la console du navigateur :

```js
await bench.run(0)                     // rejoue le suivi du cas 0 et le note contre tests/bench/cases.json
await bench.run(4, { start: 3.4 })     // autre instant de départ (l'athlète y est désigné d'après la vérité)
await bench.run(4, { mosaic: false })  // sans la reprise en mosaïque, pour comparer
await bench.people(0, 12.3)            // personnes trouvées à 12,3 s, pour annoter la vérité
await bench.correct(3)                 // combien de touches « c'est moi, là » faut-il ? (une au premier instant faux, puis on rejoue)
await bench.run(3, { pack: true })     // suivi en peloton (aussi pour bench.correct ; il faut WebGPU)
await bench.fix(await bench.touch(3, 8, { x: 200, y: 205 }, { pack: true })) // puis une correction, à 8 s, comme dans l'app
// Mur simulé (les vidéos du banc n'en ont pas) : après un passage sans mur du même cas, un rectangle opaque posé
// sur le décor cache l'athlète de 8 à 8,8 s ; on le rejoue sans, puis avec ce mur peint comme obstacle.
const wall = bench.wallFor(8)
await bench.run(4, { wall })
await bench.run(4, { wall, obstacles: bench.paint(wall, wall.t + 0.3) })
```

Un passage dure environ une minute et demie pour 27 s de vidéo à 50 i/s, et redonne le même score à chaque fois.
Une seule décision du suivi peut changer toute la suite : une modification se juge sur plusieurs instants de départ
(au 200 m 0,71 et 1,21 s, au 60 m 1,0 et 1,5 s, au 300 m 3,4 et 3,55 s, en plus du départ de référence). Deux départs
d'une même vidéo finissent souvent sur la même trajectoire (80 % des images au 200 m), mais pas toujours aux moments
qui comptent.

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
tests/bench/          banc d'essai du suivi sur de vraies vidéos (voir plus bas)
tests/validation/     écarts entre l'app et une référence de terrain (npm run validation, docs/validation.md)
docs/                 captures d'écran du README et script qui les refait (captures.sh), protocole de validation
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
