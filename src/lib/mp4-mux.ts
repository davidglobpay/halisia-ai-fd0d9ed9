/**
 * A minimal MP4 (ISO BMFF) writer for one H.264 video track, as produced by
 * the browser's WebCodecs VideoEncoder in "avc" format. Enough for YouTube,
 * Instagram, TikTok, LinkedIn, X and every desktop and phone player.
 *
 * Layout: ftyp, mdat (every sample back to back, one chunk), moov at the end.
 * With moov last, chunk offsets never move when metadata is added.
 *
 * `spherical` adds 360° metadata in both forms YouTube reads: the Spherical
 * Video V1 XML box in the track, and the V2 st3d/sv3d boxes in the sample
 * entry, for monoscopic equirectangular video.
 *
 * Pure: bytes in, bytes out. No browser APIs.
 */

export type Mp4Sample = { data: Uint8Array; key: boolean };

export type Mp4Input = {
  width: number;
  height: number;
  fps: number;
  /** AVCDecoderConfigurationRecord: VideoEncoder's decoderConfig.description. */
  avcC: Uint8Array;
  samples: Mp4Sample[];
  spherical?: boolean;
};

const enc = new TextEncoder();

function u8(n: number) {
  return [n & 0xff];
}
function u16(n: number) {
  return [(n >>> 8) & 0xff, n & 0xff];
}
function u32(n: number) {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}
function i32(n: number) {
  return u32(n >>> 0);
}
function str4(s: string) {
  return [...s].map((c) => c.charCodeAt(0));
}

type Part = number[] | Uint8Array;

