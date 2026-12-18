const paths = {
  sliders: "M3 7h4m4 0h10M3 17h10m4 0h4M7 4v6m10 4v6",
  pause: "M8 5v14m8-14v14",
  play: "M6 4l13 8-13 8Z",
  restart: "M3 5v6h6M3 11a9 9 0 1 1 2 7",
  full: "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5",
  spin: "M4 8c-5 5 1 10 8 10s13-5 8-10M9 5l4 3-4 3m4-3H4m8 5v8",
  top: "M12 2v5m0 10v5M2 12h5m10 0h5M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0",
  reset: "M4 9l8-5 8 5v9l-8 4-8-4ZM4 9l8 4 8-4m-8 4v9",
  sound: "M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4",
  dots: "M3 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0m10 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M6 18h.1M17 4h.1",
  rules: "M3 6h6v6H3zM15 14h6v6h-6zM9 9h9v5M6 12v5h9",
  pointer: "M4 3l16 8-7 2-2 7Z",
};

export function ControlIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
