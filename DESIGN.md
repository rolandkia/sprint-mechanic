---
name: Sprint Vidéo
description: Les chiffres d'une course filmée au téléphone, écrits en noir sur blanc comme sur un dossard.
colors:
  ground: "#ffffff"
  soft: "#e9ebee"
  line: "#d9dce0"
  line-strong: "#a5abb3"
  ink: "#0b0c0e"
  ink-2: "#474c54"
  ink-3: "#767c85"
  text-muted: "#5f656e"
  press: "#2a2d33"
  lit: "#e3ff2b"
  lit-wash: "#f4ffb8"
  stage: "#0b0c0e"
  good: "#0f7a55"
  good-wash: "#dff2ea"
  warn: "#8f5b00"
  warn-wash: "#fff1cc"
  critical: "#b3261e"
  critical-wash: "#fbe6e4"
  critical-ink: "#8c1d18"
  foot-left: "#1f66d1"
  foot-right: "#d45b00"
  foot-left-video: "#4aa3ff"
  foot-right-video: "#ff9a2e"
  viz-context: "#767c85"
  viz-grid: "#e4e6ea"
  viz-axis: "#a5abb3"
typography:
  display:
    fontFamily: "\"Big Shoulders Display\", Barlow, system-ui, sans-serif"
    fontSize: "clamp(84px, 27vw, 124px)"
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: "0"
  bib-number:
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
  bib-label:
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
  hint:
    fontFamily: "Barlow, system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.5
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
  small: "8px"
  ctl: "10px"
  bib: "12px"
  sheet: "18px"
  round: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  gutter: "16px"
  lg: "22px"
  xl: "28px"
components:
  bib:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.bib}"
    padding: "0 18px 14px"
  bib-head:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
    typography: "{typography.bib-label}"
    padding: "10px 32px 9px"
  bib-unit:
    textColor: "{colors.ink-2}"
  number-changed:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
  appbar:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
  tab:
    textColor: "{colors.ink-2}"
    typography: "{typography.button}"
    rounded: "{rounded.small}"
    height: "40px"
  tab-active:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    typography: "{typography.button}"
    rounded: "{rounded.ctl}"
    padding: "0 20px"
    height: "54px"
  button-primary-hover:
    backgroundColor: "{colors.press}"
  button-secondary:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.ctl}"
    padding: "0 20px"
    height: "48px"
  button-secondary-pressed:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
  button-cue:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.ctl}"
    height: "54px"
  button-quiet:
    textColor: "{colors.ink-2}"
    typography: "{typography.button}"
    height: "44px"
  link-button:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
  chip:
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    rounded: "{rounded.small}"
    padding: "0 12px 0 10px"
    height: "36px"
  chip-selected:
    textColor: "{colors.ink}"
  segment-track:
    backgroundColor: "{colors.soft}"
    rounded: "{rounded.ctl}"
    padding: "4px"
  segment-selected:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
    rounded: "{rounded.segment}"
    height: "40px"
  input-field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ctl}"
    padding: "0 14px"
    height: "48px"
  step-mark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.mark}"
    size: "30px"
  step-mark-done:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
  runner-badge:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
    rounded: "{rounded.round}"
    size: "24px"
  mark-next:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.small}"
    height: "52px"
  mark-saved:
    backgroundColor: "{colors.lit}"
    textColor: "{colors.ink}"
    rounded: "{rounded.small}"
    height: "52px"
  wheel:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ctl}"
    height: "48px"
  step-board:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.ctl}"
    padding: "7px 12px 9px"
  verdict-ok:
    backgroundColor: "{colors.good-wash}"
    textColor: "{colors.good}"
    rounded: "{rounded.mark}"
    height: "28px"
  verdict-limite:
    backgroundColor: "{colors.warn-wash}"
    textColor: "{colors.warn}"
    rounded: "{rounded.mark}"
    height: "28px"
  verdict-surveiller:
    backgroundColor: "{colors.critical-wash}"
    textColor: "{colors.critical}"
    rounded: "{rounded.mark}"
    height: "28px"
  progress:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.bib}"
    padding: "12px 14px 14px"
