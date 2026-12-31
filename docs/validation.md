# Protocole de validation

**But :** savoir, mesure par mesure, de combien l'app se trompe dans les conditions réelles (téléphone à la main,
30 à 240 i/s), en la comparant à une référence. À la fin, une phrase publiable du type « temps de contact :
+3 ms en moyenne, 95 % des écarts entre −12 et +18 ms à 240 i/s, sur 160 appuis de 5 athlètes ».

Aujourd'hui, l'app n'a été comparée à aucun système de référence. Une seule vraie course (43 m, 60 i/s) a été vérifiée
appui par appui, à l'œil : la longueur des pas y est bonne, les temps de contact environ 20 ms trop courts. Tant que ce
protocole n'a pas tourné, l'app ne doit afficher aucune promesse de précision.

## Ce qu'on compare, et contre quoi

| Mesure de l'app | Référence | Matériel |
|---|---|---|
| Appuis détectés (manqués, en trop, bon pied) | Comptage image par image | Téléphone fixe à 240 i/s |
| Temps de contact, temps de vol | Image de pose et de décollage, lues à l'œil | Téléphone fixe à 240 i/s |
| Durée du pas, donc fréquence | Écart entre deux poses | Téléphone fixe à 240 i/s |
| Longueur du pas | Position de la pointe à la pose, lue sur des repères tous les mètres | Mètre ruban, craie ou scotch |
| Temps intermédiaires, vitesse par tronçon de 10 m | Cellules photoélectriques ou Freelap | Prêtées par le club, la ligue ou une fac de STAPS |
| Angles de technique | Plus tard (phase 2) | — |

À 240 i/s, une image dure 4 ms : la référence est juste à ±4 ms par instant lu, ±6 ms sur un temps de contact.
La position de la pointe se lit à ±5 cm.

## Quatre règles à fixer avant la séance

1. **Les objectifs s'écrivent avant de voir les résultats** (tableau en fin de page). Sinon on finit par
   trouver bons les chiffres qu'on obtient.
2. **Les vidéos de validation ne servent pas à régler l'algorithme.** Tire au sort un tiers des essais : ceux-là
   peuvent rejoindre le banc (`tests/bench/`). Les deux autres tiers servent seulement à la mesure finale, faite
   sur une version figée de l'app (note le commit).
3. **Annote avant de lancer l'analyse**, ou fais annoter par quelqu'un d'autre. Une référence lue en connaissant
   la réponse de l'app n'est plus une référence. Fais relire 10 % des appuis par une deuxième personne : l'écart
   entre les deux donne la précision de la référence elle-même.
4. **Les données restent privées.** Vidéos, chronos et annotations vont dans `samples/validation/` (jamais dans
   le dépôt). On publie les écarts, jamais les temps des athlètes ni leurs noms. Demande l'accord écrit des
   athlètes pour être filmés, et celui des parents pour les mineurs. Dans les fichiers, code les athlètes
   (A1, A2…).

## Matériel

- **Minimum (gratuit) :** deux téléphones, dont un qui filme à 240 i/s (ralenti), un trépied, un mètre ruban
  de 20 m ou plus, une quinzaine de plots, de la craie ou du scotch de peintre, une personne pour filmer.
- **Complet :** un troisième téléphone (pour filmer en 30 i/s en même temps), et des cellules photoélectriques
  ou un Freelap tous les 10 m.
- **Idéal :** un Optojump (CREPS, fac de STAPS). Il mesure chaque appui sur toute sa longueur (contact, vol,
  longueur) et remplace l'annotation à l'œil. Ce genre de partenariat est aussi un bon argument de crédibilité.

## Mise en place

```
  0 m        10 m       20 m       30 m       40 m  zone de mesure  50 m       60 m
   ●          ●          ●          ●          ●┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊●          ●     ← plots + repères
 ══════════════════════════════════════════════════════════════════════════════════   ligne du couloir
    ──► athlète
 ══════════════════════════════════════════════════════════════════════════════════   ligne du couloir
   ●          ●          ●          ●          ●┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊┊●          ●
                                                         ▲
                                     A : fixe, 240 i/s, à 10–15 m, face au milieu de la zone

             B1 (240 i/s) et B2 (30 i/s) : à la main, côte à côte, suivent l'athlète du départ à 60 m
```

- **La piste :** une ligne droite, un couloir, 60 m. Assez pour l'accélération et la vitesse maximale d'un
  athlète de club.
- **Les plots :** un tous les 10 m, sur les deux lignes du couloir. Ils servent de repères de passage dans l'app.
  Les cellules ou les transpondeurs Freelap se posent aux mêmes endroits.
