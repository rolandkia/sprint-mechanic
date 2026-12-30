# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Un athlète sprinteur de club (100, 200, 400 m) qui analyse ses propres courses. Il filme (ou se fait filmer) avec un téléphone, souvent tenu à la main, puis regarde l'analyse soit au bord de la piste juste après la course (téléphone, plein soleil ou projecteurs le soir, entre deux répétitions), soit plus tard au calme, toujours sur téléphone. L'ordinateur reste possible mais n'est pas l'usage principal. Le lien peut circuler dans le club.

## Product Purpose

Transformer une vidéo de course filmée au téléphone en mesures de sprint utiles à l'entraînement, sans matériel (cellules, Freelap, Optojump) et sans envoyer la vidéo nulle part. Réussite : en quelques gestes au pouce, l'athlète voit sa vitesse, ses temps de passage, sa longueur et sa fréquence de pas, ses temps de contact, et peut revoir chaque appui sur la vidéo.

## Positioning

Analyse automatique appui par appui depuis une simple vidéo de téléphone, y compris en panoramique et zoom (mouvement de caméra compensé, athlète suivi parmi d'autres coureurs), distances calées sur des temps de passage à des repères connus. Tout s'exécute dans le navigateur : la vidéo ne quitte jamais l'appareil.

## Operating Context

- Flux : charger une vidéo → désigner l'athlète au départ (clic ou cadre) → donner les distances (temps de passage, ou plots au sol si caméra fixe) → lancer l'analyse (de quelques secondes à ~1 min 30) → lire les résultats, revoir les appuis sur la vidéo, exporter en CSV.
- Vidéos réelles : 30 à 240 i/s, portrait ou paysage, souvent compressées (WhatsApp), plusieurs coureurs, officiels au bord de la piste.
- Lecture en extérieur (forte luminosité) et le soir sous projecteurs ; usage d'une main, au pouce.

## Capabilities and Constraints

- Site statique (HTML/CSS/JS sans étape de construction), hébergé sur Vercel, dépôt GitHub `rolandkia/sprint-mechanic`.
- Squelette : MediaPipe Pose (CDN jsDelivr, modèle Google), exécuté dans le navigateur ; graphiques : Chart.js.
- Deux modes de distances : « caméra libre » (taille de l'athlète + temps de passage) et « caméra fixe + plots » (homographie de la piste).
- Mesures : appuis (pied gauche/droit), longueur et durée de pas, fréquence, vitesse par pas et par tronçon, temps de contact et de vol, temps de passage, export CSV.
- Limites connues : temps de contact approximatifs sous 100 i/s ; suivi perdu quand l'athlète est caché ; vue de face peu fiable pour les appuis lointains ; 3 000 images max par analyse.
- Langues : français et anglais. Celle du navigateur si c'est le français, sinon l'anglais ; le bouton « EN » / « FR » de la barre d'app en change.

## Brand Commitments

Nom : « Sprint Vidéo ». Ton : tutoiement, direct, vocabulaire d'athlétisme (appui, foulée, pas, temps de passage, couloir).

## Evidence on Hand

- Une course simulée intégrée (bouton « Voir un exemple ») : données synthétiques, à présenter comme telles.
- Vidéos d'essai réelles dans `samples/` (non publiées) : 200 m filmé des tribunes (50 i/s), sprint de nuit via WhatsApp (30 i/s).
- Aucune validation contre un chronométrage de référence à ce jour : ne pas afficher de garanties de précision non mesurées.

## Product Principles

1. Le pouce d'abord : chaque étape se fait d'une main sur un téléphone, au bord de la piste.
2. Les chiffres du sprinteur en premier : vitesse et temps de passage, longueur et fréquence, temps de contact.
3. Honnêteté des mesures : toujours dire d'où vient un chiffre (mesuré, estimé, calé sur les passages) et ses limites.
4. La vidéo reste chez l'athlète : aucun envoi, aucun compte.
5. Revoir pour comprendre : chaque chiffre renvoie à l'appui correspondant sur la vidéo.

## Accessibility & Inclusion

Lisibilité en plein soleil (contrastes élevés, chiffres grands) et cibles tactiles confortables pour un usage au pouce.