---

# Design System: Sprint Vidéo

## Overview

**Creative North Star : « Le dossard »**

Sprint Vidéo écrit les chiffres d'une course comme on écrit un numéro de dossard : noir sur blanc, en très grand, lisible à dix mètres et en plein soleil. Un seul objet est dessiné, le dossard des résultats : une feuille blanche bordée de noir, un bandeau jaune fluo en tête, quatre trous d'épingle. Tout le reste est une page blanche découpée par des filets, sans cartes, sans ombres, sans surface sombre à part l'image de la vidéo. La scène est l'athlète au bord de la piste, téléphone dans une main, soleil sur l'écran ; d'où le contraste maximal, les gros chiffres et les cibles d'au moins 44 px.

Trois couleurs ont chacune un métier. Le noir agit : le bouton à toucher maintenant est noir, et il est seul. Le jaune fluo dit ce qui est choisi, actif ou fait : onglet ouvert, course choisie, étape terminée, repère marqué, chiffre qu'une correction vient de changer. Le rouge ne sert qu'aux erreurs. Les données parlent en bleu (pied gauche) et en orange (pied droit), une paire que les daltoniens distinguent aussi.

L'app guide : un seul bouton porte toujours la prochaine chose à faire, « Me désigner », puis « Marquer mes passages », puis « Lancer l'analyse », puis « Voir mes résultats ». Sur téléphone, tout se fait dans la vidéo en grand, sans jamais revenir à la page entre deux gestes.

Ce monde remplace « Le panneau du stade » (panneau anthracite, ambre, rouge tartan), à la demande de l'athlète : plus pratique, sur téléphone et sur ordinateur, couleurs comprises.

**Key Characteristics:**
- Page blanche sans cartes ni ombres, découpée par des filets de 1 px ; noir sur blanc à 19,6:1.
- Un seul objet dessiné : le dossard, trait noir de 2,5 px, bandeau fluo, quatre trous d'épingle.
- Big Shoulders Display 700/800 pour ce qu'un dossard porterait, Barlow 500/600/700 pour le reste ; chiffres tabulaires partout.
- Noir = agir ; jaune fluo = choisi, actif ou fait ; rouge = erreur ; bleu et orange = pieds gauche et droit.
- Un seul bouton noir par écran, qui porte la prochaine étape.
- Tout ce qui n'est pas un chiffre clé est une ligne repliée avec son résumé.

## Colors

Du noir, du blanc, et un jaune de brassard. Les couleurs des données sont à part.

### Primary
- **Encre** (ink) : le texte, et ce qui agit : bouton de la prochaine étape, repère à marquer maintenant, bouton lecture, trait du dossard, anneau de focus. **Encre survolée** (press) : le bouton noir sous la souris.

### Secondary
- **Jaune fluo** (lit) : bandeau du dossard, onglet ouvert, choix retenu d'un sélecteur, étape faite, repère marqué, voyant d'une option active, consigne pendant qu'on pointe, pastille d'un coureur, repère de la molette, grille des plots, remplissage de l'avancement, message de confirmation, chiffre changé par la dernière correction. Jamais seul : un trait ou un texte noir le borde ou le surmonte.
- **Voile fluo** (lit-wash) : fond passager, l'étape où l'app vient d'amener, le champ à remplir maintenant, la ligne de tableau survolée, la zone de dépôt survolée.

### Tertiary (données et états)
- **Bleu pied gauche** (foot-left, 5,4:1 sur blanc) et **Orange pied droit** (foot-right, 4,0:1) : frise, graphiques, pastilles du tableau et de la fiche. Assez pour un tracé, jamais pour du texte. Sur l'image, la même paire en plus lumineux (foot-left-video, foot-right-video), toujours sur un liseré noir. Écart vérifié pour les trois daltonismes (ΔE 27 au moins).
- **Gris contexte** (viz-context) : pied inconnu, série de contexte ; **viz-axis** et **viz-grid** pour les axes et la grille.
- **Vert réussi** (good, good-wash) : verdict technique « ok » seulement. Une étape faite est fluo, pas verte.
- **Brun prudence** (warn, warn-wash) : icône des remarques, vignette douteuse, verdict « à la limite », alerte « vidéo ralentie ».
- **Rouge alerte** (critical, critical-wash, critical-ink) : message d'erreur et verdict « à surveiller ».