- **La zone de mesure :** 10 m marqués tous les mètres, sur les deux lignes du couloir, au scotch ou à la craie,
  avec le numéro du mètre. La pointe du pied se lit sur la droite qui relie le repère d'une ligne à celui de
  l'autre : ça évite l'erreur de perspective. On fait deux zones : 5–15 m (accélération) pour la première
  moitié de la séance, 40–50 m (vitesse max) pour la seconde.
- **Le téléphone A (la référence) :** sur trépied, perpendiculaire au milieu de la zone, à 10–15 m du couloir,
  à hauteur de hanche. Cadre la zone avec 1 m de marge de chaque côté, sans zoom, en ralenti 240 i/s.
  Verrouille la mise au point et l'exposition (sur iPhone : appui long sur l'image). Ne le touche plus jusqu'au
  changement de zone. Sur iPhone, un ralenti repasse en vitesse normale au début et à la fin : dans Photos,
  « Modifier », étire la partie ralentie à toute la vidéo avant de l'envoyer, sinon les numéros d'image ne
  donnent plus le temps.
- **Les téléphones B (l'usage réel) :** à la main, depuis la tribune ou le bord de piste, comme un athlète
  filmerait. B1 en ralenti 240 i/s, B2 en vidéo normale 30 i/s. Pour un 60 i/s, un troisième téléphone B3.
- **La synchronisation :** avant chaque essai, quelqu'un frappe dans ses mains (ou utilise un clap) dans la zone,
  face à A. B1 et B2 filment le clap, puis se tournent vers le départ.

## Déroulé

1. Échauffement complet, comme pour une vraie séance de vitesse.
2. **4 à 6 athlètes**, si possible des deux sexes et de niveaux différents. Chacun fait **6 essais** : 3 avec la
   zone à 5–15 m, 3 avec la zone à 40–50 m. Départ en starting-blocks ou départ debout, toujours le même pour
   un athlète.
3. **Récupération complète** entre deux essais (4 à 6 min) : un athlète fatigué court autrement.
4. **Au début de chaque vidéo**, annonce à voix haute le numéro de l'essai et le code de l'athlète
   (« essai 7, A3 »). Les fichiers se rangent ensuite sans erreur.
5. **Dans un carnet**, pour chaque essai : numéro, athlète, zone, heure, et tout incident (glissade, autre
   coureur devant la caméra, faux départ).

Total : 24 à 36 essais, environ 160 appuis de référence. Ces appuis servent à chaque cadence, puisque B1 et B2
filment les mêmes courses. Si la séance a lieu le soir, garde quelques essais sous projecteurs : c'est un cas
d'usage réel.

## Analyse dans l'app

Analyse chaque vidéo B **comme un utilisateur** : ta taille, puis des passages au départ et à 60 m seulement.
Les plots intermédiaires et les cellules servent alors à vérifier ce que l'app trouve entre les deux.
Exporte le CSV (« Exporter en CSV » dans les résultats) et recopie les deux passages saisis (distance et temps
réel affiché) dans le fichier de la séance.

Pour le clap, place la vidéo B sur l'image du clap et lis le temps affiché sous la vidéo (le « réel » si la
vidéo est en ralenti). Sinon, après l'analyse, lis le numéro « appui N » que l'app affiche sur la première pose
de pied annotée dans la zone.

Analyse aussi chaque vidéo B en mode « Couloirs », si le téléphone a pivoté sans se déplacer ni zoomer, et exporte un
second CSV. Il fait une entrée de plus dans `essais.json`, avec `sync` et sans `passages_app` : les longueurs de pas
viennent alors des lignes de la piste.

En bonus, la vidéo A peut s'analyser en mode « caméra fixe + plots », avec les quatre coins de la zone. C'est le
cas le plus favorable de l'app.

## Annotation de référence (vidéo A)

Ouvre la vidéo A dans un lecteur qui avance image par image et affiche le numéro de l'image : par exemple
[Tracker](https://physlets.org/tracker/) (gratuit, Mac, Windows et Linux) ou Kinovea (Windows). Note d'abord
le numéro de l'image du clap. Puis, pour **chaque** appui dont la pose a lieu dans la zone, dans l'ordre :

| Colonne | Ce qu'on y met |
|---|---|
| `pied` | G ou D |
| `image_pose` | La première image où le pied touche le sol |
| `image_decollage` | La première image où le pied ne touche plus le sol |
| `position_m` | La position de la pointe à l'image de pose, en mètres depuis le départ (par ex. 43,45), lue sur les repères |
| `remarques` | « ? » si tu hésites entre deux images (prends alors la première), ou tout autre doute |

N'en saute aucun : le pas se calcule entre deux appuis qui se suivent. Si un appui est vraiment illisible, laisse
sa ligne avec seulement le pied et la remarque. Avec un Optojump, remplace les numéros d'image par
`pose_s` et `decollage_s` en secondes.

Les cellules s'écrivent dans un fichier à part, avec une ligne par cellule : `distance_m` et `temps_s` (depuis
la première cellule ou depuis le départ, peu importe, seuls les écarts comptent).

