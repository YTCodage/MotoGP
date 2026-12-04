# 🏍️ MotoGP™ 3D — Grand Prix Championship

Jeu de simulation et de course MotoGP en 3D jouable directement dans votre navigateur Web, développé avec **Three.js** et **Web Audio API**.

![MotoGP 3D](https://raw.githubusercontent.com/YTCodage/Blocraft/main/assets/favicon.svg)

## 🌟 Fonctionnalités

- **Prototypes 1000cc officiels** : Modèles 3D détaillés avec ailerons aéro (*winglets*), disques de frein en carbone, échappement titane bleui et pilote articulé.
- **Pilotage réaliste & sensations fortes** :
  - Inclinaison jusqu'à **70°**, avec risque de chute qui augmente à l'angle extrême et quand l'adhérence baisse.
  - Étincelles qui fusent du slider de genou sur le bitume.
  - Vitesse de pointe dépassant les **355 km/h** sur les longues lignes droites.
  - Aspiration aérodynamique (*slipstream / drafting*) pour doubler au freinage.
  - Système de récupération d'énergie **KERS / Boost Nitro**.
- **3 Circuits réels modélisés** :
  1. 🇫🇷 **Circuit Bugatti Le Mans** (Courbe Dunlop, La Chapelle, Musée)
  2. 🇮🇹 **Autodromo del Mugello** (Ligne droite de 1.1 km à 355 km/h, Arrabbiata)
  3. 🇪🇸 **Circuit Ricardo Tormo Valencia** (Amphithéâtre stadium)
- **8 Écuries & Pilotes officiels** : Bagnaia (#63), Quartararo (#20), Marc Márquez (#93), Martín (#89), Binder (#33), Espargaró (#41), Bezzecchi (#72), Acosta (#31).
- **Moteur Audio procédural** : Rugissement de moteur 4-temps V4 haute fidélité, détonations au passage des rapports (*quickshifter*), sifflement du vent et crissement de pneus.
- **Rendu de course cinéma** : Éclairage ACES, textures calibrées en sRGB, carénages vernis à reflets, feu stop dynamique et ombres douces.
- **Pilote animé & chutes visuelles** : Le pilote accompagne l’inclinaison; en cas de chute, la moto glisse, projette des étincelles et de la poussière, avec secousse caméra et impact sonore.
- **Commentateur & coach vocal** : Annonces de départ, météo, tours, chutes et arrivée; demande un conseil contextuel à Marc depuis la radio HUD. Voix françaises de synthèse fournies par le navigateur, avec sous-titres si la synthèse vocale n’est pas disponible. La voix de Marc est générique, pas une imitation de Marc Márquez.
- **Caméras pilotables** : Première et troisième personne, travelling latéral et réglage du recul par molette, glisser-déposer, touches ou commandes HUD.
- **Météo changeante & stratégie** : Une averse peut tomber sans prévenir; les slicks perdent de l'adhérence sur piste mouillée et le risque de chute augmente.
- **Pit lane / garage** : Huit boxes visuels près du départ/arrivée; à moins de 45 km/h, change d'écurie/moto ou passe des slicks aux pneus pluie avec `B`.
- **Week-end de Grand Prix** : Réglages d'avant-course, session solo de tour de chauffe, choix de P1 à P8 sur la grille et écran de célébration après la course.
- **Demande d'essai** : Écris une lettre à une écurie (ex. Ducati); elle est gardée localement dans le navigateur, aucun e-mail n'est envoyé.
- **HUD & Télémétrie Broadcast** : Compteur digital, compte-tours avec shift-lights, angle d'inclinaison, risque de chute, pneus/météo, tour de classement en temps réel et minimap 2D vectorielle.
- **Multi-plateforme** : Compatible Clavier PC, Manettes de jeu (Xbox / PlayStation) et Écrans tactiles mobiles.

## 🚀 Démarrage rapide

### 1. Ouvrir directement
Ouvrez simplement le fichier `index.html` dans un navigateur moderne (Chrome, Edge, Firefox, Safari).

### 2. Lancer un serveur local
```bash
# Avec Python
python3 -m http.server 8000

# Ou avec Node.js
npx serve .
```
Puis accédez à `http://localhost:8000`.

À l’ouverture, une page de présentation propose une **course rapide** (Le Mans, Bagnaia #63, 3 tours) ou l’accès au menu pour choisir le circuit, le pilote, la météo, le mode et la difficulté.

### 3. Publier sur GitHub Pages
GitHub Pages publie automatiquement la branche et le dossier sélectionnés dans **Settings → Pages → Build and deployment**. La configuration actuelle sert la racine de la branche active ; chaque push sur cette branche déclenche une nouvelle publication. Après fusion du travail dans `main`, tu peux sélectionner `main` comme branche de publication si tu veux y déplacer le site.

Le workflow `.github/workflows/ci.yml` vérifie séparément la compilation et les tests.

Pour ce dépôt, l’adresse est : `https://ytcodage.github.io/MotoGP/`.

### 4. Recompiler et tester le projet
```bash
npm install
npm run build
npm test
```

## 🎮 Commandes

| Action | Clavier | Manette | Mobile |
| :--- | :--- | :--- | :--- |
| **Accélérer** | Z / W / ↑ | RT / R2 | Bouton GAZ |
| **Frein avant** | S / ↓ | LT / L2 | Bouton FREIN |
| **Pencher G/D** | Q / A / ← ; D / → | Stick gauche | Boutons ◀ / ▶ |
| **Frein arrière** | Espace | B / Rond | — |
| **Boost KERS** | Shift (Maj) | A / Croix | Bouton BOOST |
| **Box / garage** | B près départ/arrivée, sous 45 km/h | — | — |
| **Caméra** | C : changer de vue ; V : 1re/3e personne | — | Bouton 1P/3P dans le HUD |
| **Reculer / décaler la caméra** | Page ↑/↓ ; J / L | — | Molette, glisser l’image ou boutons du HUD |
| **Replacer moto** | R | — | — |
| **Pause** | P / Échap | — | — |
| **Son On/Off** | M | — | — |

Sur manette, les gâchettes, le stick gauche, A/Croix (boost) et B/Rond (frein arrière) sont pris en charge. Pour la caméra, la pause et le repositionnement, utilise le clavier.
