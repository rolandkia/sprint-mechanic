---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

# Surface : application Sprint Vidéo (index.html)

Mode : Operate. Public : l'athlète sprinteur de club, autant sur téléphone au bord de la piste que sur ordinateur ensuite.
Tâche : vidéo → se désigner → distances (course, couloir, temps de passage) → analyse → lire ses chiffres, vérifier le suivi, revoir ses appuis.
Contraintes : site statique, même logique (js/app.js et ses identifiants), français, trois onglets conservés (Vidéo, Résultats, Conseils), lisible en plein soleil.
Demande de l'athlète pour cette refonte : moins chargé (voir ses chiffres tout de suite), surtout pas un air de tableau de bord plein de cases.

## Direction contract

THESIS : les chiffres de la course s'affichent comme sur le panneau de la ligne d'arrivée : un seul panneau sombre, un chiffre en très grand, quelques lignes libellé-valeur, et tout le reste replié en lignes qui se déplient. Refuse la grille de tuiles de chiffres des applis de course et la pile de cartes de la version précédente.

OWN-WORLD : page claire gris-vert très pâle, sans cartes ni ombres, séparée par des filets ; un panneau anthracite mat aux coins peu arrondis qui porte les chiffres clés ; barre d'app et barre d'onglets anthracite ; chiffres et libellés du panneau en Big Shoulders Display (capitales espacées pour les libellés, chiffres très grands), texte courant en Barlow ; ambre lumineux pour les unités, les libellés du panneau, les voyants de confiance et l'onglet actif ; rouge tartan réservé à l'action principale ; pied gauche bleu, pied droit vert sur la vidéo, la frise et les graphiques.

STORY : l'athlète lance l'analyse, puis lit d'un coup d'œil son temps ou sa vitesse sur le panneau, avec trois lignes dessous ; il voit sous le panneau la frise de ses appuis, déplie « C'est bien toi partout ? » pour retirer un passage, voit le chiffre concerné rester allumé, et ne déplie technique, graphiques ou tableau que s'il en a besoin.

FIRST VIEWPORT : barre d'app anthracite (marque, nom, contexte de la course) ; juste dessous, le panneau : ligne d'épreuve en ambre avec les cinq voyants de confiance, chiffre principal sur plus du tiers de la largeur du téléphone, sa légende, puis trois lignes libellé-valeur séparées par des filets ; sous le panneau, la frise des appuis (traits bleus et verts à leur instant, trous hachurés) ; puis les parties repliées, une ligne chacune avec son résumé ; barre d'onglets anthracite en bas, onglet actif marqué d'un trait ambre. Sur ordinateur, le panneau reste collé à gauche et les parties se déplient à droite. Signature : le panneau, et le chiffre qui reste allumé en ambre quand une correction l'a changé.

FORM : direction tirée (quatrième de ma liste ordonnée : panneau d'affichage du stade), retenue par l'athlète devant la feuille de résultats, la signalétique et le standard des applis ; seed:020bd72885a608b9.

FINISH : unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
