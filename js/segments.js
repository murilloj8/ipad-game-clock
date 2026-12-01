// Seven-segment display rendered as inline SVG. Every character cell has a
// fixed width, so digits never shift (true "tabular figures"), and the SVG
// scales to fill whatever space CSS gives it.

const NS = 'http://www.w3.org/2000/svg';
const W = 60; // digit width
const H = 104; // digit height
const T = 12; // segment thickness
const G = 1.8; // gap between segments
const SP = 14; // spacing between cells
const PUNCT = 22; // width of ':' and '.' cells
const SKEW = 6; // degrees, classic scoreboard lean

const DIGITS = {
  0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg',
  5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', ' ': '',
};

const hSeg = (x1, x2, y) => {
  const h = T / 2;
  return `${x1},${y} ${x1 + h},${y - h} ${x2 - h},${y - h} ${x2},${y} ${x2 - h},${y + h} ${x1 + h},${y + h}`;
};
const vSeg = (x, y1, y2) => {
  const h = T / 2;
  return `${x},${y1} ${x + h},${y1 + h} ${x + h},${y2 - h} ${x},${y2} ${x - h},${y2 - h} ${x - h},${y1 + h}`;
};

function digitSegments(ox) {
  const L = ox + T / 2, R = ox + W - T / 2;
  const top = T / 2, mid = H / 2, bot = H - T / 2;
  return {
    a: hSeg(L + G, R - G, top),
    g: hSeg(L + G, R - G, mid),
    d: hSeg(L + G, R - G, bot),
    f: vSeg(L, top + G, mid - G),
    b: vSeg(R, top + G, mid - G),
    e: vSeg(L, mid + G, bot - G),
    c: vSeg(R, mid + G, bot - G),
  };
}

function el(name, attrs) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

/**
 * Build an SVG for a layout pattern, e.g. "88:88" or "88.8".
 * Returns { svg, set(text) } where text is right-aligned into the pattern.
 */
export function createDisplay(pattern) {
  const cells = [];
  let x = 0;
  const g = el('g', { transform: `skewX(${-SKEW})` });
  for (const ch of pattern) {
    if (ch === '8') {
      const cell = el('g', { class: 'digit' });
      const segs = {};
      for (const [name, pts] of Object.entries(digitSegments(x))) {
        const p = el('polygon', { points: pts, class: 'seg' });
        segs[name] = p;
        cell.appendChild(p);
      }
      g.appendChild(cell);
      cells.push({ type: 'digit', segs, value: null });
      x += W + SP;
    } else {
      const cx = x + PUNCT / 2 - SP / 2 + 2;
      const s = T * 1.05;
      const dots = ch === ':' ? [H * 0.3, H * 0.7] : [H - s / 2];
      for (const cy of dots) {
        g.appendChild(el('rect', { x: cx - s / 2, y: cy - s / 2, width: s, height: s, class: 'seg on' }));
      }
      cells.push({ type: 'punct' });
      x += PUNCT;
    }
  }
  const width = x - SP;
  const lean = Math.tan((SKEW * Math.PI) / 180) * H;
  const pad = 2;
  const svg = el('svg', {
    viewBox: `${-pad} ${-pad} ${width + lean + 2 * pad} ${H + 2 * pad}`,
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
  });
  // skewX leans the top to the right relative to y=0; shift back so it fits.
  g.setAttribute('transform', `translate(${lean} 0) skewX(${-SKEW})`);
  svg.appendChild(g);

  const digitCells = cells.filter((c) => c.type === 'digit');

  function set(text) {
    const digitsOnly = text.replace(/[^0-9]/g, '');
    const padded = digitsOnly.padStart(digitCells.length, ' ');
    digitCells.forEach((cell, i) => {
      const ch = padded[i];
      if (cell.value === ch) return;
      cell.value = ch;
      const on = DIGITS[ch] ?? '';
      for (const [name, poly] of Object.entries(cell.segs)) {
        poly.classList.toggle('on', on.includes(name));
      }
    });
  }

  return { svg, set };
}
