---
name: Sprint Vidéo
description: Application de poche qui transforme une vidéo de course filmée au téléphone en mesures de sprint, lisible au pouce au bord de la piste.
colors:
  ground-sand: "#f6f1ea"
  card-white: "#ffffff"
  hairline: "#ece3d6"
  hairline-strong: "#dccfbd"
  field-cream: "#fbf8f3"
  ink: "#1f1b16"
  ink-2: "#6f655a"
  ink-3: "#b3a796"
  text-muted: "#7a6f63"
  action: "#d4420c"
  action-press: "#bd3a0a"
  action-ink: "#b53c0b"
  action-wash: "#fdeadf"
  disabled-fill: "#ebe3d8"
  disabled-text: "#8f8476"
  good: "#11805a"
  good-wash: "#e3f4ec"
  warn: "#a86a00"
  warn-wash: "#fff3d9"
  warn-text: "#4d3a12"
  critical-wash: "#fdecec"
  critical-text: "#7a1d1d"
  stage: "#1f1b16"
  series-left: "#2a78d6"
  series-right: "#1baf7a"
  viz-context: "#b3a796"
  viz-grid: "#f0e9df"
  viz-axis: "#dccfbd"
  calib-yellow: "#ffd34d"
typography:
  display:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "46px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontFeature: "\"tnum\""
  headline:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "19px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  number:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "28px"
    fontWeight: 800
    letterSpacing: "-0.02em"
    fontFeature: "\"tnum\""
  body:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.5
    fontFeature: "\"tnum\""
  button:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "16px"
    fontWeight: 800
  label:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "14px"
    fontWeight: 700
  caption:
    fontFamily: "Nunito, ui-rounded, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "13px"
    fontWeight: 700
rounded:
  pill: "999px"
  card: "24px"
  note: "18px"
  video: "16px"
  inner: "14px"
  tile: "10px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  card: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.card-white}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "56px"
  button-primary-hover:
    backgroundColor: "{colors.action-press}"
  button-primary-disabled:
    backgroundColor: "{colors.disabled-fill}"
    textColor: "{colors.disabled-text}"
  button-secondary:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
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
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "36px"
  chip-selected:
    backgroundColor: "{colors.action-wash}"
    textColor: "{colors.action-ink}"
  segment-selected:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.action-ink}"
    rounded: "{rounded.pill}"
    height: "40px"
  input-field:
    backgroundColor: "{colors.field-cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.inner}"
    padding: "0 14px"
    height: "48px"
  card:
    backgroundColor: "{colors.card-white}"
    rounded: "{rounded.card}"
    padding: "{spacing.card}"
  tabbar-tile:
    backgroundColor: "{colors.ground-sand}"
    rounded: "{rounded.tile}"
    width: "44px"
    height: "30px"
  tabbar-tile-active:
    backgroundColor: "{colors.action-wash}"
    textColor: "{colors.action-ink}"
  step-mark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.card-white}"
    rounded: "{rounded.pill}"
    size: "30px"
  step-mark-done:
    backgroundColor: "{colors.good}"
  note:
    backgroundColor: "{colors.warn-wash}"
    textColor: "{colors.warn-text}"
    rounded: "{rounded.note}"
    padding: "10px 14px 12px 10px"
---

# Design System: Sprint Vidéo

## Overview

**Creative North Star : « L'appli au pouce »**

Sprint Vidéo est une application de poche : une seule colonne de cartes blanches douces posées sur un fond sable chaud, où un seul orange veut toujours dire « touche ici ». La scène physique est l'athlète au bord de la piste, téléphone dans une main, en plein soleil ou sous les projecteurs ; le système est donc clair uniquement (`color-scheme: light`), à fort contraste, avec de gros chiffres et des cibles tactiles d'au moins 44 px.

La densité est celle d'une appli grand public : une idée par carte, des étapes numérotées qui se cochent, une barre d'action fixe au-dessus de la barre d'onglets. Le caractère vient de la police arrondie (Nunito en 800 pour tout ce qui compte), des rayons généreux, des icônes posées dans de petites tuiles arrondies et d'un retour d'appui en ressort. Les données parlent en bleu (pied gauche) et vert d'eau (pied droit), jamais en orange.

Rejeté explicitement par la direction : l'outil de bureau à deux panneaux avec scène noire, et le tableau de bord sportif noir à néon.

**Key Characteristics:**
- Clair uniquement, fond sable chaud, cartes blanches à 24 px de rayon, filet chaud et ombre douce.
- Un seul orange d'action, réservé à ce qui se touche ; indisponible = couleur retirée.
- Nunito 500/600/700/800, chiffres tabulaires partout, très gros chiffres pour les mesures.
- Barre au pouce persistante (signature) au-dessus d'une barre de 3 onglets à tuiles.
- Mouvement : ressort à l'appui, fondu en opacité seule entre vues, montée échelonnée des mesures.

