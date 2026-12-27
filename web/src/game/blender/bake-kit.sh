#!/bin/zsh
# Makes the jersey and shorts again from start to finish: bone matrices from the page, sewing, both cloth simulations, packing.
# Needs the dev server on :5199, Blender, clang, and the work folder with athlete.blend, rig.npz and cap.mjs (a headless Chrome helper).
#   zsh bake-kit.sh <work folder>
set -e
HERE=${0:A:h}; WEB=${HERE:h:h:h}; WORK=${1:?work folder}; KIT=$WORK/kit; mkdir -p $KIT
BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
blender() { $BLENDER -b --factory-startup --disable-autoexec -P $HERE/kit.py -- $@ 2>&1 | grep -v '^00:\|^Blender\|^$' || true; }
BODY=athlete; if [[ -f $WEB/src/game/body.ts && -f $WORK/rig.npz ]] { BODY=body }

# 1. Every bone for every frame, 200 a second.
PAGE=$WEB/tmp-kitbones.html; trap "rm -f $PAGE" EXIT
cat > $PAGE <<HTML
<script type="module">
const { Athlete } = await import('/src/game/$BODY.ts'), { LOOKS } = await import('/src/game/look.ts');
const { shotFrame, START, END } = await import('/src/game/shot.ts'), { COLD } = await import('/src/stage.ts');
const out = {}, N = Math.round((END - START) * 200) + 1;
for (const id of ['klay', 'ray']) {
  const a = await Athlete.load({ ...LOOKS[id], shirt: LOOKS[id].jersey }), names = [...a.bones.keys()], m = new Float32Array(N * names.length * 16);
  for (let k = 0; k < 60; k++) a.pose(shotFrame(id, START).pose, COLD); // the body size settles first
  for (let f = 0; f < N; f++) { a.pose(shotFrame(id, START + f / 200).pose, COLD); names.forEach((n, i) => m.set(a.bones.get(n).matrixWorld.elements, (f * names.length + i) * 16)); }
  const b = new Uint8Array(m.buffer); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  out[id] = { names, frames: N, data: btoa(s) };
}
window.bones = out; window.seek = () => {}; window.ready = true;
</script>
HTML
PAGE=${PAGE:t} EVAL='JSON.stringify(window.bones)' node $WORK/cap.mjs $KIT/bones.png 64x64 '' 0 1 64 | grep '^eval' > $KIT/bones.txt
echo "bones from $BODY.ts"

# 2. Patterns, sewn and wrapped round the body.
blender sew $WORK
blender solver $WORK; clang -O3 -ffast-math -march=native -o $KIT/cloth $KIT/cloth.c

# 3. Jersey and shorts touch each other, so one player's two garments are one simulation. Both players run at once.
for who in klay ray; do blender sim $WORK $who > $KIT/$who.log & done; wait
grep -h 'size\|worst\|Error' $KIT/klay.log $KIT/ray.log

# 4. kit.glb and the two motion files.
blender pack $WORK $WEB/src/game/assets
