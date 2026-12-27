/** Original vector parts shared by the four poses of the headband character. */
export type Pose = 'idle' | 'cheer' | 'coach' | 'tired';

const feet = `
  <path d="M88 148v20m43-20v20" stroke-width="14"/>
  <g fill="#ff526e">
    <path d="M93 164c-2-13-33-9-38 5-10 25 38 19 43 12q3-10-5-17Z"/>
    <path d="M126 164c2-13 33-9 38 5 10 25-38 19-43 12q-3-10 5-17Z"/>
  </g>
  <g stroke="#fff" stroke-width="5"><path d="M70 165l4 4m75-4-4 4"/></g>
  <path d="M53 177q20 4 45-3v8q-43 10-45-5Zm113 0q-20 4-45-3v8q43 10 45-5Z" fill="white"/>`;

const glove = `
  <path d="M48 79 29 87q-13-5-14-21c0-6 5-10 10-10q5-8 14-3 10-2 12 9c10 4 8 15-3 17Z" fill="white"/>
  <path d="M51 62q-13-2-12 13" stroke-width="3"/>
  <rect x="27" y="80" width="25" height="13" rx="6" fill="#dfe8ff" transform="rotate(-18 39 86)"/>`;

const raised = `<path d="M70 118Q48 114 40 90" stroke-width="13"/>${glove}`;
const resting = `<path d="M68 103Q39 109 42 132" stroke-width="13"/><g transform="translate(80 215) rotate(180)">${glove}</g>`;
const mirror = (pieces: string) => `<g transform="translate(220 0) scale(-1 1)">${pieces}</g>`;
const eyes = `
  <g class="sm-eyes" fill="#163250" stroke="none">
    <ellipse cx="88" cy="95" rx="10" ry="14"/><ellipse cx="139" cy="95" rx="10" ry="14"/>
    <g fill="#fff"><circle cx="91" cy="90" r="3.8"/><circle cx="142" cy="90" r="3.8"/></g>
  </g>`;
const grin = `<path d="M99 113q14 5 29 0c-1 26-27 26-29 0Z" fill="#163250"/><path d="M105 125q9-9 18-2-9 12-18 2Z" fill="#ff7093" stroke="none"/>`;
const face = {
  idle: eyes + grin,
  cheer: '<path d="M77 99q10-20 21 0m31 0q10-20 21 0" stroke-width="7"/>' + grin,
  coach: eyes + '<path d="M101 116q13 16 26-1" stroke-width="5"/>',
  tired: '<path d="m77 91 15 5-15 5m73-10-15 5 15 5" stroke-width="6"/><ellipse cx="114" cy="118" rx="7" ry="9" fill="#163250"/>',
};
const arms = {
  idle: resting + mirror(raised),
  cheer: raised + mirror(raised),
  coach: resting + mirror(raised),
  tired: resting + mirror(resting),
};
const accessories = {
  idle: '<path d="m182 33 4-11m9 20 11-7" stroke="#ffb326" stroke-width="6"/>',
  cheer: '<path d="m24 26-9-11m180 11 9-11M11 40l-7-1m205 1 7-1" stroke="#ffb326" stroke-width="6"/>',
  coach: `<g transform="rotate(12 177 94)">
    <rect x="160" y="32" width="43" height="61" rx="6" fill="#ffbc32"/>
    <rect x="167" y="41" width="29" height="43" rx="3" fill="white" stroke="none"/>
    <path d="m172 61 7 8 12-16" stroke="#00b590" stroke-width="5"/>
    <rect x="173" y="28" width="18" height="10" rx="4" fill="#7994bf"/>
  </g>`,
  tired: '<path d="M170 61q-26 32-1 34 23-3 1-34Z" fill="#59baff" stroke="#188dda"/><path d="M187 46q-14 18 0 19 13-2 0-19Z" fill="#59baff" stroke="none"/>',
};

export function mascot(pose: Pose) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'sm-mascot sm-pose-' + pose);
  svg.setAttribute('viewBox', '0 0 220 202');
  svg.setAttribute('aria-hidden', 'true');
  const tilt = { idle: -5, coach: 4, cheer: -8, tired: 9 }[pose];
  // All parts are authored here. Never interpolate a game title or player text in SVG.
  svg.innerHTML = `
    <ellipse cx="110" cy="185" rx="71" ry="8" fill="#e0edea"/>
    <g stroke="#163250" stroke-width="4.3" stroke-linecap="round" stroke-linejoin="round" fill="none">
      ${feet}${arms[pose]}
      <g transform="rotate(${tilt} 110 100)">
        <path d="M59 58C42 28 28 44 9 30l6 18-10 5q17 15 47 8Q22 70 21 89l14-6 5 8q15-9 19-33Z" fill="#ff526e"/>
        <path d="M46 97c0-46 24-77 64-77 41 0 66 31 66 77q0 64-66 64T46 97Z" fill="#29d8ac"/>
        <path d="M51 84q6 66 74 63 27-1 42-20-11 31-57 31-67 0-59-74Z" stroke="none" fill="#03ba96"/>
        <path d="M80 40q12-11 33-11" stroke="#9bf9d8" stroke-width="7"/>
        <path d="M44 52q64-21 132-1c6 2 6 30 0 28Q113 62 45 80q-8-3-1-28Z" fill="#fff"/>
        <path d="M45 65q63-18 131-1" stroke="#ff4968" stroke-linecap="butt" stroke-width="10"/>
        <g fill="#ff94b2" stroke="none"><ellipse cx="73" cy="112" rx="10" ry="5"/><ellipse cx="154" cy="112" rx="10" ry="5"/></g>
        ${face[pose]}
      </g>
      ${accessories[pose]}
    </g>`;
  return svg;
}