## Colors

Une palette chaude et terreuse, presque sans couleur, où l'orange d'action et le code des pieds sont les seules teintes saturées.

### Primary
- **Orange piste** (action) : le remplissage du bouton principal et de la barre au pouce, la barre de progression, le bord du champ en focus, le bord de la zone de dépôt active. Rien d'autre n'est rempli d'orange.
- **Orange appuyé** (action-press) : survol et appui du bouton principal.
- **Orange texte** (action-ink) : texte de l'onglet actif, du choix sélectionné (puce, segment), des liens-boutons. Version plus sombre de l'orange pour rester lisible en texte.
- **Voile orange** (action-wash) : fond de l'onglet actif (tuile de la barre d'onglets, onglet d'en-tête), de la puce sélectionnée, du bouton secondaire enfoncé, de la zone de dépôt survolée.

### Secondary
- **Vert réussi** (good) : la pastille d'étape terminée et la coche des statuts « ok ». Sens unique : c'est fait.
- **Ambre note** (warn) et **Voile ambre** (warn-wash), texte **Brun note** (warn-text) : notes de prudence sur les mesures, icône d'alerte dans une tuile blanche ; drapeau d'alerte dans le tableau.
- **Voile erreur** (critical-wash) et **Rouge sombre** (critical-text) : messages d'erreur, préfixés « Erreur : » en 800.

