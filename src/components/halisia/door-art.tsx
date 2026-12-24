import type { ReactNode } from "react";
import type { DoorKey } from "@/lib/voice-commands";

/** Original flat illustrations, one per door. Decorative: the label carries the meaning. */
const COIN_STACKS: Array<[number, number, number]> = [
  [70, 150, 3],
  [128, 150, 5],
  [186, 150, 7],
];

const ART: Record<DoorKey, ReactNode> = {
  find: (
    <>
      <rect width="256" height="200" fill="#1a7d97" />
      <path d="M0 120c50-30 90-10 130 4s80 10 126-20v96H0z" fill="#8fc46d" />
      <path d="M0 150c60-24 120 4 160 8s70-6 96-18v60H0z" fill="#3f8f4e" />
      <path
        d="M150 200c-6-30-60-30-50-54s60-14 70-32"
        fill="none"
        stroke="#f6e3b0"
        strokeWidth="11"
      />
      <ellipse cx="168" cy="126" rx="26" ry="7" fill="#0a3b24" opacity=".35" />
      <path d="M168 126s40-38 40-68a40 40 0 1 0-80 0c0 30 40 68 40 68z" fill="#f2b632" />
      <path d="M168 18a40 40 0 0 1 40 40c0 30-40 68-40 68z" fill="#d18f16" />
      <circle cx="168" cy="58" r="16" fill="#fffaf0" />
    </>
  ),
  buy: (
    <>
      <rect width="256" height="200" fill="#b9e0a5" />
      <path d="M0 86c70-26 170-26 256 0v114H0z" fill="#5fab55" />
      <path d="m52 128 120-24 56 40-126 34z" fill="#e2b85a" />
      <path d="m52 128 50 50v8l-50-50zM102 178l126-34v8l-126 34z" fill="#8f5a24" />
      <path d="m82 134 100-20M100 152l108-24" stroke="#c28f36" strokeWidth="4" />
      <path d="M128 146V36" stroke="#4a2f17" strokeWidth="8" strokeLinecap="round" />
      <path d="M128 36h74l-14 21 14 21h-74z" fill="#c8371f" />
      <path d="M128 57h65l9 21h-74z" fill="#9f2513" />
    </>
  ),
  check: (
    <>
      <rect width="256" height="200" fill="#d79a2f" />
      <path d="M256 60v140H90z" fill="#b87b1b" />
      <g transform="rotate(-7 110 100)">
        <rect x="54" y="26" width="112" height="150" rx="8" fill="#7d5210" opacity=".5" />
        <rect x="48" y="20" width="112" height="150" rx="8" fill="#fffaf0" />
        <path
          d="M64 46h60M64 64h80M64 80h80M64 96h50"
          stroke="#9fae9f"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <circle cx="82" cy="136" r="16" fill="#c8371f" />
        <path d="m74 150-5 18 13-7 13 7-5-18z" fill="#9f2513" />
      </g>
      <path d="m186 148 34 34" stroke="#3a2a18" strokeWidth="15" strokeLinecap="round" />
      <circle
        cx="160"
        cy="122"
        r="38"
        fill="#d9f0f2"
        fillOpacity=".85"
        stroke="#16351f"
        strokeWidth="9"
      />
      <path
        d="m143 122 12 13 23-26"
        fill="none"
        stroke="#147b35"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  build: (
    <>
      <rect width="256" height="200" fill="#f3b98d" />
      <circle cx="212" cy="46" r="22" fill="#fff1d2" />
      <path d="M0 146c80-20 180-20 256 0v54H0z" fill="#6aa552" />
      <path d="M58 94h84v74H58z" fill="#fffaf0" />
      <path d="M142 94l58-10v70l-58 14z" fill="#e3d3b4" />
      <path d="M44 98 98 42l58 52z" fill="#b8431c" />
      <path d="m98 42 62-8 52 50-56 10z" fill="#8c2f10" />
      <path d="M88 168v-42h26v42z" fill="#7a4a22" />
      <path d="M66 108h16v16H66zM120 108h14v16h-14zM158 106l24-5v20l-24 5z" fill="#4fa7bb" />
    </>
  ),
  money: (
    <>
      <rect width="256" height="200" fill="#0f7f70" />
      <path d="M0 150c80-24 180-24 256 0v50H0z" fill="#0a5a50" />
      {COIN_STACKS.map(([x, y, n]) =>
        Array.from({ length: n }, (_, i) => (
          <g key={`${x}-${i}`}>
            <ellipse cx={x} cy={y - i * 15 + 9} rx="28" ry="10" fill="#a86d0c" />
            <path d={`M${x - 28} ${y - i * 15}h56v9h-56z`} fill="#a86d0c" />
            <ellipse cx={x} cy={y - i * 15} rx="28" ry="10" fill="#f4c545" />
          </g>
        )),
      )}
      <path d="M186 52V24" stroke="#cdeaa0" strokeWidth="6" strokeLinecap="round" />
      <path
        d="M186 34c-24 2-30-12-30-22 20 0 30 8 30 22zM186 28c0-16 12-22 30-22 0 16-10 24-30 22z"
        fill="#9ed36a"
      />
    </>
  ),
  people: (
    <>
      <rect width="256" height="200" fill="#a98ad3" />
      <path d="M0 170c80-26 180-26 256 0v30H0z" fill="#6a4a9d" />
      <path d="M36 200c0-44 16-62 42-62s42 18 42 62z" fill="#e98a3a" />
      <circle cx="78" cy="106" r="27" fill="#6b4024" />
      <path d="M50 100c2-24 14-34 29-34s27 10 29 32c-18-8-40-8-58 2z" fill="#f2c335" />
      <path d="M42 98h74" stroke="#d79a14" strokeWidth="7" strokeLinecap="round" />
      <path d="M136 200c0-46 18-66 46-66s46 20 46 66z" fill="#147b35" />
      <path d="m168 136 14 26 14-26z" fill="#fffaf0" />
      <circle cx="182" cy="102" r="28" fill="#8a5630" />
      <path
        d="M152 106c-6-34 12-44 30-44s36 12 30 46c-6-22-14-26-30-26s-26 6-30 24z"
        fill="#24150c"
      />
    </>
  ),
};

export function DoorArt({ door }: { door: DoorKey }) {
  return (
    <svg
      viewBox="0 0 256 200"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className="absolute inset-0 h-full w-full"
    >
      {ART[door]}
    </svg>
  );
}