## Fichiers de la séance

Tout va dans `samples/validation/<date>/` (ignoré par git) : les vidéos, les CSV de l'app, les annotations et
un fichier `essais.json` qui les relie. Il y a une entrée par vidéo analysée : B1 et B2 du même essai font deux
entrées, avec la même annotation. Les modèles sont dans [`tests/validation/`](../tests/validation/) :
`modele-essais.json`, `modele-appuis.csv` et `modele-cellules.csv`.

```json
{
  "essais": [
    {
      "nom": "E07-B1",
      "conditions": { "cadence": "240", "zone": "vitesse max", "athlete": "A3" },
      "app": "E07-B1-analyse.csv",
      "passages_app": [{ "d": 0, "t": 1.0 }, { "d": 60, "t": 9.0 }],
      "appuis": "E07-A-appuis.csv",
      "fps_ref": 240,
      "sync": { "app_s": 0.912, "ref_image": 37 },
      "cellules": "E07-cellules.csv"
    }
  ]
}
```

`sync` accepte aussi `{ "appui": 23 }` (le numéro de l'app sur la première pose annotée), ou
`{ "app_s": 0, "ref_s": 0 }` si l'annotation est faite sur la vidéo analysée elle-même. Sans `sync`, le
calcul cherche le décalage tout seul à partir des positions, s'il a `passages_app` et des `position_m`.

## Calcul

```bash
npm run validation -- samples/validation/<date>/essais.json
```

Pour chaque mesure, le calcul donne :

- **n** : le nombre de comparaisons ;
- **le biais** : l'écart moyen app − référence, c'est-à-dire l'erreur systématique ;
- **les limites à 95 %** : l'intervalle où tombent 95 % des écarts (biais ± 1,96 écart-type, méthode de
  Bland-Altman) ;
- **l'erreur moyenne** : la moyenne des écarts en valeur absolue.

Les mêmes chiffres sont ensuite donnés par condition (cadence, zone, athlète…). `--detail` affiche chaque essai,
et `--csv ecarts.csv` écrit tous les écarts pour un tableur.

Pour comparer deux séances, le biais compte plus que les limites : il est le même dans les deux. Sur une moyenne
de 10 appuis, l'erreur au hasard est environ trois fois plus petite que sur un seul.

## Objectifs (à valider avant la séance)

Propositions, à ajuster puis à figer avant de voir le moindre résultat. Un temps de contact de sprinteur va de
90 à 200 ms, et un progrès d'entraînement se joue sur 5 à 10 ms. Sous ±15 ms par appui, le chiffre sert à
l'athlète ; au-delà, il donne seulement un ordre de grandeur.

| Mesure | 240 i/s | 60 i/s | 30 i/s |
|---|---|---|---|
| Appuis retrouvés dans la zone | 100 % | 100 % | ≥ 95 % |
| Temps de contact et de vol | biais ≤ 5 ms, ±15 ms | biais ≤ 10 ms, ±25 ms | indicatif |
| Durée du pas | ±10 ms | ±20 ms | ±35 ms |
| Longueur du pas | biais ≤ 2 %, ±10 cm | biais ≤ 2 %, ±12 cm | biais ≤ 3 %, ±15 cm |
| Temps intermédiaire tous les 10 m | ±0,05 s | ±0,05 s | ±0,06 s |
| Vitesse par tronçon de 10 m | ±3 % | ±3 % | ±4 % |

## Ce qu'on publie

Une section « Précision mesurée » dans le README :

- les conditions : nombre d'athlètes et d'appuis, cadences, caméra à la main ou fixe, jour ou projecteurs ;
- pour chaque mesure et chaque cadence, le biais et les limites à 95 % ;
- la date et la version de l'app mesurée ;
- les mesures qui n'atteignent pas l'objectif, dites telles quelles.

Dans l'app, la note de confiance de chaque famille de mesures peut alors s'appuyer sur ces chiffres plutôt que
sur des règles écrites à la main.
