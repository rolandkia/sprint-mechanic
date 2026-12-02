---
name: Sprint Vidéo
description: Les chiffres d'une course filmée au téléphone, affichés comme sur le panneau de la ligne d'arrivée.
colors:
  ground: "#f3f5f0"
  white: "#ffffff"
  line: "#dde1d8"
  line-strong: "#c3c9bd"
  track: "#e6e9e2"
  ink: "#14171a"
  ink-2: "#535c56"
  ink-3: "#8b948d"
  text-muted: "#646d67"
  board: "#14171a"
  board-line: "#2b3136"
  board-dim: "#aab2ba"
  board-sub: "#8d969e"
  lamp-off: "#3a4148"
  amber: "#ffb300"
  amber-wash: "#fff1cc"
  action: "#d93a1e"
  action-press: "#bf3017"
  action-ink: "#b52c14"
  action-wash: "#fbe3dd"
  good: "#0f7a55"
  good-wash: "#dff2ea"
  warn: "#8f5b00"
  critical: "#b3261e"
  critical-wash: "#fbe6e4"
  critical-text: "#7a1d1d"
  series-left: "#2a78d6"
  series-right: "#1baf7a"
  viz-context: "#8b948d"
  viz-axis: "#c3c9bd"
  calib-yellow: "#ffd34d"
typography:
  display:
    fontFamily: "\"Big Shoulders Display\", Barlow, system-ui, sans-serif"
    fontSize: "clamp(84px, 27vw, 124px)"
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: "0"
  board-number:
    fontFamily: "\"Big Shoulders Display\", Barlow, system-ui, sans-serif"
    fontSize: "38px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0"
  number:
    fontFamily: "\"Big Shoulders Display\", Barlow, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0"
  board-label:
    fontFamily: "\"Big Shoulders Display\", Barlow, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "0.12em"
  table-head:
    fontFamily: "\"Big Shoulders Display\", Barlow, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0.1em"
  headline:
    fontFamily: "Barlow, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0"
  title:
    fontFamily: "Barlow, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0"
  body:
    fontFamily: "Barlow, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.5
    fontFeature: "\"tnum\""
  button:
    fontFamily: "Barlow, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "16px"
    fontWeight: 700
  label:
    fontFamily: "Barlow, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "14px"
    fontWeight: 700
  caption:
    fontFamily: "Barlow, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "13px"
    fontWeight: 600
rounded:
  none: "0"
  tick: "2px"
  mark: "6px"
  segment: "7px"
  chip: "8px"
  ctl: "10px"
  board: "14px"
  round: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  gutter: "16px"
  lg: "22px"
  xl: "28px"
components:
  board:
    backgroundColor: "{colors.board}"
    textColor: "{colors.white}"
    rounded: "{rounded.board}"
    padding: "16px 18px 14px"
  board-title:
    textColor: "{colors.amber}"
    typography: "{typography.board-label}"
  board-unit:
    textColor: "{colors.amber}"
  appbar:
    backgroundColor: "{colors.board}"
    textColor: "{colors.white}"
  tab:
    textColor: "{colors.board-dim}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    height: "40px"
  tab-active:
    textColor: "{colors.white}"
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.white}"
    typography: "{typography.button}"
    rounded: "{rounded.ctl}"
    padding: "0 20px"
    height: "56px"
  button-primary-hover:
    backgroundColor: "{colors.action-press}"
  button-secondary:
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.ctl}"
    padding: "0 20px"
    height: "48px"
  button-secondary-pressed:
    backgroundColor: "{colors.action-wash}"
    textColor: "{colors.action-ink}"
  button-quiet:
    textColor: "{colors.ink-2}"
    typography: "{typography.button}"
    height: "44px"
  chip:
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    rounded: "{rounded.chip}"
    padding: "0 12px 0 10px"
    height: "36px"
  chip-selected:
    textColor: "{colors.ink}"
  segment-track:
    backgroundColor: "{colors.track}"
    rounded: "{rounded.ctl}"
    padding: "4px"
  segment-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.white}"
    rounded: "{rounded.segment}"
    height: "40px"
  input-field:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ctl}"
    padding: "0 14px"
    height: "48px"
  step-mark:
    backgroundColor: "{colors.board}"
    textColor: "{colors.white}"
    rounded: "{rounded.mark}"
    size: "30px"
  step-mark-done:
    backgroundColor: "{colors.good}"
  verdict-ok:
    backgroundColor: "{colors.good-wash}"
    textColor: "{colors.good}"
    rounded: "{rounded.mark}"
    height: "28px"
  verdict-limite:
    backgroundColor: "{colors.amber-wash}"
    textColor: "{colors.warn}"
    rounded: "{rounded.mark}"
    height: "28px"
  verdict-surveiller:
    backgroundColor: "{colors.critical-wash}"
    textColor: "{colors.critical}"
    rounded: "{rounded.mark}"
    height: "28px"
  progress:
    backgroundColor: "{colors.board}"
    textColor: "{colors.white}"
    rounded: "{rounded.board}"
    padding: "14px 18px 16px"
