# La Grande Course

![Aperçu du jeu](public/screenshots/apercu.png)

Runner à trois voies en 3D dans l'univers **Chats contre Chiens** : Duc Moustache fuit l'Aspirateur à travers le quartier, sous l'œil des chats aux fenêtres et des chiens derrière les palissades.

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

Next.js + TypeScript, rendu 3D avec three.js (`app/game/runner3d.ts`) : Moustache modélisé en formes simples avec ombrage cartoon et contours noirs, cape animée, ombres, brouillard et cycle jour/nuit. La simulation (`app/game/runner.ts`) garantit qu'il reste toujours une voie libre. Le HUD, les sons et la musique (synthétisés en Web Audio) viennent du moteur partagé (`app/engine`), commun aux autres jeux de l'univers.

## Crédits

- Personnages : planches « Chats contre Chiens » (dossier `dessins`), découpées en sprites dans `public/art`.
- Police : Luckiest Guy, Astigmatic — licence Apache 2.0 (`public/fonts/LuckiestGuy-LICENSE.txt`).
