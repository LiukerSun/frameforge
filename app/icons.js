const paths = {
  share: '<path d="M12 15V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2"/>',
  audio: '<path d="M3 10v4m4-8v12m5-16v20m5-17v14m4-10v6"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
  layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-12 0v11"/>',
  book: '<path d="M3 5.5C6 4 9 4 12 6c3-2 6-2 9-.5v13c-3-1.5-6-1.5-9 .5-3-2-6-2-9-.5zM12 6v13"/>',
  install: '<path d="M12 3v11m-4-4 4 4 4-4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16m9-16v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/>',
  play: '<path d="m8 4 11 8-11 8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  shield: '<path d="m12 3 8 3v6c0 4-3.4 7.6-8 9-4.6-1.4-8-5-8-9V6z"/><path d="m8.5 12 2.4 2.4 4.8-5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  sliders: '<path d="M3 7h6m4 0h8M3 17h10m4 0h4"/><circle cx="11" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="10" y="10" width="4" height="4" rx=".5"/><path d="M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3"/>',
  container: '<path d="M4 5h16v4H4zM6 9v11h12V9m-8 4h4"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12"/><path d="M3 6h.5M3 12h.5M3 18h.5" stroke-width="3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/>',
  tray: '<path d="m3 15 4-9h10l4 9v4H3zm0 0h5l2 2h4l2-2h5"/>',
  terminal: '<path d="m4 6 6 6-6 6m8 0h7"/>',
  drive: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 14h18m-4 2.5h1"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5m-10 4 5 3-5 3z"/>',
  retry: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>'
};

export function icon(name) {
  return '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
}
export function drawIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);
}
