const cache = new Map<string, Promise<HTMLImageElement>>();

export type Images = Record<string, HTMLImageElement>;

function loadOne(name: string): Promise<HTMLImageElement> {
  let p = cache.get(name);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(img); // un sprite manquant ne bloque pas le jeu
      img.src = name.includes(".") ? `/art/${name}` : `/art/${name}.png`;
    });
    cache.set(name, p);
  }
  return p;
}

export async function loadImages(names: readonly string[]): Promise<Images> {
  const imgs = await Promise.all(names.map(loadOne));
  const out: Images = {};
  names.forEach((n, i) => (out[n] = imgs[i]));
  return out;
}

export async function loadFont() {
  try {
    await document.fonts.load('40px "Luckiest Guy"');
  } catch {
    /* police de secours */
  }
}

/** Police + images : à attendre avant de créer le jeu. */
export async function assetsReady(names: readonly string[]): Promise<Images> {
  const [imgs] = await Promise.all([loadImages(names), loadFont()]);
  return imgs;
}
