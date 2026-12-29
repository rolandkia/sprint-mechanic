---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

# Surface : application Sprint Vidéo (index.html)

Mode : Operate. Public : l'athlète sprinteur de club, autant sur téléphone au bord de la piste (iPhone SE) que sur ordinateur ensuite.
Tâche : vidéo → se désigner → distances (course, couloir, temps de passage) → analyse → lire ses chiffres, vérifier le suivi, revoir ses appuis, exporter.
Contraintes : site statique, même logique (js/app.js et ses identifiants), français, trois onglets conservés (Vidéo, Résultats, Conseils), lisible en plein soleil, hors ligne.
Demande de l'athlète pour cette refonte : une interface plus pratique, sur téléphone et sur ordinateur, couleurs comprises. Toujours valable : moins chargé, et surtout pas un tableau de bord plein de cases.

## Direction contract

THESIS : l'app se lit comme un dossard et se conduit d'un seul bouton. Les chiffres de la course sont écrits en noir sur blanc, en très grand, sur une feuille épinglée ; un bouton noir dit toujours la prochaine chose à faire et y emmène. Refuse le panneau sombre et l'ambre de la version précédente, et le va-et-vient entre la page et la vidéo.

OWN-WORLD : page blanche sans cartes ni ombres, séparée par des filets ; un seul objet dessiné, le dossard (trait noir de 2,5 px, bandeau jaune fluo, quatre trous d'épingle) ; chiffres et libellés du dossard en Big Shoulders Display, texte courant en Barlow ; noir pour ce qui agit, fluo pour ce qui est actif ou fait, toujours bordé ou surmonté de noir, rouge pour les erreurs seulement ; pied gauche bleu, pied droit orange, sur liseré noir dans la vidéo.

STORY : l'athlète ouvre sa vidéo, touche « Me désigner », la vidéo passe en grand, il touche sa vignette ; l'onglet des passages s'ouvre tout seul, il choisit 200 m, marque « Départ », fait défiler la molette, marque « Arrivée » ; « Lancer l'analyse » est sous son pouce. Puis il lit son temps sur le dossard, touche un appui de la frise et revoit l'image avec ses mesures.

FIRST VIEWPORT : à 375 × 548, l'aperçu de la vidéo et le bouton noir de la prochaine étape, sans défiler ; dans la vidéo en grand, l'image, la molette et les boutons du moment. Résultats : le dossard, chiffre vedette sur plus du tiers de la largeur, trois lignes dessous. À 1280 × 800, la vidéo, la fiche du pas, la lecture, les étapes et le bouton tiennent dans l'écran. Signature : le dossard, et le chiffre passé au surligneur quand une correction l'a changé.

FORM : direction choisie par l'athlète le 29 décembre 2026 devant trois directions montrées sur de vrais écrans de l'app (le panneau affûté, le dossard, la piste bleue).

FINISH : vérifié dans Chrome et dans le moteur de Safari à 375 × 548, 375 × 667, 667 × 331, 667 × 375, 1280 × 800 et 1600 × 1000, avec une vidéo en hauteur et une vidéo en largeur ; DESIGN.md décrit ce qui est livré.
