<template>
  <svg class="desk-art" viewBox="0 0 426 174" preserveAspectRatio="xMaxYMax meet" fill="none" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="art-ocean" x1="0" y1="0" x2="1" y2=".6">
        <stop stop-color="#6f9eff"/><stop offset="1" stop-color="#2338cb"/>
      </linearGradient>
      <linearGradient id="art-glass" x1="0" y1="0" x2=".9" y2="1">
        <stop stop-color="#acf6e4"/><stop offset="1" stop-color="#30c7c0"/>
      </linearGradient>
      <pattern id="art-halftone" width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r="1.15" fill="#506cdb" />
      </pattern>
    </defs>
    <circle cx="253" cy="116" r="106" fill="#7e9fff" opacity=".16" />
    <circle cx="342" cy="38" r="74" fill="url(#art-halftone)" opacity=".36"/>
    <path d="M7 147C83 71 123 182 175 114S271-4 323 23s58 117 120 69" stroke="#7194ef" opacity=".6" stroke-width="1.3" />
    <g class="art-sheet">
      <g transform="translate(205 11) rotate(16)">
        <rect x="10" y="4" width="126" height="152" rx="8" fill="#12247f" opacity=".17"/>
        <rect width="126" height="152" rx="8" fill="url(#art-ocean)"/>
        <path d="M0 98Q67 90 80 0H52Q43 59 0 66Z" fill="#89c1ff" opacity=".5"/>
        <path d="M37 152C86 149 114 118 126 80v72Z" fill="#162abe"/>
        <circle cx="89" cy="42" r="26" fill="#ffae51"/>
      </g>
      <g transform="translate(115 50) rotate(-13)">
        <rect x="6" y="6" width="130" height="150" rx="8" fill="#253ca0" opacity=".22"/>
        <rect width="130" height="150" rx="8" fill="#fffdf7"/>
        <rect x="9" y="9" width="112" height="132" rx="4" stroke="#d4dcf7"/>
        <path stroke="#495fd6" stroke-width="6" d="M26 35h51"/>
        <path stroke="#c4d1ef" stroke-width="4" d="M26 52h80M26 63h68M26 74h76"/>
        <path fill="#5269e9" d="m88 114-4 23 13-8 9 6 2-25z"/>
        <path fill="#ffab47" d="m99 85 6 5 8-1 2 8 6 5-4 7v8l-8 2-6 6-7-4-8 1-3-8-6-5 4-7v-8l9-3z"/>
        <circle cx="100" cy="105" r="12" stroke="#ffe2a6" stroke-width="2"/>
        <path fill="#fff4ca" d="m100 96 2.6 5.7 6.4.8-4.8 4.4 1.1 6.1-5.3-3-5.7 3 1.4-6-4.7-4.5 6.4-.9z"/>
      </g>
    </g>
    <path d="m48 104 28-29 27 42-8 28Z" fill="url(#art-glass)"/>
    <path d="M48 104h38l17 13-35 10Z" fill="#1faaa8"/>
    <path d="M302 150c34-48 53-96 107-76l-14 29c-32-13-46 53-65 72z" fill="url(#art-glass)"/>
    <path d="m302 150 28 25h-39z" fill="#078b9b"/>
    <path d="M19 174q35-51 81-26c34 20 50 27 81 26h-60c-60-24-56-6-64 0z" fill="url(#art-ocean)"/>
    <path d="M338 61v-4c0-11 5-17 18-17-13 0-18-6-18-17 0 11-6 17-18 17 12 0 18 6 18 17z" fill="#fff"/>
    <path d="M101 48c0-8 5-13 12-13-7 0-12-5-12-13 0 8-5 13-12 13 7 0 12 5 12 13" fill="#ff9a40"/>
    <circle cx="370" cy="137" r="9" fill="#ff9e48"/>
    <circle cx="121" cy="23" r="3.4" fill="#536adc"/>
  </svg>
</template>
<style scoped>
.desk-art { display:block; position:absolute; right:0; bottom:0; width:100%; height:100%; pointer-events:none; }
.art-sheet { transform-origin:220px 155px; animation:arrange .6s cubic-bezier(.2,.8,.25,1); }
@keyframes arrange { from { opacity:.25; transform:translate(20px,28px) rotate(7deg); } }
@media(max-width:1140px) { .desk-art { height:82%; } }
@media(max-width:1020px) { .desk-art { height:63%; } }
@media(max-width:770px) { .desk-art { max-width:145px; height:100%; } }
@media(max-width:500px) { .desk-art { display:none; } }
</style>