---

# Design System: Sprint Vidéo

## Overview

**Creative North Star : « Le panneau du stade »**

Sprint Vidéo affiche les chiffres d'une course comme le panneau de la ligne d'arrivée : un seul panneau anthracite mat, un chiffre en très grand, quelques lignes libellé-valeur, et tout le reste rangé en lignes qui se déplient. La page autour est claire (gris-vert très pâle, `color-scheme: light`), sans cartes ni ombres : ce sont des filets qui séparent les parties. La scène est l'athlète au bord de la piste, téléphone dans une main, en plein soleil ; d'où le fort contraste, les gros chiffres et les cibles tactiles d'au moins 44 px.

Deux voix typographiques se partagent le travail. Big Shoulders Display, étroite et haute, porte ce que le panneau annonce : chiffres, unités, libellés en capitales espacées, en-têtes de tableau, numéros d'étape. Barlow porte tout ce qui se lit et se touche. L'ambre des afficheurs est la lumière du panneau (unités, ligne d'épreuve, voyants, onglet actif, chiffre qu'une correction vient de changer) ; le rouge tartan est la couleur de l'action ; les données parlent en bleu (pied gauche) et vert (pied droit).

Ce monde remplace « L'appli au pouce » (fond sable, cartes blanches, Nunito), à la demande de l'athlète : moins chargé, les chiffres tout de suite, et surtout pas un tableau de bord plein de cases.

**Key Characteristics:**
- Page claire sans cartes ni ombres, découpée par des filets de 1 px.
- Une seule surface sombre porteuse de chiffres : le panneau anthracite à coins de 14 px ; barre d'app et barre d'onglets du même anthracite.
- Big Shoulders Display 700/800 pour ce que le panneau annonce, Barlow 500/600/700 pour le reste ; chiffres tabulaires partout.
- Ambre = lumière du panneau ; rouge tartan = action ; bleu et vert = pieds gauche et droit.
- Tout ce qui n'est pas un chiffre clé est une ligne repliée avec son résumé, à déplier au besoin.
- Mouvement discret : ressort à l'appui, fondu d'opacité entre vues, chiffre corrigé qui s'allume.

## Colors

Une page presque sans couleur, un anthracite unique, et quatre teintes qui ont chacune un seul métier : ambre, rouge, bleu, vert.

### Primary
- **Rouge tartan** (action) : remplissage du bouton principal ; aussi le bouton « suivre » enfoncé sur la vidéo, la pastille numérotée d'un coureur, le bord du champ en saisie et de la zone de dépôt survolée. Rien d'autre n'est rempli de rouge.
- **Rouge appuyé** (action-press) : survol du bouton principal.
- **Rouge texte** (action-ink) : liens et liens-boutons, bouton-pilule de correction au repos, date de la séance en cours dans l'historique.
- **Voile rouge** (action-wash) : fond du bouton secondaire enfoncé et de la zone de dépôt survolée.

