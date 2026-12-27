# Where these files come from

- **Shoes and socks:** our own, made by `web/blender/shoes.py`.
- **Bodies, skins, eyes, brows:** MakeHuman and its community asset packs, CC0. Made with MPFB in Blender by `web/blender/make_people.py`.
- **The shape of faces, hands and muscles:** the realistic man and woman from Blender Studio's Human Base Meshes, CC0. `web/blender/fit_sculpt.py` moves the bodies onto them.
- **Hair, skin detail, shirts, shorts and leggings:** our own. The scripts `hair.py` and `paint.py` make them.
- **Motions (`*.moves`):** the CMU Graphics Lab Motion Capture Database, free for any use. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. We read the BVH versions at github.com/una-dinosauria/cmu-mocap. `moves.json` lists which recording each motion comes from.
- **Small portraits (`*.webp`):** pictures of our own models, taken by `web/blender/portraits.mjs`.

None of these eight people is a real person.
