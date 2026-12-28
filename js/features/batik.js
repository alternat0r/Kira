// Original Malaysian batik-inspired background for the main page:
// wau bulan kites, bunga tanjung blossoms, awan larat scrolls and a songket lattice of "cells".
import { app } from '../app.js';

// eight-pointed bunga tanjung
const PETAL = 'M0-5C-5-11-4-19 0-26C4-19 5-11 0-5Z';
const tanjung = (id) => `<g id="${id}">
  <g class="bk-petal">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="${PETAL}" transform="rotate(${a})"/>`).join('')}</g>
  <circle class="bk-core" r="6"/><circle class="bk-seed" r="2.2"/>
  ${[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((a) => `<circle class="bk-seed" cy="-17" r="1.6" transform="rotate(${a})"/>`).join('')}
</g>`;

const WAU = `<g id="bkWau">
  <path class="bk-wing" d="M0-92C10-70 34-62 66-64 92-66 104-44 92-24 78-2 40 4 12-6 8 6 8 16 12 26 40 16 70 24 72 46 74 66 52 76 34 66 20 60 8 52 0 40-8 52-20 60-34 66-52 76-74 66-72 46-70 24-40 16-12 26-8 16-8 6-12-6-40 4-78-2-92-24-104-44-92-66-66-64-34-62-10-70 0-92Z"/>
  <g class="bk-line">
    <path d="M0-84V86M-84-40C-50-22-20-26 0-44 20-26 50-22 84-40M-60 52C-38 36-18 36 0 22 18 36 38 36 60 52"/>
    <path d="M-62-48c14-6 26 2 22 12s-18 6-14-2M62-48c-14-6-26 2-22 12s18 6 14-2"/>
  </g>
  <use href="#bkT" transform="translate(0 -18) scale(.62)"/>
  <use href="#bkT" transform="translate(-48 48) scale(.34)"/>
  <use href="#bkT" transform="translate(48 48) scale(.34)"/>
  <path class="bk-tail" d="M0 40C-6 62-22 70-18 90 0 80 0 80 18 90 22 70 6 62 0 40Z"/>
</g>`;

const vine = 'M0 120C40 120 40 74 84 74s52 46 92 46M176 120c34 0 40-34 22-46s-34 14-14 18M84 74c-8-28 10-48 30-44s18 30-4 26';

function art() {
  return `<svg class="bk-field" width="100%" height="100%" aria-hidden="true">
    <defs>
      ${tanjung('bkT')}
      <pattern id="bkTile" width="240" height="240" patternUnits="userSpaceOnUse">
        <g class="bk-lattice">
          <path d="M120 0 240 120 120 240 0 120ZM120 14 226 120 120 226 14 120Z"/>
          ${[[60, 60], [180, 60], [60, 180], [180, 180]].map(([x, y]) => `<path d="M${x} ${y - 9}l9 9-9 9-9-9Z"/>`).join('')}
        </g>
        <path class="bk-vine" d="M0 0c26 4 34 30 18 40s-26-12-12-14M240 240c-26-4-34-30-18-40s26 12 12 14M240 0c-4 26-30 34-40 18s12-26 14-12M0 240c4-26 30-34 40-18s-12 26-14 12"/>
        <use href="#bkT" transform="translate(120 120) scale(1.25)"/>
        <use href="#bkT" transform="translate(0 0) scale(.8)"/><use href="#bkT" transform="translate(240 0) scale(.8)"/>
        <use href="#bkT" transform="translate(0 240) scale(.8)"/><use href="#bkT" transform="translate(240 240) scale(.8)"/>
        <g class="bk-dots">${[[120, 34], [120, 206], [34, 120], [206, 120]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4"/><circle cx="${x - 11}" cy="${y}" r="2"/><circle cx="${x + 11}" cy="${y}" r="2"/>`).join('')}</g>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#bkTile)"/>
  </svg>
  <svg class="bk-wau left" viewBox="-110 -100 220 200" aria-hidden="true">${WAU}</svg>
  <svg class="bk-wau right" viewBox="-110 -100 220 200" aria-hidden="true"><use href="#bkWau"/></svg>
  <svg class="bk-band" width="100%" height="56" aria-hidden="true">
    <defs>
      <pattern id="bkBorder" width="176" height="56" patternUnits="userSpaceOnUse">
        <path class="bk-ground" d="M0 4h176v52H0Z"/>
        <path class="bk-gold" d="M0 6h176M0 12h176"/>
        <path class="bk-scroll" d="${vine}" transform="translate(0 -16) scale(1 .58)"/>
        <use href="#bkT" transform="translate(44 36) scale(.55)"/><use href="#bkT" transform="translate(132 36) scale(.4)"/>
      </pattern>
    </defs>
    <rect width="100%" height="56" fill="url(#bkBorder)"/>
  </svg>`;
}

export default function batik() {
  app.homeDecor = () => {
    const d = document.createElement('div');
    d.id = 'batik';
    d.innerHTML = art(); // static markup defined above
    return d;
  };
}
