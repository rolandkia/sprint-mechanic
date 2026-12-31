#!/bin/sh
# Refait les captures d'écran du README à partir de l'exemple simulé (jamais d'une vraie vidéo).
# Usage : lancer le site en local (npm start), puis  sh docs/captures.sh [http://localhost:8000]
set -e
BASE="${1:-http://localhost:8000}"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
cd "$(dirname "$0")/images"

shot() { # nom largeur hauteur adresse largeur_finale
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
    --window-size="$2,$3" --virtual-time-budget=8000 --screenshot="$PWD/$1" "$4" >/dev/null 2>&1
  sips --resampleWidth "$5" "$1" >/dev/null
  echo "$1"
}

# (Chrome sans interface ne descend pas sous 500 px de large : format téléphone un peu élargi.)
shot mobile-accueil.png 500 1082 "$BASE/" 600
shot mobile-resultats.png 500 1082 "$BASE/?demo" 600
shot ordinateur-resultats.png 1280 800 "$BASE/?demo" 1200
