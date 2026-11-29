const paths = {
  book: <><path d="M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14"/></>,
  person: <><circle cx="12" cy="8" r="3.4"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h2m3 0h2"/></>,
  layers: <><path d="m12 3 10 5-10 5L2 8l10-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/></>,
  receipt: <><path d="M5 3l2 .9L9 3l3 .9 3-.9 2 .9 2-.9v18l-2-.9-2 .9-3-.9-3 .9-2-.9-2 .9V3Z"/><path d="M8.5 8h7m-7 4h7m-7 4h4"/></>,
  file: <><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10l-7-7Z"/><path d="M13 3v7h7M8 14h8m-8 3h5"/></>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></>,
  external: <><path d="M14 3h7v7m0-7L10 14m0-9H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></>,
  link: <><path d="m10 14 4-4m-6 1-3 3a3.5 3.5 0 0 0 5 5l3-3m-2-8 3-3a3.5 3.5 0 0 1 5 5l-3 3"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  score: <><circle cx="12" cy="8" r="5"/><path d="m9 12-2 9 5-3 5 3-2-9"/></>,
  check: <path d="m5 12 4.5 4.5L19 7"/>,
  edit: <><path d="m14 5 5 5M4 20l5-1L21 7l-4-4L5 15l-1 5Z"/></>,
  arrowRight: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  arrowLeft: <path d="M20 12H5m6-6-6 6 6 6"/>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></>,
  list: <><path d="M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1"/></>,
  send: <><path d="m3 10 18-7-6 18-4-8-8-3Zm8 3L21 3"/></>,
  card: <><rect x="2" y="4.5" width="20" height="15" rx="3"/><path d="M2 9h20M6 15h4"/></>,
  copy: <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
  qr: <><path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h3v3h4v4h-4m-3-1v1m6-7h1"/></>,
  bank: <><path d="m2 9 10-6 10 6H2Zm3 2v7m5-7v7m4-7v7m5-7v7M3 21h18"/></>,
  refresh: <><path d="M20 8a8 8 0 1 0 .2 7M20 3v5h-5"/></>,
};

export function CourseIcon({name}: {name: keyof typeof paths}) {
  return <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
