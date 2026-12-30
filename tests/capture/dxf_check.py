import glob, sys, os
import ezdxf
from ezdxf import recover
from ezdxf.addons.drawing import RenderContext, Frontend
from ezdxf.addons.drawing.matplotlib import MatplotlibBackend
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
bad = 0
for f in sorted(glob.glob("out/dxf/*.dxf")):
    doc, auditor = recover.readfile(f)
    errs = len(auditor.errors); fixes = len(auditor.fixes)
    msp = doc.modelspace()
    kinds = {}
    for e in msp: kinds[e.dxftype()] = kinds.get(e.dxftype(), 0) + 1
    print(os.path.basename(f), "version", doc.dxfversion, "errors", errs, "fixes", fixes, "layers", len(doc.layers), "blocks", [b.name for b in doc.blocks if not b.name.startswith("*")], kinds)
    for e in auditor.errors[:10]: print("  ERR", e.message)
    bad += errs
    # Render each sheet frame (outer A3 rectangle on A-TTLB) separately.
    frames = []
    for e in msp.query('POLYLINE[layer=="A-TTLB"]'):
        pts = [v.dxf.location for v in e.vertices]
        xs = [p.x for p in pts]; ys = [p.y for p in pts]
        frames.append((min(xs), min(ys), max(xs), max(ys)))
    # outer frames: the larger of each nested pair -> those starting at y=0
    outer = sorted([fr for fr in frames if abs(fr[1]) < 1e-6], key=lambda r: r[0])
    for i, (x0, y0, x1, y1) in enumerate(outer):
        fig = plt.figure(figsize=(16.5, 11.7), dpi=110)
        ax = fig.add_axes([0, 0, 1, 1])
        ctx = RenderContext(doc)
        Frontend(ctx, MatplotlibBackend(ax)).draw_layout(msp, finalize=True)
        ax.set_xlim(x0, x1); ax.set_ylim(y0, y1); ax.set_aspect("equal")
        fig.savefig(f"out/dxf/{os.path.basename(f)[:-4]}_sheet{i}.png", facecolor="white")
        plt.close(fig)
print("TOTAL_ERRORS", bad)
sys.exit(1 if bad else 0)
