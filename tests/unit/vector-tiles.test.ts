import { describe, expect, it } from "vitest";
import {
  decodeGeometry,
  decodeTile,
  featuresFromTiles,
  lngLatToTile,
  tileToLngLat,
  tilesAround,
} from "@/lib/vector-tiles";

// A tiny protobuf writer, enough to build one test tile.
const varint = (n: number) => {
  const out: number[] = [];
  while (n > 127) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const field = (num: number, wire: number) => varint((num << 3) | wire);
const bytesField = (num: number, b: number[]) => [...field(num, 2), ...varint(b.length), ...b];
const str = (s: string) => [...new TextEncoder().encode(s)];
const packedField = (num: number, vals: number[]) => bytesField(num, vals.flatMap(varint));
const doubleValue = (v: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v, true);
  return [...field(3, 1), ...b];
};
const z = (n: number) => (n >= 0 ? n * 2 : -n * 2 - 1);

// Clockwise square in tile space (y down): exterior ring.
const square = [9, z(100), z(100), 26, z(200), 0, 0, z(200), z(-200), 0, 15];

function testTile(height: number): Uint8Array {
  const feature = [
    ...packedField(2, [0, 0]),
    ...field(3, 0),
    ...varint(3),
    ...packedField(4, square),
  ];
  const layer = [
    ...bytesField(1, str("building")),
    ...bytesField(2, feature),
    ...bytesField(3, str("render_height")),
    ...bytesField(4, doubleValue(height)),
    ...field(5, 0),
    ...varint(4096),
    ...field(15, 0),
    ...varint(2),
  ];
  const other = [...bytesField(1, str("water")), ...field(15, 0), ...varint(2)];
  return new Uint8Array([...bytesField(3, other), ...bytesField(3, layer)]);
}

describe("vector tiles", () => {
  it("decodes geometry commands", () => {
    expect(decodeGeometry(square)).toEqual([
      [
        [100, 100],
        [300, 100],
        [300, 300],
        [100, 300],
        [100, 100],
      ],
    ]);
  });

  it("decodes only the wanted layers with their properties", () => {
    const layers = decodeTile(testTile(12), new Set(["building"]));
    expect(layers).toHaveLength(1);
    expect(layers[0].name).toBe("building");
    expect(layers[0].extent).toBe(4096);
    expect(layers[0].features[0].props.render_height).toBe(12);
  });

  it("turns building rings into lat/lng footprints and marks default heights", () => {
    const t = lngLatToTile(-1.2864, 36.8172, 14);
    const tile = { x: Math.floor(t.x), y: Math.floor(t.y), z: 14 };
    const mapped = featuresFromTiles([
      { ...tile, layers: decodeTile(testTile(12), new Set(["building"])) },
    ]);
    expect(mapped.buildings).toHaveLength(1);
    expect(mapped.buildings[0].ring).toHaveLength(4);
    expect(mapped.buildings[0].heightM).toBe(12);
    expect(mapped.buildings[0].heightSource).toBe("height");
    const d = featuresFromTiles([
      { ...tile, layers: decodeTile(testTile(5), new Set(["building"])) },
    ]);
    expect(d.buildings[0].heightSource).toBe("default");
  });

  it("round-trips tile maths and covers the radius", () => {
    const t = lngLatToTile(-1.2864, 36.8172, 14);
    const back = tileToLngLat(t.x, t.y, 14);
    expect(back.lat).toBeCloseTo(-1.2864, 6);
    expect(back.lng).toBeCloseTo(36.8172, 6);
    const tiles = tilesAround(-1.2864, 36.8172, 800);
    expect(tiles.length).toBeGreaterThanOrEqual(1);
    expect(tiles.length).toBeLessThanOrEqual(4);
  });
});

describe("vector tiles radius filter", () => {
  it("drops buildings outside the radius", () => {
    const t = lngLatToTile(-1.2864, 36.8172, 14);
    const tile = { x: Math.floor(t.x), y: Math.floor(t.y), z: 14 };
    const layers = decodeTile(testTile(12), new Set(["building"]));
    const far = featuresFromTiles([{ ...tile, layers }], {
      centre: { lat: 0.5, lng: 35 },
      radiusM: 500,
    });
    expect(far.buildings).toHaveLength(0);
  });
});