### Secondary
- **Ambre afficheur** (amber) : sur anthracite uniquement, ou comme voyant cerclé d'encre sur la page. Ligne d'épreuve et unités du panneau, voyants de confiance allumés, trait de l'onglet actif, carré de la marque, barre d'avancement de l'analyse, chiffre changé par la dernière correction, anneau de focus sur les surfaces sombres.
- **Voile ambre** (amber-wash) : halo du chiffre corrigé quand il est sur la page claire ; fond du verdict « à la limite ».

### Tertiary (données et états)
- **Bleu pied gauche** (series-left) et **Vert pied droit** (series-right) : traits de la frise des appuis, séries des graphiques, pastilles de pied du tableau. Sur la vidéo, l'overlay emploie des versions plus lumineuses de la même paire (`js/overlay.js`).
- **Gris contexte** (viz-context) : pied inconnu, série de contexte, hachures des passages non vus ; **viz-axis** pour les axes, **track** pour la grille.
- **Vert réussi** (good, good-wash) : étape terminée, coche de statut, verdict « ok ».
- **Brun prudence** (warn) : icône des remarques, drapeau du tableau, texte du verdict « à la limite », cerne d'une vignette douteuse.
- **Rouge alerte** (critical, critical-wash, critical-text) : verdict « à surveiller » et message d'erreur.
- **Jaune repère** (calib-yellow) : uniquement les points de calibration.

### Neutral
- **Gris-vert pâle** (ground) : la page, et le fond des boutons ronds de lecture et des lignes de passage.
- **Blanc** (white) : champs de saisie, texte sur anthracite et sur rouge.
- **Filet** (line) : séparateurs de mesures, de remarques, de listes. **Filet appuyé** (line-strong) : bords des étapes et des parties repliées, bordures de champs et d'options, voyant éteint sur la page.
- **Piste** (track) : fond du sélecteur à segments, des notes de technique, grille des graphiques.
- **Encre** (ink) : texte, bordure du bouton secondaire, segment choisi, règle de la frise, anneau de focus.
- **Encre 2** (ink-2) : texte secondaire, résumés, libellés de champ. **Encre 3** (ink-3) : puces de liste, survol des bordures. **text-muted** : références et graduations des graphiques.
- **Anthracite** (board) : panneau, barre d'app, barre d'onglets, pastille d'étape, cadre vidéo. Même valeur que l'encre.
- **Filet du panneau** (board-line), **Gris panneau** (board-dim, libellés et onglets inactifs), **Gris sourd** (board-sub, légendes du panneau), **Voyant éteint** (lamp-off).

### Named Rules
**The Ambre-allumé Rule.** L'ambre est une lumière : il n'apparaît que sur l'anthracite, ou en petit voyant cerclé d'encre sur la page claire. Jamais en texte ambre sur fond clair.

**The Rouge-qui-agit Rule.** Le rouge tartan ne remplit que l'action principale ; ailleurs il n'est qu'un texte de lien ou le bord d'un champ en saisie. Jamais une donnée, un titre ni un décor.

**The Deux-pieds Rule.** Pied gauche en bleu, pied droit en vert, partout : vidéo, frise, graphiques, tableau. Aucune autre information ne prend ces deux teintes.

## Typography

**Display Font:** Big Shoulders Display (avec Barlow, system-ui, sans-serif)
**Body Font:** Barlow (avec system-ui, -apple-system, « Segoe UI », sans-serif)

**Character:** Une étroite d'affichage pour ce que le panneau annonce, une grotesque technique pour ce qu'on lit. La première ne sert jamais à écrire une phrase ; la seconde ne porte jamais un chiffre clé. Chiffres tabulaires sur toute la page (`font-variant-numeric: tabular-nums`).