### Neutral
- **Blanc** (ground) : la page, le dossard, les champs, les barres.
- **Gris doux** (soft) : fond des sélecteurs, boutons ronds secondaires, notes, bouton principal indisponible.
- **Filet** (line) entre deux lignes d'une liste ; **Filet appuyé** (line-strong) entre deux étapes ou deux parties.
- **Encre 2** (ink-2, 8,6:1) : texte secondaire. **Texte discret** (text-muted, 5,9:1) : références, graduations. **Encre 3** (ink-3, 4,2:1) : bords de champ et tracés, jamais du texte.
- **Noir de scène** (stage) : le fond autour de l'image. **Verre** (`rgba(11, 12, 14, 0.8)`) : commandes posées sur la vidéo, texte blanc.

### Named Rules
**The Fluo-avec-du-noir Rule.** Le fluo se voit à peine sur le blanc (1,1:1) : il est toujours un fond sous un texte noir, ou une forme cernée de noir. Jamais un texte fluo sur blanc, jamais un trait fluo nu.

**The Noir-qui-agit Rule.** Un seul bouton plein noir par écran (la lecture mise à part), et il porte la prochaine chose à faire. Quand le repère à marquer est à l'écran, c'est lui qui est noir et le bouton guidé s'efface. Les autres actions sont cernées de noir ou soulignées ; ce qui est choisi est fluo.

**The Rouge-des-erreurs Rule.** Le rouge veut dire que quelque chose ne va pas. Jamais un bouton, un lien ni un décor.

**The Deux-pieds Rule.** Pied gauche en bleu, pied droit en orange, partout : vidéo, frise, graphiques, tableau, vidéo exportée. Aucune autre information ne prend ces deux teintes.

**The Liseré-noir Rule.** Tout ce qui est dessiné sur la vidéo (squelette, appuis, repères, angles, grille des plots) porte un liseré noir : l'image peut être une piste rouge, une pelouse ou un panneau blanc.

## Typography

**Display Font:** Big Shoulders Display (avec Barlow, system-ui, sans-serif)
**Body Font:** Barlow (avec system-ui, -apple-system, « Segoe UI », sans-serif)

**Character:** Une étroite de dossard pour les chiffres, une grotesque technique pour ce qu'on lit. La première ne sert jamais à écrire une phrase ; la seconde ne porte jamais un chiffre clé. Chiffres tabulaires sur toute la page.