### Tertiary (données)
- **Bleu pied gauche** (series-left) et **Vert d'eau pied droit** (series-right) : séries des graphiques, pastilles de pied dans le tableau. Sur la vidéo (fond sombre), l'overlay utilise des versions plus lumineuses de la même paire (#3d8bf0, #22c58b) dans `js/overlay.js`.
- **Gris contexte** (viz-context) : série de contexte et pied inconnu ; **viz-grid** pour la grille, **viz-axis** pour les axes.
- **Jaune repère** (calib-yellow) : uniquement les points de calibration (schéma et overlay).

### Neutral
- **Sable** (ground-sand) : fond de page, pistes de progression, segments, boutons ronds de lecture, lignes de passage.
- **Blanc carte** (card-white) : cartes, barre d'onglets, tuiles de note.
- **Filet** (hairline) et **Filet appuyé** (hairline-strong) : bordures de carte, séparateurs de mesures ; bordures de champs, de puces et du bouton secondaire.
- **Crème champ** (field-cream) : fond des champs au repos et survol des lignes de tableau.
- **Encre** (ink) : texte, bouton lecture plein, pastille d'étape à faire, marque. **Scène** (stage) a la même valeur, pour le cadre vidéo.
- **Encre 2** (ink-2) : texte secondaire, libellés, onglets inactifs. **Encre 3** (ink-3) : puces de liste, survol des bordures, texte désactivé du bouton secondaire. **text-muted** : texte discret des graphiques.

### Named Rules
**The Touche-ici Rule.** L'orange n'apparaît que sur ce qui se touche : bouton principal, onglet actif, choix sélectionné, lien, champ en focus, progression de l'action lancée. Jamais sur une donnée, un titre ou une décoration.

**The Couleur-retirée Rule.** Une action indisponible perd sa couleur (fond disabled-fill, texte disabled-text, plus d'ombre) ; elle ne devient jamais un orange pâle.

**The Deux-pieds Rule.** Pied gauche en bleu, pied droit en vert d'eau, partout (vidéo, graphiques, tableau). Une donnée n'est jamais orange.

## Typography

**Display Font:** Nunito (avec ui-rounded, system-ui, -apple-system, « Segoe UI », sans-serif)
**Body Font:** Nunito, même pile.

**Character:** Une seule famille humaniste arrondie, amicale mais ferme ; la hiérarchie vient du poids (500 pour lire, 700 pour libeller, 800 pour tout ce qui compte) et de la taille des chiffres. Chiffres tabulaires sur toute la page (`font-variant-numeric: tabular-nums`).

### Hierarchy
- **Display** (800, 46 px, interlignage 1, -0.02em) : la mesure vedette des résultats (le temps). 40 px sous 380 px de large.
- **Headline** (800, 28 px, 1.2, -0.01em) : titres de vue (« Ta course est analysée » à 26 px, intro, article). 34 px pour l'intro au-delà de 960 px, 25 px sous 380 px.
- **Title** (800, 19 px) : titres d'étape et de carte.
- **Number** (800, 28 px, -0.02em) : valeurs des mesures ; unité à 16 px/700 en encre 2.
- **Body** (500, 16 px, 1.5) : texte courant ; aides à 15 px en encre 2, largeur max 62ch.
- **Button** (800, 16 px ; 18 px sur le bouton principal).
- **Label** (700, 14 px) : libellés de champ, puces, liens-boutons, temps de lecture.
- **Caption** (700, 13 px) : en-têtes de tableau, libellés de la barre d'onglets, sous-titre de marque (600).

### Named Rules
**The Gros-chiffres Rule.** Une mesure se lit d'un coup d'œil au soleil : valeur en 800, au moins 28 px, unité plus petite et grise à côté.

**The Poids-pas-casse Rule.** La hiérarchie se fait par le poids et la taille ; pas de capitales espacées, pas de surtitre au-dessus des titres.

## Layout

Téléphone d'abord : une colonne de cartes avec une gouttière de 16 px (10 px sous 380 px), largeur max 1180 px, espacement entre cartes de 12 px. Les cartes ont 20 px de marge intérieure (16 px sous 380 px). Le bas de l'écran est réservé : barre d'onglets fixe de 64 px (plus la zone sûre), et au-dessus, quand une vidéo est chargée, la barre au pouce fixe, adoucie vers le haut par un dégradé du sable ; la colonne d'étapes laisse 84 px de place dessous.

À partir de 960 px : la barre d'onglets du bas disparaît au profit d'onglets en pilule dans la barre d'app (collante) ; la vue Vidéo passe en deux colonnes (vidéo collante à gauche, étapes de 380 px à droite) et la barre au pouce redevient un bouton statique en fin d'étapes ; la vue Résultats passe en résumé collant de 380 px à gauche et graphiques en deux colonnes à droite (le graphique large prend toute la ligne). Écart de 16 px entre colonnes.

Rythme d'espacement observé : 4, 8, 12, 16, 20, 24 px.

## Elevation & Depth

Hybride doux : les cartes blanches se détachent du sable par un filet chaud et une ombre courte et diffuse, teintée d'encre. Seuls les éléments fixes au-dessus du contenu (barre au pouce, carte de progression) montent d'un cran. Le bouton principal porte une lueur orange sous lui.

### Shadow Vocabulary
- **Carte** (`box-shadow: 0 1px 2px rgba(31, 27, 22, 0.05), 0 10px 28px -18px rgba(31, 27, 22, 0.28)`) : toutes les cartes, l'état vide.
- **Soulevé** (`box-shadow: 0 2px 4px rgba(31, 27, 22, 0.08), 0 16px 32px -12px rgba(31, 27, 22, 0.32)`) : barre au pouce et carte de progression fixées en bas.
- **Lueur action** (`box-shadow: 0 6px 16px -8px rgba(212, 66, 12, 0.7)`) : sous le bouton principal ; retirée quand il est indisponible.
- **Segment choisi** (`box-shadow: 0 1px 3px rgba(31, 27, 22, 0.12)`) : la pastille blanche du segment sélectionné.

### Named Rules
**The Ombre-douce Rule.** Les ombres sont floues, courtes, teintées d'encre brune ; jamais d'ombre dure décalée ni d'ombre noire pure.

## Shapes

Tout est arrondi. Pilules (999 px) pour tout ce qui se touche en ligne : boutons, puces, segments, onglets. Cartes à 24 px (20 px sous 380 px), notes à 18 px, cadre vidéo à 16 px, champs et lignes intérieures à 14 px, tuiles d'icône à 9–10 px, pastilles d'étape et boutons de lecture en cercle. Icônes en trait de 2 px, extrémités et angles arrondis, 24 px par défaut (20 dans les boutons, 18 dans les tuiles de note).

## Components

### Buttons
Tactiles et francs, en pilule, avec un ressort à l'appui.
- **Shape:** pilule (999 px), bordure de 1,5 px.
- **Primary:** remplissage orange, texte blanc 800 à 18 px, hauteur 56 px, lueur orange dessous. Survol : orange appuyé. Indisponible : fond disabled-fill, texte disabled-text, sans ombre, curseur interdit.
- **Secondary:** blanc, texte encre, bordure filet appuyé, hauteur 48 px ; survol : bordure encre 3. Enfoncé (`aria-pressed`) : voile orange, bordure orange, texte orange.
- **Quiet:** sans fond, texte encre 2, 44 px.
- **Appui:** `scale(0.97)` en 80 ms, retour en ressort `cubic-bezier(0.34, 1.4, 0.5, 1)` sur 400 ms.
- **Boutons ronds de lecture:** cercles de 44 px sur sable ; le grand (56 px) est plein encre, icône blanche ; appui `scale(0.92)`.
- **Lien-bouton:** texte orange 700 à 14 px, souligné (décalage 3 px).

### Chips (puces et segments)
- **Puce:** pilule de 36 px, bordure 1,5 px filet appuyé, texte encre 2 en 700. Sélectionnée : voile orange, bordure transparente, texte orange.
- **Segment:** piste sable en pilule avec 4 px de marge ; l'option choisie est une pastille blanche de 40 px à texte orange avec une ombre légère.

### Cards / Containers
- **Corner Style:** 24 px.
- **Background:** blanc sur sable.
- **Shadow Strategy:** ombre « Carte » (voir Elevation & Depth).
- **Border:** filet de 1 px.
- **Internal Padding:** 20 px (12 px pour la carte vidéo).
- **Lignes intérieures:** passages et schéma de calibration sur fond sable, 14 px de rayon.

### Inputs / Fields
- **Style:** 48 px de haut, fond crème, bordure 1,5 px filet appuyé, rayon 14 px, texte 700 à 16 px en chiffres tabulaires ; liste déroulante avec chevron gris.
- **Focus:** bordure orange, fond blanc. Anneau de focus clavier global : 3 px orange à 45 %, décalé de 2 px.
- **Disabled:** opacité 0,55.

### Navigation
- **Téléphone:** barre d'onglets fixe en bas, blanche, filet en haut, 3 entrées (Vidéo · Résultats · Conseils). Chaque icône est dans une tuile arrondie de 44×30 px sur sable ; l'onglet actif passe la tuile en voile orange et le libellé (700, 13 px) en orange texte ; appui : tuile à `scale(0.9)` en ressort.
- **≥ 960 px:** onglets en pilule de 38 px dans une gélule blanche à filet, dans la barre d'app collante ; actif : voile orange, texte orange.

### Barre au pouce (signature)
Barre d'action fixe juste au-dessus de la barre d'onglets, présente dès qu'une vidéo est chargée. Son bouton principal en pleine largeur suit le cycle : « Lancer l'analyse » → carte de progression (texte 700, piste sable de 8 px, remplissage orange, lien « Annuler ») → « Voir mes résultats » → « Relancer l'analyse » quand les réglages ont changé. Elle porte l'ombre « Soulevé » ; indisponible, elle perd sa couleur. Sur grand écran, elle se range en fin de colonne d'étapes, sans dégradé ni ombre soulevée.

### Étapes numérotées
Chaque étape (1 à 4) est une carte dont le titre est précédé d'une pastille ronde de 30 px, encre pleine avec le chiffre en blanc 800. Quand l'étape est remplie, la pastille passe au vert réussi et le chiffre laisse place à une coche qui apparaît en ressort.

### Mesures des résultats
Liste de lignes séparées par des filets : libellé 700 et sous-libellé gris à gauche, valeur en gros chiffres à droite ; la première (le temps) en Display. Les lignes montent de 8 px en fondu sur 600 ms, échelonnées de 50 ms.

### Notes de prudence
Pilules ambre (rayon 18 px) : une tuile blanche de 30 px à rayon 9 px porte l'icône d'alerte ambre, texte brun 600 à 15 px.

### Mouvement
Changement de vue : fondu d'opacité seule (0,3 → 1 en 350 ms, `cubic-bezier(0.16, 1, 0.3, 1)`), sans transformation, car une transformation sur la vue casserait le positionnement fixe de la barre au pouce. Tout est réduit à 0,01 ms sous `prefers-reduced-motion`.

## Do's and Don'ts

### Do:
- **Do** réserver l'orange d'action à ce qui se touche (bouton principal, onglet actif, choix sélectionné, lien, focus).
- **Do** retirer la couleur d'une action indisponible (fond disabled-fill, texte disabled-text, pas d'ombre).
- **Do** coder les pieds en bleu (gauche) et vert d'eau (droit) partout, avec le gris contexte pour l'inconnu.
- **Do** poser les cartes blanches à 24 px de rayon sur le sable, avec filet de 1 px et l'ombre « Carte ».
- **Do** afficher les mesures en Nunito 800, chiffres tabulaires, unité plus petite en encre 2.
- **Do** garder des cibles tactiles d'au moins 44 px (48 px pour champs et boutons, 56 px pour l'action principale).
- **Do** donner un ressort à l'appui (`cubic-bezier(0.34, 1.4, 0.5, 1)`) et animer les vues en opacité seule.
- **Do** placer les icônes de navigation et de note dans de petites tuiles arrondies.

### Don't:
- **Don't** créer un thème sombre ni une scène noire autour de l'interface : le système est clair uniquement ; seul le cadre vidéo est sombre.
- **Don't** utiliser l'orange pour une donnée, une série de graphique ou une décoration.
- **Don't** mettre une transformation (translate, scale) sur un conteneur de vue : la barre au pouce fixe en dépend.
- **Don't** utiliser d'ombre dure décalée ou d'ombre noire pure.
- **Don't** ajouter de surtitre en capitales espacées au-dessus des titres.
- **Don't** revenir à l'outil de bureau à deux panneaux sur téléphone ni au tableau de bord noir à néon.
