# Sprint Vidéo : dossier technique

Pourquoi ce projet existe, comment il marche, comment il a été construit, et où il va.
État au 31 décembre 2026.

1. [Pourquoi ce projet](#1-pourquoi-ce-projet)
2. [Comment ça marche](#2-comment-ça-marche)
3. [Les étapes du projet](#3-les-étapes-du-projet)
4. [Ce que ça vaut aujourd'hui](#4-ce-que-ça-vaut-aujourdhui)
5. [La suite](#5-la-suite)

---

## 1. Pourquoi ce projet

Je fais du sprint et je suis ingénieur en IA. Je voulais savoir si c'était possible : prendre une simple vidéo de
course, filmée au téléphone, et en tirer les chiffres qui comptent pour progresser.

Le but est de regarder une course et d'améliorer sa technique, avec des mesures plutôt qu'une impression : combien
d'appuis, quelle longueur de pas, quelle fréquence, combien de temps au sol, où se pose le pied par rapport au bassin.

Ces mesures existent déjà, mais avec du matériel : cellules photoélectriques, transpondeurs Freelap, barres Optojump. Un
athlète de club, lui, a surtout un téléphone et quelqu'un pour filmer. D'où trois choix, tenus depuis le début :

- **Une vidéo ordinaire suffit** : à la main, depuis les tribunes, avec d'autres coureurs à l'image.
- **La vidéo ne quitte pas l'appareil** : toute l'analyse tourne dans le navigateur, sans compte ni serveur.
- **Un chiffre douteux est signalé, ou n'est pas affiché** : l'app dit d'où vient chaque mesure et ce qui la limite.

---

## 2. Comment ça marche

### L'idée en une image

Pendant un appui, la pointe du pied ne bouge plus par rapport à la piste. Si l'on trace la position de chaque pied au fil
du temps, on obtient un escalier : chaque palier est un appui.

![Position de la pointe de chaque pied au fil du temps : les paliers sont les appuis, l'écart entre deux paliers donne la longueur et la durée du pas](images/appuis.svg)

Tout se lit sur cet escalier :

| Mesure | Lecture |
|---|---|
| Temps de contact | largeur d'un palier |
| Temps de vol | temps entre la fin d'un palier et le début du suivant |
| Longueur de pas | hauteur entre deux paliers |
| Fréquence | 1 ÷ durée du pas |
| **Vitesse** | **longueur ÷ durée** |

Toute la difficulté est d'obtenir cet escalier depuis une vidéo où le téléphone bouge, où l'athlète est petit et parfois
caché, et où rien n'indique combien de pixels font un mètre.

```mermaid
flowchart LR
    V[Vidéo] --> D[1. Trouver<br>l'athlète]
    D --> P[2. Lire son<br>squelette]
    V --> M[3. Mesurer le<br>mouvement de caméra]
    P --> S[Tout ramener<br>dans un même repère]
    M --> S
    S --> A[4. Détecter<br>les appuis]
    A --> R[5. Passer des<br>pixels aux mètres]
    R --> U[6. Vitesse, pas,<br>technique]
```

### Étape 1 : trouver l'athlète et ne plus le lâcher

L'app propose les personnes visibles, et l'athlète touche la sienne. C'est ensuite au suivi de rester sur elle.

![Écran « Me désigner » : dix personnes repérées et numérotées au départ d'un 100 m](images/detection.jpg)

<sub>Finale du 100 m femmes, Universiade 2015. Vidéo : FISUTV, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/),
via Wikimedia Commons (« Women's 100M Final - 28th Summer Universiade 2015 Gwangju.webm »). Image recadrée, cadres et
numéros ajoutés par l'app.</sub>

Il y a deux suivis, au choix :

- **Le suivi simple**, par défaut. À chaque image, il choisit l'athlète parmi les squelettes trouvés autour de l'endroit où il
  est attendu, d'après sa trajectoire, sa taille et la couleur de son maillot. Perdu, l'athlète est cherché dans une zone
  bornée par l'erreur que la prévision vient de faire. Une fois la vidéo lue, tout le suivi est relu dans les deux sens.
- **Le suivi « Peloton »**, pour les courses serrées. Un détecteur de personnes donne le cadre de chaque coureur, et
  chacun garde sa piste : un voisin déjà identifié ne peut plus prendre la place de l'athlète. Une signature d'apparence
  de 512 nombres sert à le reconnaître après une disparition.

### Étape 2 : lire le squelette

MediaPipe Pose place 33 points sur le corps à chaque image : épaules, hanches, genoux, chevilles, talons, pointes de pied.
Il ne lit qu'une fenêtre qui suit l'athlète : sur l'image entière, un coureur lointain serait trop petit.

![Squelette dessiné sur l'athlète suivie, avec ses appuis numérotés](images/squelette.jpg)

<sub>Même vidéo, même licence ; squelette et appuis ajoutés par l'app. Les coureuses sont petites et la vidéo est à 25
images par seconde : le suivi tient, mais les mesures seraient fausses. L'app donne d'ailleurs 1 sur 5 de confiance à cet
extrait.</sub>

**Les modèles d'IA utilisés.** Aucun n'a été entraîné pour ce projet : le travail porte sur ce qu'il y a autour.

| Modèle | Rôle | Où il tourne | Licence |
|---|---|---|---|
| [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (Google), version « full » par défaut | Squelette de 33 points | WebAssembly et WebGL | Apache 2.0 (bibliothèque) |
| [RTMDet-nano](https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose) (OpenMMLab) | Cadre de chaque personne (« Peloton ») | ONNX Runtime Web, WebGPU | Apache 2.0 |
| [OSNet-AIN](https://github.com/KaiyangZhou/deep-person-reid) (Torchreid) | Signature d'apparence (« Peloton ») | ONNX Runtime Web, WebGPU | MIT, mais entraîné sur des images réservées à la recherche : à vérifier avant un usage commercial |

L'IA donne des points sur une image, avec quelques pixels d'erreur. Elle ne donne ni les appuis, ni les distances, ni la
vitesse. Tout cela vient de la géométrie et du traitement du signal, écrits en JavaScript et testés.

### Étape 3 : enlever le mouvement du téléphone

Quand le téléphone suit la course, un pied posé glisse sur l'écran. Il faut donc mesurer le mouvement de la caméra :

1. Des petits blocs du décor (piste, clôture, tribunes) sont retrouvés d'une image à la suivante, hors des coureurs.
2. On cherche le déplacement et le zoom qui expliquent le mieux l'ensemble, en écartant les blocs qui se contredisent.
3. Chaque squelette est ramené dans le repère de la première image. Le pied posé redevient immobile.

Après un panoramique très rapide, les blocs ne s'accordent plus : la recherche repart alors de zéro, sur un quart d'image
dans chaque sens.

### Étape 4 : détecter les appuis

- **Le seuil s'adapte à la course** : un pied est candidat à l'appui quand sa vitesse passe sous 20 % de celle du pied en
  l'air.
- **L'appui est ensuite délimité** : il dure tant que le pied reste à sa place, au bruit du squelette près.
- **Gauche et droite alternent** : cela corrige les inversions de jambes, fréquentes de profil, et permet de compter les
  pas faits derrière un obstacle.
- **La pose est placée entre deux images.** À 50 images par seconde, une image dure 20 ms, pour un contact d'environ
  100 ms. Juste avant la pose, le pied descend à vitesse presque constante : on prolonge cette descente jusqu'au sol.
  Même chose, à l'envers, au décollage.

### Étape 5 : passer des pixels aux mètres

C'est ce qui décide de la précision de la vitesse. Il y a trois méthodes, selon la façon de filmer :

| Mode | D'où viennent les mètres | Quand |
|---|---|---|
| **Caméra fixe** | Quatre plots au sol à des distances connues. Une homographie convertit chaque pixel de la piste en mètres. | Téléphone sur trépied |
| **Couloirs** | Les lignes blanches, tous les 1,22 m. L'app en déduit la place du téléphone, sa focale et où il regarde à chaque image. | Ligne droite filmée de côté, téléphone qui pivote sans zoomer |
| **Caméra libre** | La taille de l'athlète (hanche-cheville ≈ 49 % de la taille), corrigée par les temps de passage. | Tout le reste : virage, zoom, à la main |

![Image de synthèse d'une piste : à droite, les lignes de couloir et les mètres retrouvés par l'app sont redessinés en jaune](images/couloirs.jpg)

<sub>Mode « Couloirs » sur une image de synthèse, dont la caméra est connue. À gauche, l'image seule. À droite, en jaune, la
grille en mètres que l'app a retrouvée d'après les lignes blanches.</sub>

Dans le mode « Couloirs », la longueur va d'une pointe de chaussure à l'autre. Le point donné par le squelette est 3 à 4 cm
derrière le bout du pied : la chaussure est donc relue dans l'image, séparée de la piste par sa couleur.

### Étape 6 : la vitesse

Il n'y a pas une vitesse mais plusieurs, et elles ne se valent pas :

- **Vitesse moyenne** : distance ÷ temps entre deux repères. Exacte si les passages sont bien marqués.
- **Vitesse d'un pas** : longueur ÷ durée. En mode « Couloirs », c'est l'avance du bassin pendant le pas, bien plus
  régulière.
- **Vitesse max** : celle tenue pendant une seconde avec « Couloirs » ou des temps de passage. Sur un seul pas, une petite
  erreur de mesure suffirait à fabriquer un record.

### Étape 7 : la technique

À l'instant exact de la pose, l'app lit la posture : distance entre le pied et le bassin, angle du tibia, inclinaison du
tronc, cuisse libre, genou. S'y ajoutent le retour du talon, l'oscillation du bassin et les bras. Les repères affichés
viennent d'études publiées sur des sprinteurs, et ne sont donnés que là où la mesure est assez précise.

> Pour aller plus loin : [toutes les règles, tous les essais et tous les chiffres](suivi-et-precision.md).

---

## 3. Les étapes du projet

Un mois, du premier prototype à la version actuelle.

```mermaid
timeline
    30 nov.-1er déc. : Prototype (squelette, appuis, vitesse)
                : App pensée pour le téléphone
                : Se désigner parmi les coureurs
                : Technique à la pose du pied
    2-3 déc. : Banc d'essai sur 5 vraies vidéos
             : Temps de contact entre deux images
             : Suivi d'un coureur perdu
    7-15 déc. : Vidéo annotée à exporter
              : Obstacles peints du doigt
              : Protocole de validation
    29-31 déc. : Nouvelle interface « Dossard »
               : Mode « Couloirs »
               : Suivi « Peloton »
               : Anglais, pointe de chaussure
```

![Quatre versions de l'interface, du prototype sombre au dossard blanc et jaune](images/frise-interface.jpg)

<sub>De gauche à droite : le prototype (30 novembre), la première version mobile (30 novembre), « Panneau du stade »
(2 décembre) et « Dossard » (29 décembre, ici avec le bouton de langue ajouté le 30). Les trois dernières montrent la même
course simulée : le temps de contact passe de 115 à 106 ms quand la pose est placée entre deux images (la vraie valeur simulée est 110).</sub>

### 30 novembre : est-ce que c'est possible ?

Le premier prototype tient en une page : on charge une vidéo, MediaPipe lit le squelette, l'app trouve les appuis et calcule
la vitesse. Les deux idées de base y sont déjà : le mouvement de caméra compensé, et l'appui vu comme un pied immobile. Le
même jour, le site est en ligne et l'interface est refaite pour le téléphone.

**Ce que ça a appris** : oui, c'est possible sur une course bien filmée. La suite a consisté à tenir sur les autres.

### 1er décembre : suivre la bonne personne

Sur une vraie course, on n'est pas seul à l'image. L'athlète peut se désigner, corriger le suivi, et les coureurs au
maillot semblable sont suivis à part. La technique à la pose du pied arrive aussi, puis la relecture du suivi dans les deux
sens et la géométrie de la piste pour les virages.

### 2 et 3 décembre : arrêter de juger à l'œil

Le suivi changeait de comportement à la moindre modification. Il fallait mesurer : de vraies vidéos ont été annotées à la
main, puis rejouées à chaque changement. C'est le **banc d'essai**.

Le 300 m de nuit montre bien son effet. L'athlète y fait 50 à 90 pixels de haut, au milieu de joggeurs :

![Instants où l'app suit la bonne personne : sur le 300 m, de 0 à 50 sur 53 ; sur l'ensemble du banc, de 279 à 345 sur 373 avec le suivi Peloton](images/banc-suivi.svg)

- **Départ accroupi** : immobile, l'athlète était pris pour un spectateur.
- **Mosaïque** : une fois perdu, il devenait trop petit pour le détecteur. La zone est maintenant aussi balayée par morceaux.
- **Prévision** : il est attendu là où sa course le mène, et personne n'est repris trop loin de là.

**Ce que ça a appris** : un changement qui semble bon sur une vidéo en casse souvent une autre. Plusieurs idées
séduisantes ont été écartées par le banc.

### 7 au 15 décembre : partager, et douter

La vidéo annotée s'exporte en MP4, créée dans le navigateur. Les obstacles se peignent du doigt. Un protocole de validation
sur le terrain est écrit.

C'est aussi le moment d'un non : la vue 3D de l'athlète. Le modèle devine la profondeur au lieu de la mesurer, et les pieds
s'y retrouvent couramment 20 à 30 cm sur le côté. Vue de face ou de dessus, elle aurait été belle et fausse.

### 29 au 31 décembre : la précision

Une course de 43 m, vérifiée appui par appui, a montré le vrai défaut : la longueur de pas se trompait de 28 cm en général,
jusqu'à 94 cm. Les appuis étaient bons, l'échelle ne l'était pas.

| Étape | Erreur sur la longueur d'un pas |
|---|---|
| Échelle d'après la taille de l'athlète | 28 cm en général, 94 cm au pire |
| Mode « Couloirs », et lecture de la pointe de la chaussure | 2 cm en général, 6 cm au pire |

<sub>Une seule vidéo, course entière.</sub>

Dans les mêmes jours : l'interface « Dossard », lisible en plein soleil ; le suivi « Peloton » ; la version anglaise ; des
mises à jour qui tiennent sur un réseau lent ; et des moyennes justes avec les temps de passage.

---

## 4. Ce que ça vaut aujourd'hui

| Mesure | Niveau de confiance |
|---|---|
| Vitesse moyenne entre deux passages | Exacte si les passages sont bien marqués |
| Longueur de pas, mode « Couloirs » | 2 cm d'erreur en général, vérifié sur **une seule** vraie vidéo |
| Longueur de pas, caméra libre avec passages | Environ 1 % en moyenne, 8 % pour un pas seul, sur la même vidéo |
| Suivi en peloton | 345 instants justes sur 373 au banc ; un groupe très serré demande encore des corrections |
| Temps de contact | Bon en simulation ; environ 20 ms trop court au premier contrôle réel, à 60 images par seconde |
| Technique | Une tendance par phase, plutôt que la valeur d'un seul appui |

**Le point faible** : rien n'a encore été comparé à un système de référence. Le [protocole](validation.md) est prêt, la
séance reste à faire.

**Côté code** : un site statique, sans framework ni étape de construction, avec 151 tests automatiques. L'hébergement
n'exécute aucun calcul : il ne fait que servir des fichiers.

---

## 5. La suite

Par ordre de priorité. Les trois premiers points rendent les chiffres plus sûrs, les suivants ouvrent de nouvelles
possibilités.

1. **Valider sur le terrain.** Une séance avec cellules ou Freelap, et un téléphone fixe à 240 images par seconde pour les
   temps de contact. Sans elle, aucune précision ne peut être promise.
2. **Élargir le mode « Couloirs ».** Accepter le zoom, première cause de refus sur les vidéos du banc, puis le virage. Et
   vérifier sur d'autres courses, avec d'autres chaussures.
3. **Accélérer.** Lire la vidéo en continu et sortir les calculs du fil principal. Puis mesurer « Peloton » sur iPhone : s'il
   est assez rapide, il peut devenir le suivi par défaut.
4. **Modéliser l'athlète en 3D.** La profondeur actuelle ne suffit pas. Deux pistes : deux téléphones synchronisés, qui
   mesurent vraiment la profondeur, ou un modèle de corps complet ajusté sur toute la vidéo, avec des os de longueur
   constante et des pieds fixés au sol pendant les appuis.
5. **Une meilleure infrastructure.** Un serveur avec carte graphique ferait tourner des modèles plus lourds, trop gros pour un
   téléphone. Mais la vidéo quitterait l'appareil : ce serait donc une option, à choisir explicitement, avec suppression
   après l'analyse.
6. **Un modèle de squelette adapté au sprint.** Les modèles actuels sont généralistes. Un réentraînement sur des images de
   sprint, surtout les pieds, réduirait l'erreur à la source. Il faut d'abord des vidéos annotées, avec l'accord des
   athlètes.
7. **Aller plus loin dans l'entraînement.** Profil force-vitesse sur les 30 premiers mètres, évolution d'une séance à
   l'autre, comparaison de deux courses côte à côte.
