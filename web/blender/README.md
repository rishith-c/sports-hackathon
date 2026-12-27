# Making the athletes

The finished files are in `web/public/people`, so you only need this to change someone or to add a motion.

1. Python 3.13 with `pip install bpy==5.3.1 pillow`.
2. MPFB 2.0.18 from github.com/makehumancommunity/mpfb2: copy `src/mpfb` to `<folder>/extensions/user_default/mpfb`, and set `BLENDER_USER_RESOURCES=<folder>`.
3. From static.makehumancommunity.org/assets, unpack these packs into `<folder>/extensions/.user/user_default/mpfb/data`: makehuman_system_assets, skins01 to 03, shoes01, hair01, eyebrows01, eyelashes01.
4. Download the Human Base Meshes bundle from Blender Studio (CC0). `python blender/fit_sculpt.py <the .blend file> <work folder>` fits our bodies onto it once. It also needs `pip install scipy` and takes half a minute.
5. `python blender/make_people.py public/people <work folder> leo` builds one person in about 20 seconds. Without a name it builds all eight. The test pictures need an RTX card. Blender sometimes crashes here. Run it again.
6. `python blender/make_moves.py <folder with CMU .bvh files> <work folder>` reads the recordings.
7. `node blender/rehearse.mjs <work folder>` works every motion out for every body, so that no part goes into another, feet do not slide, and jumps follow gravity. It takes 2 seconds and prints what is left over. **Do this again after every change to a body.**
8. `node blender/portraits.mjs` takes the small portraits. `npm run dev` must be running.

Everyone is one row in `PEOPLE`: height, body shape, age, face, skin, hair, beard and kit. Every motion is one row in `MOVES`.
