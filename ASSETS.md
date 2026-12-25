# Asset Sources

## Arena materials

The following texture files are bundled locally in `public/textures/` and are used by the original Iron Yard, Freight Terminal, and Foundry environments. The maps also use locally generated procedural canvas materials; no copied map assets are used.

| Files | Asset | Author | Source | License |
| --- | --- | --- | --- | --- |
| `concrete-floor-albedo.webp`, `concrete-floor-roughness.webp` (made from the `.png` originals next to them) | Concrete Floor 02 | Poly Haven | https://polyhaven.com/a/concrete_floor_02 | CC0 1.0 |
| `rusted-metal-albedo.png` | Rusty Metal | Poly Haven | https://polyhaven.com/a/rusty_metal | CC0 1.0 |
| `gun-wood-albedo.jpg` | Wood Floor | Poly Haven | https://polyhaven.com/a/wood_floor | CC0 1.0 |
| `gun-metal-albedo.png` | Metal Plate | Poly Haven | https://polyhaven.com/a/metal_plate | CC0 1.0 |

Poly Haven publishes its assets under CC0: https://polyhaven.com/license

## Iron Yard characters

`public/characters/` contains Kenney's Blocky Characters (2.0), including the locally served `Models/GLB format/character-a.glb` through `character-r.glb` files, their supplied texture PNGs, and the included `License.txt`.

| Files | Asset | Author | Source | License |
| --- | --- | --- | --- | --- |
| `public/characters/Models/GLB format/character-*.glb`, supplied textures | Blocky Characters (2.0) | Kenney | https://kenney.nl/assets/blocky-characters | CC0 1.0 |

The included `public/characters/License.txt` identifies the asset as CC0: https://creativecommons.org/publicdomain/zero/1.0/

## Arcade games (site/arcade/)
- Hell for Leather, Bones and Rope 'Em: all art is drawn in code on a 2D canvas (no images, no stock assets).
- Music: original scores in assets/music/arcade.py -> stage/saloon/corral .mmp, LMMS built-in samples only, rendered by
  assets/music/arcade-render.sh to site/arcade/audio/*.ogg (-19 LUFS, seamless loops). Effects are synthesized WebAudio.