### Hierarchy
- **Display** (800, `clamp(84px, 27vw, 124px)`, interlignage 0,86 ; 116 px à partir de 960 px) : le chiffre vedette du panneau, aligné à gauche, son unité en ambre à 30 px.
- **Board number** (800, 38 px, interlignage 1) : valeurs des lignes du panneau ; unité à 19 px/700 en ambre.
- **Number** (800, 28 px) : mesures secondaires sous le panneau, en encre ; unité à 16 px/700 en encre 2.
- **Board label** (700, 16 px, 0,12em, capitales) : libellés des lignes du panneau en gris panneau ; la ligne d'épreuve est à 15 px, 0,14em, en ambre.
- **Table head** (700, 13 px, 0,1em, capitales) : en-têtes de tableau. Même famille pour le numéro d'étape (800, 15 px).
- **Headline** (Barlow 700, 28 px, 1,2 ; 34 px pour l'intro à partir de 960 px, 25 px sous 380 px) : titres de vue.
- **Title** (Barlow 700, 18 px, 1,3) : titres d'étape et de partie repliée ; sous-titres de graphique et de technique à 16 px.
- **Body** (Barlow 500, 16 px, 1,5) : texte courant ; aides et remarques à 15 px, largeur max 62ch (66ch dans les conseils).
- **Button** (Barlow 700, 16 px ; 18 px sur le bouton principal).
- **Label** (Barlow 700, 14 px) : libellés de champ, options, liens-boutons, temps de lecture.
- **Caption** (Barlow 600 ou 500, 13 à 14 px, encre 2) : résumés des lignes repliées, légende de la frise, sous-titre de la marque.

### Named Rules
**The Voix-du-panneau Rule.** Big Shoulders Display est réservée à ce qu'un panneau afficherait : chiffres, unités, libellés courts en capitales espacées, en-têtes de colonnes, numéros. Dès qu'il y a une phrase, c'est Barlow.

**The Capitales-au-panneau Rule.** Les capitales espacées sont le matériau natif du panneau et des en-têtes de tableau. Sur la page claire, les titres restent en Barlow, en bas de casse, sans surtitre.

## Layout

Téléphone d'abord. La barre d'app anthracite occupe toute la largeur ; le contenu tient dans 1180 px avec une gouttière de 16 px (10 px sous 380 px). La page n'a pas de boîtes : chaque vue est une suite verticale de lignes séparées par des filets, avec un retrait de 2 px pour que le texte ne colle pas au filet.

Vue Résultats : le panneau d'abord, puis la frise des appuis, les mesures secondaires, les remarques, puis les parties repliées (62 px de haut au minimum, titre et résumé sur une ligne chacun, chevron à droite qui pivote à l'ouverture). Vue Vidéo : la vidéo, puis les étapes numérotées, chacune une ligne repliable de 58 px ; celle à faire est dépliée. Sur téléphone, la vidéo chargée reste épinglée en haut sur le fond de page, soulignée d'un filet, et le bouton principal reste fixé au-dessus de la barre d'onglets (64 px plus la zone sûre), adouci par un fondu vers le fond de page.

À partir de 960 px : la barre d'onglets du bas disparaît au profit d'onglets dans la barre d'app collante ; la vue Vidéo passe en deux colonnes (vidéo collante, étapes sur 380 px) ; la vue Résultats place le panneau et ses mesures dans une colonne collante de 400 px, les parties repliées à droite, avec 28 px entre les deux ; les graphiques vont par deux, 22 px d'écart.

Rythme observé : 4, 8, 12, 16, 22, 28 px.

## Elevation & Depth