function concat(parts: Part[]): Uint8Array {
  const len = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** A box: 32-bit size, four-character type, payload. */
export function box(type: string, ...payload: Part[]): Uint8Array {
  const body = concat(payload);
  return concat([u32(8 + body.length), str4(type), body]);
}

/** A full box: a box whose payload starts with version and flags. */
function fullBox(type: string, version: number, flags: number, ...payload: Part[]): Uint8Array {
  return box(
    type,
    [version, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff],
    ...payload,
  );
}

const MATRIX = [
  ...u32(0x00010000),
  ...u32(0),
  ...u32(0),
  ...u32(0),
  ...u32(0x00010000),
  ...u32(0),
  ...u32(0),
  ...u32(0),
  ...u32(0x40000000),
];

/** Google Spherical Video V1 UUID (ffcc8263-f855-4a93-8814-587a02521fdd). */
export const SPHERICAL_UUID = [
  0xff, 0xcc, 0x82, 0x63, 0xf8, 0x55, 0x4a, 0x93, 0x88, 0x14, 0x58, 0x7a, 0x02, 0x52, 0x1f, 0xdd,
];

export const SPHERICAL_XML =
  '<?xml version="1.0"?><rdf:SphericalVideo xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" ' +
  'xmlns:GSpherical="http://ns.google.com/videos/1.0/spherical/">' +
  "<GSpherical:Spherical>true</GSpherical:Spherical>" +
  "<GSpherical:Stitched>true</GSpherical:Stitched>" +
  "<GSpherical:StitchingSoftware>HALISIA</GSpherical:StitchingSoftware>" +
  "<GSpherical:ProjectionType>equirectangular</GSpherical:ProjectionType>" +
  "</rdf:SphericalVideo>";

function sphericalV1(): Uint8Array {
  return box("uuid", SPHERICAL_UUID, enc.encode(SPHERICAL_XML));
}

/** Spherical Video V2: mono stereo mode plus an equirectangular projection. */
function sphericalV2(): Uint8Array[] {
  const st3d = fullBox("st3d", 0, 0, [0]);
  const svhd = fullBox("svhd", 0, 0, enc.encode("HALISIA\0"));
  const prhd = fullBox("prhd", 0, 0, i32(0), i32(0), i32(0));
  const equi = fullBox("equi", 0, 0, u32(0), u32(0), u32(0), u32(0));
  const sv3d = box("sv3d", svhd, box("proj", prhd, equi));
  return [st3d, sv3d];
}

export function muxMp4(o: Mp4Input): Uint8Array {
  if (!o.samples.length) throw new Error("No video frames to write.");
  if (!o.samples[0].key) throw new Error("The first frame must be a key frame.");
  const fps = Math.max(1, Math.round(o.fps));
  const timescale = fps * 1000;
  const delta = 1000;
  const n = o.samples.length;
  const mediaDuration = n * delta;
  const movieDuration = Math.round((n / fps) * 1000); // movie timescale 1000

  const ftyp = box(
    "ftyp",
    str4("isom"),
    u32(0x200),
    str4("isom"),
    str4("iso2"),
    str4("avc1"),
    str4("mp41"),
  );
  const mdatPayload = o.samples.reduce((s, x) => s + x.data.length, 0);
  if (8 + mdatPayload > 0xffffffff)
    throw new Error("The video is too large for one file; choose a shorter or smaller export.");
  const mdat = concat([u32(8 + mdatPayload), str4("mdat"), ...o.samples.map((x) => x.data)]);
  const chunkOffset = ftyp.length + 8;

  const mvhd = fullBox(
    "mvhd",
    0,
    0,
    u32(0),
    u32(0),
    u32(1000),
    u32(movieDuration),
    u32(0x00010000),
    u16(0x0100),
    u16(0),
    u32(0),
    u32(0),
    MATRIX,
    u32(0),
    u32(0),
    u32(0),
    u32(0),
    u32(0),
    u32(0),
    u32(2),
  );
  const tkhd = fullBox(
    "tkhd",
    0,
    3,
    u32(0),
    u32(0),
    u32(1),
    u32(0),
    u32(movieDuration),
    u32(0),
    u32(0),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    MATRIX,
    u32(o.width << 16),
    u32(o.height << 16),
  );
  const mdhd = fullBox(
    "mdhd",
    0,
    0,
    u32(0),
    u32(0),
    u32(timescale),
    u32(mediaDuration),
    u16(0x55c4),
    u16(0),
  );
  const hdlr = fullBox(
    "hdlr",
    0,
    0,
    u32(0),
    str4("vide"),
    u32(0),
    u32(0),
    u32(0),
    enc.encode("VideoHandler\0"),
  );
  const vmhd = fullBox("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0));
  const dinf = box("dinf", fullBox("dref", 0, 0, u32(1), fullBox("url ", 0, 1)));

  const compressor = new Uint8Array(32);
  const avc1 = box(
    "avc1",
    [0, 0, 0, 0, 0, 0],
    u16(1),
    u16(0),
    u16(0),
    u32(0),
    u32(0),
    u32(0),
    u16(o.width),
    u16(o.height),
    u32(0x00480000),
    u32(0x00480000),
    u32(0),
    u16(1),
    compressor,
    u16(0x0018),
    u16(0xffff),
    box("avcC", o.avcC),
    ...(o.spherical ? sphericalV2() : []),
  );
  const stsd = fullBox("stsd", 0, 0, u32(1), avc1);
  const stts = fullBox("stts", 0, 0, u32(1), u32(n), u32(delta));
  const keys = o.samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const stss = fullBox("stss", 0, 0, u32(keys.length), ...keys.map((k) => u32(k)));
  const stsc = fullBox("stsc", 0, 0, u32(1), u32(1), u32(n), u32(1));
  const stsz = fullBox("stsz", 0, 0, u32(0), u32(n), ...o.samples.map((s) => u32(s.data.length)));
  const stco = fullBox("stco", 0, 0, u32(1), u32(chunkOffset));
  const stbl = box("stbl", stsd, stts, stss, stsc, stsz, stco);
  const minf = box("minf", vmhd, dinf, stbl);
  const mdia = box("mdia", mdhd, hdlr, minf);
  const trak = box("trak", tkhd, ...(o.spherical ? [sphericalV1()] : []), mdia);
  const moov = box("moov", mvhd, trak);
  return concat([ftyp, mdat, moov]);
}

/** Read top-level or child boxes: [type, start, size]. For tests and checks. */
export function readBoxes(
  b: Uint8Array,
  from = 0,
  to = b.length,
): Array<{ type: string; start: number; size: number }> {
  const out: Array<{ type: string; start: number; size: number }> = [];
  let o = from;
  while (o + 8 <= to) {
    const size = ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
    if (size < 8 || o + size > to) break;
    out.push({ type, start: o, size });
    o += size;
  }
  return out;
}

/** H.264 codec strings to try, best first, for a frame size (High, then Main, then Baseline). */
export function avcCodecs(width: number, height: number, fps: number): string[] {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const rate = mbs * fps;
  // Level by frame size and macroblock rate (H.264 Table A-1).
  const level =
    mbs <= 8192 && rate <= 245760
      ? 0x28
      : mbs <= 22080 && rate <= 589824
        ? 0x32
        : mbs <= 36864 && rate <= 983040
          ? 0x33
          : 0x34;
  const hex = level.toString(16).toUpperCase().padStart(2, "0");
  return [`avc1.6400${hex}`, `avc1.4D00${hex}`, `avc1.4200${hex}`];
}
