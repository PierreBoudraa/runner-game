"use client";

import GameShell from "./components/GameShell";
import { createRunner } from "./game/runner";

export default function Home() {
  return (
    <GameShell
      title="La Grande Course"
      subtitle="L'Aspirateur s'est réveillé et il veut tout avaler ! Duc Moustache fuit à travers le quartier : saute les cartons, roule sous les barrières, esquive les camionnettes."
      storageKey="runner"
      accent="#7dff8a"
      heroes={["hero-moustache", "hero-aspirateur"]}
      controls={[
        ["← →", "Changer de voie"],
        ["↑ / Espace", "Sauter"],
        ["↓", "Rouler sous les obstacles"],
        ["Glisser", "Les mêmes gestes sur mobile"],
      ]}
      create={createRunner}
    />
  );
}