Aucune ombre portée : `--shadow` et `--shadow-lift` valent `none`. La profondeur se lit par contraste de surface (l'anthracite sur la page claire) et par les filets. Les `box-shadow` qui subsistent sont des traits et des cernes nets, sans flou.

### Shadow Vocabulary
- **Trait d'onglet** (`box-shadow: inset 0 -3px 0 var(--amber)` ; `inset 0 3px 0` dans la barre du bas) : marque l'onglet actif.
- **Filet d'épinglage** (`box-shadow: 0 1px 0 var(--line-strong)`) : sous la vidéo épinglée sur téléphone.
- **Cerne de voyant** (`box-shadow: 0 0 0 1.5px var(--ink)`) : autour du voyant ambre d'une option active.
- **Halo corrigé** (`box-shadow: 0 0 0 6px var(--amber-wash)`) : autour d'un chiffre changé, sur la page claire.
- **Cerne de doute** (`box-shadow: 0 0 0 3px var(--warn)`) : vignette de suivi à vérifier.

### Named Rules
**The Sans-ombre Rule.** Rien ne flotte. Une surface se distingue par sa couleur ou par un filet, jamais par une ombre floue.

## Shapes

Des coins peu arrondis, d'autant plus petits que l'objet est petit : 14 px pour le panneau, la carte d'avancement et la zone de dépôt ; 10 px pour les boutons, les champs, le cadre vidéo et le fond du sélecteur ; 8 px pour les options, vignettes et étiquettes posées sur la vidéo ; 7 px pour le segment choisi ; 6 px pour les pastilles d'étape, les verdicts et l'anneau de focus. Les onglets n'ont aucun rayon. Le cercle est réservé aux voyants, aux pastilles de pied, aux boutons de lecture et au curseur.

Bordures : filets de 1 px pour séparer, 1,5 px pour les contrôles, 2 px pour la règle de la frise. Icônes en trait de 2 px à extrémités arrondies, 24 px par défaut (20 px dans les boutons et chevrons).

## Components

### Le panneau (signature)
Rectangle anthracite à coins de 14 px, marge intérieure 16/18/14 px. En tête, la ligne d'épreuve en capitales ambre, tronquée d'une ellipse, et à droite les cinq voyants de confiance (7 px, ambre allumé ou éteint). Dessous, le chiffre vedette en Display, son unité ambre, puis sa légende en libellé blanc avec une précision en gris sourd. Suivent trois lignes libellé-valeur séparées par des filets du panneau, alignées sur la ligne de base : libellé en capitales gris panneau à gauche, valeur blanche à 38 px et unité ambre à droite. Une ligne de contexte en 13 px gris sourd ferme le panneau. Les lignes entrent en fondu montant de 8 px sur 600 ms, échelonnées de 50 ms.

### Le chiffre allumé
Un chiffre que la dernière correction a changé reste allumé jusqu'au prochain calcul : ambre et souligné de 3 px sur le panneau ; en encre sur halo voile ambre, souligné d'ambre, sur la page. Il apparaît en fondu de 500 ms.

### Frise des appuis
Une règle de temps : un trait d'encre de 2 px, des appuis en bâtons de 17 px (bleu gauche, vert droit, gris inconnu, coins hauts de 2 px), des hachures grises à 135° là où l'athlète n'est pas vu. Légende au-dessus en 13 px : nombre d'appuis, clé des couleurs, durée.

### Buttons
- **Shape:** coins de 10 px, bordure de 1,5 px.
- **Primary:** rouge tartan, texte blanc 700 à 18 px, 56 px de haut ; survol en rouge appuyé. Un seul par écran.
- **Secondary:** sans fond, bordure et texte encre, 48 px. Enfoncé (`aria-pressed`) : voile rouge, bordure rouge, texte rouge.
- **Quiet:** sans fond ni bordure, texte encre 2, 44 px.
- **Appui:** `scale(0.97)` en 80 ms, retour en ressort `cubic-bezier(0.34, 1.4, 0.5, 1)` sur 400 ms.
- **Boutons ronds de lecture:** cercles de 44 px sur fond de page ; le grand (56 px) est plein encre, icône blanche.
- **Lien-bouton:** texte rouge 700 à 14 px, souligné (décalage 3 px) ; en ambre sur le panneau d'avancement.
- **Focus:** anneau de 3 px encre, décalé de 2 px ; ambre sur les surfaces anthracite, blanc sur la vidéo.

### Chips (options et segments)
- **Option à voyant:** 36 px, coins de 8 px, bordure 1,5 px filet appuyé, texte encre 2 en 700, précédée d'un voyant rond de 9 px éteint. Active : bordure et texte encre, voyant ambre cerclé d'encre. Pas de fond.
- **Segments:** piste gris clair à coins de 10 px et 4 px de marge ; le choix retenu est un pavé encre de 40 px à texte blanc, coins de 7 px, sans ombre.
- **Verdict:** étiquette de 28 px à coins de 6 px avec icône : vert réussi sur voile vert, brun prudence sur voile ambre, rouge alerte sur voile rouge.

### Lignes repliées (étapes et parties)
Pas de carte. Chaque étape et chaque partie des résultats est un `details` bordé d'un filet appuyé en haut. L'en-tête d'étape aligne une pastille anthracite de 30 px à coins de 6 px (numéro en Big Shoulders 800, remplacé par une coche sur vert réussi quand l'étape est faite), le titre, et à droite un résumé gris tronqué. L'en-tête de partie empile titre (18 px) et résumé (14 px), chevron à droite.

