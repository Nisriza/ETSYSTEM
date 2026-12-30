"""Export a scikit-learn ``RandomForestRegressor`` to a compact, dependency-free
binary format consumed by ``api/predict.py`` on Vercel.

Why this exists
---------------
Vercel caps a single Python function bundle at 225 MB (and the limit shrinks as
the platform optimises). scikit-learn imports SciPy, which alone is ~200 MB on
Linux, so a deployed function that does ``import sklearn`` cannot fit. We instead
serialise the fitted trees once at training time and walk them with the Python
standard library only -- no numpy, pandas, scikit-learn or joblib at runtime.

Binary format (little-endian)
-----------------------------
    magic        8 bytes   b'ETSFORST'
    version      uint32    1
    n_trees      uint32
    n_features   uint32
    n_nodes      uint32    total nodes across all trees
    offsets      int32[n_trees]   global index of each tree's root node
    features     int16[n_nodes]   feature index per node (-1 for leaves)
    thresholds   float64[n_nodes]
    left         int32[n_nodes]   global left child index (-1 for leaves)
    rights       int32[n_nodes]   global right child index (-1 for leaves)
    values       float32[n_nodes] leaf prediction (only meaningful for leaves)

The file is gzip-compressed on disk.
"""
from __future__ import annotations

import gzip
import json
import os
import struct
import sys
from array import array

import numpy as np

MAGIC = b'ETSFORST'
VERSION = 1


def _assert_itemsizes() -> None:
    sizes = {
        'i': array('i').itemsize,
        'h': array('h').itemsize,
        'd': array('d').itemsize,
        'f': array('f').itemsize,
    }
    expected = {'i': 4, 'h': 2, 'd': 8, 'f': 4}
    if sizes != expected:
        raise RuntimeError(f'Unsupported array item sizes {sizes}; expected {expected}')


def export_forest(model, output_dir: str) -> str:
    """Write ``model_forest.bin.gz`` and ``model_columns.json`` into ``output_dir``."""
    _assert_itemsizes()
    trees = model.estimators_
    n_trees = len(trees)
    n_features = int(model.n_features_in_)

    offsets = array('i')
    features = array('h')
    thresholds = array('d')
    lefts = array('i')
    rights = array('i')
    values = array('f')

    node_base = 0
    for estimator in trees:
        tree = estimator.tree_
        count = int(tree.node_count)
        offsets.append(node_base)

        feat = np.asarray(tree.feature, dtype=np.int32)
        feat[feat < 0] = -1
        features.frombytes(feat.astype(np.int16).tobytes())

        thresholds.frombytes(np.asarray(tree.threshold, dtype=np.float64).tobytes())

        cl = np.asarray(tree.children_left, dtype=np.int64)
        cr = np.asarray(tree.children_right, dtype=np.int64)
        left = np.where(cl >= 0, cl + node_base, -1).astype(np.int32)
        right = np.where(cr >= 0, cr + node_base, -1).astype(np.int32)
        lefts.frombytes(left.tobytes())
        rights.frombytes(right.tobytes())

        # RandomForestRegressor stores one value per node at [node, 0, 0].
        leaf_values = np.asarray(tree.value[:, 0, 0], dtype=np.float32)
        values.frombytes(leaf_values.tobytes())

        node_base += count

    n_nodes = len(features)
    if len(thresholds) != n_nodes or len(values) != n_nodes:
        raise RuntimeError('Node arrays are inconsistent')

    header = MAGIC + struct.pack('<IIII', VERSION, n_trees, n_features, n_nodes)
    payload = bytearray(header)
    payload += offsets.tobytes()
    payload += features.tobytes()
    payload += thresholds.tobytes()
    payload += lefts.tobytes()
    payload += rights.tobytes()
    payload += values.tobytes()

    bin_path = os.path.join(output_dir, 'model_forest.bin.gz')
    with gzip.open(bin_path, 'wb', compresslevel=9) as handle:
        handle.write(payload)

    columns = list(getattr(model, 'feature_names_in_', []))
    if not columns:
        raise RuntimeError('Model has no feature_names_in_; cannot export column order')
    columns_path = os.path.join(output_dir, 'model_columns.json')
    with open(columns_path, 'w', encoding='utf-8') as handle:
        json.dump([str(c) for c in columns], handle)

    return bin_path


def main() -> int:
    import joblib

    output_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'output')
    model_path = os.path.join(output_dir, 'model.pkl.gz')
    if not os.path.exists(model_path):
        model_path = os.path.join(output_dir, 'model.pkl')
    if not os.path.exists(model_path):
        print(f'No model found in {output_dir}', file=sys.stderr)
        return 1

    if model_path.endswith('.gz'):
        with gzip.open(model_path, 'rb') as handle:
            model = joblib.load(handle)
    else:
        model = joblib.load(model_path)

    out = export_forest(model, output_dir)
    print(f'Wrote {out} ({os.path.getsize(out)} bytes)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
