# La Grande Course

![Aperçu du jeu](public/screenshots/apercu.png)

Runner à trois voies dans l'univers **Chats contre Chiens** : Duc Moustache ou Brutus fuit l'Aspirateur à travers le quartier.

## Contrôles

- **← / →** (ou glisser) : changer de voie
- **↑ / Espace** (ou glisser vers le haut) : sauter
- **↓** (ou glisser vers le bas) : rouler sous les obstacles, ou retomber plus vite
- **P / Échap** : pause · **M** : couper le son

## Règles

- Un obstacle percuté de face fait trébucher : l'Aspirateur te colle aux talons pendant 5 secondes. Un deuxième accident pendant ce temps, et c'est fini. Une camionnette de face, c'est fini tout de suite.
- Bonus : aimant à croquettes, super saut (passe par-dessus les camionnettes), collier bouclier, score x2.

## Lancer le projet

```bash
npm install
npm run dev
```

Puis ouvrir http://localhost:3000.

## Technique

Next.js + TypeScript, rendu Canvas 2D en pseudo-3D (projection perspective maison), sons et musique synthétisés en Web Audio. Le moteur partagé (`app/engine`) est le même que celui des autres jeux de l'univers.

## Crédits

- Personnages : planches « Chats contre Chiens » (dossier `dessins`), découpées en sprites dans `public/art`.
- Police : Luckiest Guy, Astigmatic — licence Apache 2.0 (`public/fonts/LuckiestGuy-LICENSE.txt`).