### Inputs / Fields
- **Style:** 48 px de haut, fond blanc, bordure 1,5 px filet appuyé, coins de 10 px, texte Barlow 700 à 16 px en chiffres tabulaires.
- **Hover / Focus:** bordure encre 3 au survol ; bordure rouge tartan en saisie.
- **Disabled:** opacité 0,55.
- **Curseur de position:** piste de 6 px en filet, pouce rond blanc de 24 px cerclé d'encre.

### Navigation
- **Barre d'app:** anthracite pleine largeur ; marque en carré ambre à double trait anthracite, nom en blanc 700, contexte de la course en gris panneau.
- **Téléphone:** barre d'onglets anthracite fixe en bas, 3 entrées (Vidéo, Résultats, Conseils), icône au-dessus du libellé 700 à 13 px, gris panneau ; l'onglet actif passe en blanc avec un trait ambre de 3 px en haut.
- **≥ 960 px:** onglets de 40 px dans la barre d'app, sans fond ni rayon ; actif en blanc, trait ambre de 3 px en bas.

### Avancement de l'analyse
Un petit panneau : fond anthracite, coins de 14 px, texte blanc 700 à 15 px, piste de 8 px en filet du panneau, remplissage ambre, lien « Annuler » en ambre.

### Tableau et remarques
Tableau sans cadre : en-têtes en capitales Big Shoulders sous un filet appuyé de 1,5 px, cellules Barlow 600 alignées à droite, filet de 1 px entre lignes, première colonne collante. Les remarques sont de simples lignes séparées par des filets : icône d'alerte brune sans fond, texte encre 500 à 15 px.

### Mouvement
Changement de vue en fondu d'opacité seule (0,3 → 1 en 350 ms, `cubic-bezier(0.16, 1, 0.3, 1)`), sans transformation : le bouton principal fixe en dépend. Chevrons en rotation de 90° sur 200 ms. Tout est réduit à 0,01 ms sous `prefers-reduced-motion`.

## Do's and Don'ts

### Do:
- **Do** garder une seule surface sombre porteuse de chiffres par vue : le panneau anthracite à coins de 14 px.
- **Do** séparer les parties par des filets de 1 px et ranger tout ce qui n'est pas un chiffre clé dans une ligne repliée avec son résumé.
- **Do** composer chiffres, unités et libellés du panneau en Big Shoulders Display 700/800, et tout texte lu en Barlow 500/600/700.
- **Do** réserver l'ambre à l'anthracite, ou à un voyant cerclé d'encre sur la page claire.
- **Do** réserver le remplissage rouge tartan à l'action principale.
- **Do** coder les pieds en bleu (gauche) et vert (droit) partout, gris pour l'inconnu.
- **Do** garder des cibles tactiles d'au moins 44 px (48 px pour champs et boutons, 56 px pour l'action principale).
- **Do** marquer l'onglet actif par un trait ambre de 3 px, et le focus par un anneau net de 3 px (encre sur clair, ambre sur anthracite).

### Don't:
- **Don't** remettre des cartes blanches, des tuiles de chiffres ou une grille de cases : la page est une suite de lignes.
- **Don't** utiliser d'ombre portée floue ; la profondeur vient du contraste et des filets.
- **Don't** écrire en ambre sur fond clair, ni utiliser l'ambre comme couleur d'action.
- **Don't** utiliser le rouge tartan pour une donnée, un titre ou un décor.
- **Don't** écrire une phrase en Big Shoulders Display, ni mettre de surtitre en capitales au-dessus d'un titre de la page claire.
- **Don't** mettre une transformation (translate, scale) sur un conteneur de vue : le bouton principal fixe en dépend.
- **Don't** arrondir en pilule : les coins vont de 6 à 14 px, le cercle est réservé aux voyants et aux boutons de lecture.