### Hierarchy
- **Display** (800, `clamp(84px, 27vw, 124px)`, interlignage 0,86 ; 116 px à partir de 960 px) : le chiffre vedette du dossard, aligné à gauche, son unité en encre 2 à 30 px.
- **Bib number** (800, 38 px, interlignage 1) : valeurs des lignes du dossard ; unité à 19 px/700 en encre 2.
- **Number** (800, 28 px) : mesures secondaires et technique. Sur la fiche du pas : 24 px (21 px dans la vidéo en grand).
- **Bib label** (700, 16 px, 0,12em, capitales) : libellés des lignes du dossard ; le nom de la course est à 15 px, sur deux lignes au plus.
- **Table head** (700, 13 px, 0,1em, capitales) : en-têtes de tableau, libellés de l'export. Même famille pour le numéro d'étape (800, 17 px) et le temps écrit sur la molette.
- **Headline** (Barlow 700, 28 px, 1,2 ; 34 px pour l'intro à partir de 960 px, 26 px sous 380 px) : titres de vue.
- **Title** (Barlow 700, 18 px, 1,3) : titres d'étape et de partie repliée ; 16 px pour un graphique ou un repère technique.
- **Body** (Barlow 500, 16 px, 1,5) : texte courant ; aides et remarques à 15 px, largeur max 62ch (66ch dans les conseils).
- **Button** (Barlow 700, 16 px ; 18 px sur le bouton principal).
- **Label** (Barlow 700, 14 px) : libellés de champ, options, liens-boutons, temps de lecture.
- **Caption** (Barlow 600 ou 500, 13 à 14 px, encre 2) : résumés des lignes repliées, légende de la frise, raccourcis.

Rien sous 12 px.

### Named Rules
**The Voix-du-dossard Rule.** Big Shoulders Display est réservée à ce qu'un dossard ou une feuille de résultats porterait : chiffres, unités, libellés courts en capitales espacées, en-têtes de colonnes, numéros. Dès qu'il y a une phrase, c'est Barlow.

**The Capitales-au-dossard Rule.** Les capitales espacées restent sur le dossard, la fiche du pas et les en-têtes de tableau. Ailleurs, les titres sont en Barlow, en bas de casse, sans surtitre.

## Layout

Téléphone d'abord, et d'abord un petit : l'écran de référence est un iPhone SE dans Safari (375 × 548). Gouttière de 16 px (12 px sous 380 px, 24 px sur ordinateur). La page n'a pas de boîtes : une suite de lignes séparées par des filets. Rien ne déborde dès 320 px de large, la largeur du même iPhone en « Affichage agrandi ». Les colonnes d'une grille sont en `minmax(0, …)` : un graphique dessiné téléphone couché doit pouvoir rétrécir quand on le redresse, sinon il élargit la page.

**Téléphone, la page.** Barre d'app, aperçu de la vidéo, bouton de la prochaine étape fixé au-dessus des onglets. L'aperçu ne sert qu'à se repérer : le toucher l'ouvre en grand. Les étapes numérotées sont dessous, celle à faire est dépliée. Pendant l'analyse, il ne reste que la vidéo, l'avancement et « Annuler », côte à côte si le téléphone est couché.

**Téléphone, la vidéo en grand** (`.stage.fs`). C'est là que tout se fait. En haut, fermer et les onglets « Toi », « Passages » (ou « Plots »), « Affichage » ; quand on pointe, la consigne prend leur place et la lecture s'efface devant le zoom. L'image, le curseur, la molette. En bas, une seule suite de boutons, et « Lancer l'analyse » dès que c'est possible. Trois agencements :
- vidéo en largeur, téléphone debout : l'image en haut, les commandes dessous ;
- vidéo en hauteur, téléphone debout (`.tall`) : l'image garde la hauteur, les boutons se rangent dans une colonne de 142 px au moins à sa droite ;
- téléphone couché : l'image à gauche, les commandes dans une colonne de 300 à 350 px à droite, « fermer » sur l'image. En relecture, la fiche du pas remplit la colonne : les options passent sous l'image, ou à gauche d'une vidéo en hauteur.

Une liste de boutons plus longue que l'écran s'estompe sur ses 14 derniers pixels pour montrer qu'elle continue, et seulement dans ce cas.

**Ordinateur** (dès 960 px). Onglets dans la barre d'app collante. Vidéo collante à gauche, étapes sur 360 à 440 px à droite, le bouton de la prochaine étape collé en bas de la colonne. À 1280 × 800, la vidéo, la fiche du pas, la lecture, les options et le bouton tiennent sans défiler (`--rest` réserve leur place). Pendant qu'on se désigne, les vignettes de 72 px prennent la place des options ; pendant l'analyse, la lecture est grisée. Dès 1180 px, une vidéo en hauteur prend toute la hauteur et ses commandes se rangent à sa droite. Contenu jusqu'à 1560 px de large. Résultats : dossard collant à gauche (380 à 440 px), parties repliées à droite. Dans une fenêtre de moins de 805 px de haut, il est plus haut qu'elle : il défile avec la page.

**Résultats.** Le dossard, « Revoir mes appuis » et « Exporter la vidéo annotée », la frise des appuis, les mesures secondaires, les remarques, puis les parties repliées (62 px de haut au minimum, titre et résumé, chevron).

Rythme : 4, 8, 12, 16, 22, 28 px.

## Elevation & Depth

Aucune ombre portée. La profondeur se lit par le trait : 2,5 px pour le dossard et la fenêtre d'export, 2 px pour les barres, la fiche du pas, la molette et l'avancement, 1,5 px pour les contrôles, 1 px pour les filets.

### Shadow Vocabulary
Les `box-shadow` qui subsistent sont des traits ou des aplats nets, sans flou, sauf le dernier.
- **Trait de barre** (`inset 0 -2px 0 var(--ink)`) : sous la barre d'app.
- **Cerne d'étape faite** (`inset 0 0 0 2px var(--ink)`) : autour de la pastille fluo.
- **Débord surligné** (`0 0 0 5px var(--lit)`) : le surligneur dépasse le chiffre changé.
- **Cerne de doute** (`0 0 0 3px var(--warn)`) : vignette de suivi à vérifier.
- **Fond de bouton collé** (`0 10px 0, 0 -6px 6px var(--ground)`) : détache « Lancer l'analyse » de la liste qui défile dessous.

### Named Rules
**The Sans-ombre Rule.** Rien ne flotte. Une surface se distingue par un trait ou par un filet, jamais par une ombre floue.

## Shapes

Coins peu arrondis, d'autant plus petits que l'objet est petit : 12 px pour le dossard, l'avancement et la zone de dépôt ; 10 px pour les boutons, les champs, la fiche du pas, la molette et la vidéo ; 8 px pour les options, les vignettes, les repères et l'onglet ouvert ; 7 px pour le segment choisi ; 6 px pour les pastilles d'étape et les verdicts. La feuille d'export, sur téléphone, a deux coins de 18 px en haut. Le cercle est réservé aux voyants, aux pastilles, aux boutons de lecture et au curseur.

Icônes en trait de 2 px à bouts ronds, 24 px par défaut (20 px dans les boutons et chevrons). La marque est un carré fluo cerné de noir, barré de deux traits de foulée ; sur l'écran d'accueil d'un téléphone, l'icône est fluo jusqu'aux bords.

## Components

### Le dossard (signature)
Feuille blanche, trait noir de 2,5 px, coins de 12 px. En tête, un bandeau fluo souligné du même trait : le nom de la course en capitales et, à droite, « Confiance » et ses cinq voyants noirs. Quatre trous d'épingle, deux dans le bandeau, deux en bas, dessinés en dégradé radial. Dessous, le chiffre vedette en Display, sa légende, puis des lignes libellé-valeur séparées par des filets appuyés et alignées sur la ligne de base. Une ligne de contexte en 13 px ferme le dossard. Les lignes entrent en fondu montant de 8 px sur 600 ms, échelonnées de 50 ms. La vidéo exportée porte le même objet : bandeau fluo pour le chrono et le pas, chiffres noirs sur blanc.

### Le chiffre surligné
Un chiffre que la dernière correction a changé est passé au surligneur jusqu'au prochain calcul : fond fluo qui déborde de 5 px, texte noir, en fondu de 500 ms. Sur la page comme sur le dossard.

### Le bouton de la prochaine étape
Un seul bouton noir, dont le texte dit quoi faire (« Indiquer la cadence », « Me désigner », « Marquer mes passages », « Marquer mon 2e passage », « Placer mes 4 plots », « Lancer l'analyse », « Voir mes résultats », « Relancer l'analyse ») et qui y emmène. Sous lui, souligné, le moyen de s'en passer (« Analyser sans passages »).

Pendant qu'on pointe sur la vidéo, il devient la consigne (`.cue`) : fluo cerné de noir, sans action (« Touche-toi sur la vidéo », « Touche les 4 plots sur la vidéo », « Touche 4 lignes sur la vidéo »), avec « Annuler » à côté. Dans la vidéo en grand, il s'efface dans l'onglet où l'étape se fait : le repère à marquer y porte le noir.

### Buttons
- **Shape:** coins de 10 px, bordure de 1,5 px.
- **Primary:** plein encre, texte blanc 700 à 18 px, 54 px de haut. Un seul par écran. Indisponible : gris doux, texte encre 2.
- **Secondary:** fond blanc, bordure et texte encre, 48 px. Enfoncé (`aria-pressed`) : fluo. Deux exceptions pendant un geste : « Annuler » reste blanc, « Terminé » est noir.
- **Quiet:** sans fond ni bordure, texte encre 2, 44 px.
- **Lien-bouton:** texte encre 700 à 14 px, souligné de 1,5 px, 44 px de haut au doigt.
- **Boutons ronds de lecture:** cercles de 44 px sur gris doux ; « lecture » plein encre. ◀ et ▶ maintenus font défiler les images.
- **Double toucher:** un repère marqué ou retiré, une désignation ou un lancement change les boutons sous le doigt ; les touchers sont alors ignorés 400 ms (1 s au lancement), sauf sur la lecture. C'est l'instant où le doigt se pose qui compte : un téléphone lent peut traiter le toucher bien plus tard. Deux touchers rapprochés n'agrandissent pas la page, sur un bouton ou dans la vue Vidéo ; pincer reste possible.
- **Appui:** `scale(0.97)` en 80 ms, retour en ressort `cubic-bezier(0.34, 1.4, 0.5, 1)` sur 400 ms.
- **Survol:** à la souris seulement (`@media (hover: hover)`) ; au doigt il resterait allumé.
- **Focus:** anneau encre de 3 px, décalé de 2 px.

### Chips (options et segments)
- **Option à voyant:** 36 px (44 px au doigt), coins de 8 px, bordure filet appuyé ; un voyant rond de 11 px. Active : bordure et texte encre, voyant fluo cerné d'encre. Sert à l'affichage et à « Peloton serré », sous les vignettes des coureurs, sur la ligne de l'aide (au-dessus des vignettes, téléphone couché).
- **Segments:** piste gris doux ; le choix retenu est un pavé fluo cerné d'encre (2 px), coins de 7 px. Servent aussi d'onglets dans la vidéo en grand, avec une coche quand l'étape est faite.
- **Verdict:** étiquette de 28 px avec icône : vert, brun ou rouge sur son voile.

### Repères de passage
À marquer : bouton cerné de noir, nom et distance (« Arrivée, 200 m ») ; le prochain est plein noir (`.next`). Marqué : le même en fluo, avec son temps ; le toucher y ramène la vidéo, la croix le retire. Un repère garde sa place une fois marqué. Deux repères ne se marquent pas au même instant : un message dit d'avancer la vidéo, et le premier reste. Seuls les repères qui restent à marquer sont proposés, le départ, puis l'arrivée, puis la sortie du virage. Sans course choisie, on tape la distance : le champ à remplir est cerné de 2 px sur voile fluo, et le bouton dit ce qu'il marque (« Marquer 60 m ici »).

### La molette
Une règle graduée, un trait par image, qui glisse sous un repère noir sur fond fluo ; 10 px de doigt pour une image, un trait plus haut toutes les 5 et 10 images, le temps écrit au-dessus. Elle a des crans : l'image change à 8 px du cran précédent, et pas à 5, pour qu'un pouce qui tremble ou se lève n'en change pas ; entre deux, la règle résiste, puis saute avec l'image. Au doigt seulement. À la souris, les raccourcis du clavier sont écrits à cet endroit (← → image par image, Espace lecture, + − zoom).

### Lignes repliées (étapes et parties)
Pas de carte : un `details` entre deux filets appuyés. En-tête d'étape : pastille de 30 px (numéro blanc sur encre ; faite : coche noire sur fluo cerné), titre, résumé gris tronqué à droite, chevron. En-tête de partie : titre et résumé empilés.

### Inputs / Fields
- **Style:** 48 px de haut, fond blanc, bordure 1,5 px encre 3, coins de 10 px, texte Barlow 700 à 16 px (pas moins : Safari zoomerait).
- **Hover / Focus:** bordure encre, doublée en saisie.
- **Disabled:** opacité 0,55.
- **Curseur de temps:** piste de 6 px, zone analysée plus foncée, pouce rond blanc cerné d'encre, traits noirs pour les passages.

### Sur la vidéo
Pastilles fluo numérotées pour les coureurs trouvés, les mêmes sur leurs vignettes. Squelette de 3,5 px en bleu, orange et blanc sur un liseré noir de 7 px ; angles et distances en fluo, liserés aussi. Zone d'obstacle hachurée. Grille des plots en fluo, un trait par mètre, sur le même liseré. Confirmation d'un repère : une étiquette fluo en bas de l'image, quelques secondes.

### Fiche du pas
Sous l'image, ou à sa droite pour une vidéo en hauteur : cadre noir de 2 px, l'appui et son pied en titre, puis les mesures du pas. Sa largeur vient de la vidéo, jamais de ses cases.

### Navigation
- **Barre d'app:** blanche, soulignée de noir ; marque, nom, contexte de la course.
- **Téléphone:** barre d'onglets blanche fixe, 3 entrées, icône au-dessus du libellé ; l'icône de l'onglet ouvert est posée sur un pavé fluo de 48 × 30 px.
- **≥ 960 px:** onglets de 40 px dans la barre d'app ; ouvert : fond fluo, texte encre.

### Avancement de l'analyse
Cadre noir de 2 px, texte 700 à 15 px (« Image 120 / 640 · encore 8 s »), « Annuler » souligné, piste de 12 px cernée de noir et remplie de fluo. Dessous, ce qu'on peut faire en attendant : « Ce n'est pas toi ? Touche-toi sur la vidéo. »

### Tableau et remarques
Tableau sans cadre : en-têtes en capitales sous un trait encre de 2 px, cellules Barlow 600 alignées à droite, première colonne collante. Toucher une ligne ouvre la vidéo à cet appui. Remarques : de simples lignes, icône brune, texte encre à 15 px.

### Mouvement
Changement de vue en fondu d'opacité seule (0,3 → 1 en 350 ms, `cubic-bezier(0.16, 1, 0.3, 1)`), sans transformation : le bouton principal fixe en dépend. Tout est réduit à 0,01 ms sous `prefers-reduced-motion`.

## Do's and Don'ts

### Do:
- **Do** garder le blanc et le noir pour presque tout, et un seul dossard par vue.
- **Do** donner au fluo un texte ou un trait noir, toujours.
- **Do** faire dire au bouton noir la prochaine chose à faire, et l'y emmener.
- **Do** faire tenir chaque geste dans la vidéo en grand sur téléphone, sans retour à la page.
- **Do** coder les pieds en bleu (gauche) et orange (droit) partout, gris pour l'inconnu, et poser un liseré noir sous tout ce qui est dessiné sur l'image.
- **Do** composer chiffres, unités et libellés du dossard en Big Shoulders Display 700/800, et tout texte lu en Barlow.
- **Do** garder des cibles d'au moins 44 px au doigt (48 px pour champs et boutons, 54 px pour l'action principale).
- **Do** écrire les libellés comme on se parle au bord de la piste, avec le verbe de ce qui va se passer (« Marquer 0 m ici », « Me désigner »).
- **Do** vérifier à 375 × 548, 375 × 667, 667 × 331, 667 × 375, 1280 × 800 et 1600 × 1000, avec une vidéo en hauteur et une vidéo en largeur.

### Don't:
- **Don't** remettre des cartes, des tuiles de chiffres ou une grille de cases : la page est une suite de lignes.
- **Don't** écrire en fluo sur blanc, ni tracer en fluo sans noir.
- **Don't** utiliser le rouge pour un bouton, un lien ou un décor.
- **Don't** mettre deux boutons noirs sur un même écran, ni noircir ce qui est seulement choisi : c'est le métier du fluo.
- **Don't** utiliser d'ombre portée floue ; la profondeur vient du trait.
- **Don't** écrire une phrase en Big Shoulders Display, ni mettre de surtitre en capitales au-dessus d'un titre de la page.
- **Don't** mettre une transformation (translate, scale) sur un conteneur de vue : le bouton principal fixe en dépend.
- **Don't** cacher une commande au survol : au doigt, elle n'existerait pas.
