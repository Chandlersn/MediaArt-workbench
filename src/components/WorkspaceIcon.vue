<template>
  <svg class="wb-icon" :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path :d="paths[name]" />
  </svg>
</template>
<script>
const paths = {
  prev: 'M15 6l-6 6 6 6',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  edit: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5ZM14 6l4 4',
  back: 'M19 12H5m6-6-6 6 6 6',
  income: 'M5 5v14h14M5 19 19 5',
  expense: 'M5 19 19 5M5 5h14v14',
  warning: 'M12 3 1.8 21h20.4L12 3zm0 6v5m0 3v.2',
  monitor: 'M3 4h18v12H3zM12 16v4m-5 0h10',
  code: 'm7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  home: 'M3 4h7v9H3zM14 4h7v5h-7zM3 17h7v3H3zM14 13h7v7h-7z',
  chart: 'M3 20h18M5 16v-4m7 4V8m7 8V4',
  copy: 'M8 8h12v13H8zM4 16V3h12',
  folder: 'M3 8h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l3 4',
  building: 'M3 21h18M5 21V4h10v17m0-13h4v13M8.5 8h3M8.5 12h3M9 21v-5h2v5',
  team: 'M3 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M13 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4.5a3.5 3.5 0 0 1 0 6.5M17.5 14.5A5 5 0 0 1 21 20',
  finance: 'M19 8V4L5 6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16V8H4M21 12h-5a2 2 0 0 0 0 4h5',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
  stage: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H3v1a5 5 0 0 0 5 5M17 6h4v1a5 5 0 0 1-5 5M12 14v6m-4 0h8',
  award: 'M17.5 9a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0M9 14l-1 7 4-2 4 2-1-7M10 9l1.4 1.4L14 8',
  parcel: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10m-4-17 9 5v4',
  book: 'M12 6C10 4 6 4 3 4v15c3 0 7 0 9 2 2-2 6-2 9-2V4c-3 0-7 0-9 2v15',
  images: 'M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 5M12 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  layout: 'M3 4h18v16H3zM3 9h18m-11 0v11',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  check: 'M9 4H5v17h14V4h-4M9 3h6v4H9zM9 13l2 2 4-4',
  sliders: 'M3 7h3m4 0h11M3 17h11m4 0h3M6 4h4v6H6zM14 14h4v6h-4z',
  user: 'M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20a7 7 0 0 1 11-6m1 4 2 2 4-5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  settings: 'M10 3h4l.6 2.6 2 .9 2.4-1.1 2 3.4-2 1.8v2.8l2 1.8-2 3.4-2.4-1.1-2 .9L14 21h-4l-.6-2.6-2-.9L5 18.6l-2-3.4 2-1.8v-2.8L3 8.8l2-3.4 2.4 1.1 2-.9zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2M12 17h.01',
  panel: 'M3 4h18v16H3zM9 4v16',
  bell: 'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3zM10 20q2 2 4 0',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14z',
  exit: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  next: 'M9 6l6 6-6 6',
  expand: 'M6 9l6 6 6-6',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M6 18 18 6',
  done: 'M4 12l5 5L20 6',
  calendar: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 5h2m4 0h2',
  refresh: 'M4 10a8 8 0 0 1 14-3l2 3m0-6v6h-6m6 4a8 8 0 0 1-14 3l-2-3m0 6v-6h6',
  download: 'M12 3v12l-5-5m5 5 5-5M4 16v4h16v-4',
  scan: 'M4 8V4h4m8 0h4v4M4 16v4h4m8 0h4v-4M8 8v8m4-8v8m4-8v8',
  eye: 'M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
}
export default {
  props: { name: { type: String, required: true }, size: { type: Number, default: 18 } },
  setup() { return { paths } }
}
</script>
