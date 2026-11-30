---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

# Surface : application Sprint Vidéo (index.html)

Mode : Operate. Public : l'athlète sprinteur, sur téléphone, au bord de la piste ou plus tard au calme.
Tâche : vidéo → désigner l'athlète → distances (temps de passage) → analyse → lire et revoir ses chiffres.
Contraintes : site statique, même logique (js/app.js et ses identifiants), français, lisible en plein soleil.

## Direction contract

THESIS : Sprint Vidéo devient une application de poche, une seule colonne de cartes blanches douces sur un fond chaud, où un seul orange veut toujours dire « touche ici ». Refuse l'outil de bureau à deux panneaux avec scène noire et le tableau de bord sportif noir à néon.

OWN-WORLD : fond sable chaud, cartes blanches à grands rayons et filet chaud, encre brun-noir, gris chauds ; police humaniste arrondie (Nunito) en 500/700/800, gros chiffres pour les temps ; un orange d'action réservé aux boutons, à l'onglet actif et au choix sélectionné, gris quand l'action est indisponible ; pieds en bleu et vert d'eau ; icônes dans de petits carrés arrondis ; retour d'appui en ressort.

STORY : l'athlète ouvre le lien à la piste, prend la vidéo dans sa pellicule, se touche au départ, marque départ et arrivée en faisant défiler, appuie sur « Lancer l'analyse » au pouce, puis lit « Ta course est analysée » : temps, vitesse, pas, fréquence, contact, tronçons, et touche un appui pour le revoir.

FIRST VIEWPORT : barre d'app (marque, nom, sous-titre) ; carte vidéo (vide : gros bouton « Choisir une vidéo » et « Voir un exemple » ; chargée : vidéo, gros boutons de lecture) ; cartes d'étapes dessous ; en bas, fixe : barre d'action orange « Lancer l'analyse » au-dessus d'une barre d'onglets Vidéo · Résultats · Conseils. Signature : cette barre au pouce dont le bouton se transforme (lancer → progression → voir mes résultats).

FORM : challenger digital-design-canon-warm-consumer-app-surface, préféré par l'athlète à la direction tirée (habillage télé), seed:b3692f8bee671f90.

FINISH : unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
