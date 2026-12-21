import json
import math
import re
import sys

import ezdxf
from context_features import visual_context
from ezdxf import path
from shapely.geometry import LineString, MultiPoint, Point, mapping
from shapely.ops import polygonize, snap, unary_union

VECTOR_TYPES = {
    'LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'SPLINE', 'ELLIPSE'
}


def vector_lines(entity, allow_hatch=False):
    """Flatten original geometry, without cutting it or creating new plots."""
    kind = entity.dxftype()
    if kind in VECTOR_TYPES:
        paths = (path.make_path(entity),)
    elif allow_hatch and kind in ('HATCH', 'MPOLYGON'):
        paths = path.from_hatch(entity)
    else:
        return
    for curve in paths:
        points = [(v.x, v.y) for v in curve.flattening(distance=0.5)]
        if len(points) > 1 and all(math.isfinite(v) for p in points for v in p):
            yield LineString(points)


def nearby(line, bounds):
    """Keep whole context paths within a padded layout extent; never trim them."""
    x0, y0, x1, y1 = bounds
    margin = max(x1 - x0, y1 - y0) * 0.10
    a, b, c, d = line.bounds
    return a >= x0 - margin and b >= y0 - margin and c <= x1 + margin and d <= y1 + margin


def extract(filename, layer='PLOTS', extra_layers=''):
    doc = ezdxf.readfile(filename)
    model = doc.modelspace()
    plot_layer = layer.strip().casefold()
    # AutoCAD often stores the site boundary and hatch boundaries on layer 0.
    # Explicit extra layers override the default. Use NONE to disable extras.
    extra = {item.strip().casefold() for item in extra_layers.split(',') if item.strip()}
    if not extra and plot_layer == 'plots':
        extra = {'0'}
    extra.discard(plot_layer)
    extra.discard('none')
    lines, labels = [], []
    context, skipped = [], 0

    # Preserve the previous plot extraction and polygonization algorithm.
    for entity in model:
        if entity.dxf.layer.casefold() != plot_layer:
            continue
        kind = entity.dxftype()
        if kind in ('TEXT', 'MTEXT'):
            text = entity.dxf.text if kind == 'TEXT' else entity.plain_text()
            if re.fullmatch(r'\d+[A-Za-z]?', text.strip()):
                labels.append((text.strip(), Point(entity.dxf.insert.x, entity.dxf.insert.y)))
        elif kind in VECTOR_TYPES:
            try:
                lines.extend(vector_lines(entity))
            except (ValueError, TypeError, ezdxf.DXFError):
                pass

    if not lines:
        raise ValueError('No supported lines found in selected plot layer')

    vertices = MultiPoint([point for line in lines for point in line.coords])
    union = unary_union([snap(line, vertices, 0.1) for line in lines])
    bounds = union.bounds
    polys = sorted(
        (p for p in polygonize(union) if p.is_valid and p.area > 1),
        key=lambda p: (-p.centroid.y, p.centroid.x)
    )
    candidates = []
    for i, polygon in enumerate(polys):
        found = [number for number, point in labels if polygon.contains(point)]
        pos = polygon.representative_point()
        candidates.append(dict(
            id=i+1, number=found[0] if len(found)==1 else '',
            labels=found, geometry=mapping(polygon),
            point=[pos.x,pos.y], cadArea=polygon.area
        ))

    # Hatches and additional layers are VISUAL ONLY. Do not polygonize them.
    # Do not import remote hatches, dimension graphics, or the sheet frame.
    for entity in model:
        layer_name = entity.dxf.layer.casefold()
        if layer_name not in extra and not (
            layer_name == plot_layer and entity.dxftype() in ('HATCH','MPOLYGON')
        ):
            continue
        try:
            for line in vector_lines(entity, allow_hatch=True):
                if nearby(line, bounds):
                    context.append(line)
                else:
                    skipped += 1
        except (ValueError, TypeError, ezdxf.DXFError, NotImplementedError):
            skipped += 1

    # Exact duplicate paths are unnecessary, but never alter original plots.
    base = [list(line.coords) for line in lines]
    seen = {tuple(line) for line in base}
    additional = []
    for line in context:
        points = list(line.coords)
        key = tuple(points)
        if key in seen or tuple(reversed(points)) in seen:
            continue
        seen.add(key)
        additional.append(points)

    all_lines = base + additional
    display_bounds = MultiPoint([p for line in all_lines for p in line]).bounds
    visual_regions, visual_labels = visual_context(model, candidates, additional, bounds)
    return dict(
        visualRegions=visual_regions,
        visualLabels=visual_labels,
        bounds=bounds,
        displayBounds=display_bounds,
        units=doc.units,
        layers=sorted({e.dxf.layer for e in model}),
        plotLayer=layer,
        contextLayers=sorted(extra),
        contextLines=additional,
        contextPathsSkipped=skipped,
        candidates=candidates,
        lines=all_lines
    )


if __name__ == '__main__':
    try:
        result = extract(
            sys.argv[1],
            sys.argv[2] if len(sys.argv)>2 else 'PLOTS',
            sys.argv[3] if len(sys.argv)>3 else ''
        )
        print(json.dumps(result, allow_nan=False))
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
