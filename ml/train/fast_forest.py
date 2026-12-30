"""Train the Random Forest quickly on a very large file.

Many rows share the same route, weekday and hour, so they have exactly the same
features. A tree can never separate them: it only needs their average and how
many there are. Grouping them first gives the same kind of trees as scikit-learn
builds from the single rows, from about 50 times fewer rows.

Each tree still draws its own random sample from the single rows (bootstrap), as
in RandomForestRegressor. Only the grouping is added.
"""
import numpy as np
from joblib import Parallel, delayed
from sklearn.ensemble import RandomForestRegressor


def fit_forest(X, y, same, n_estimators=20, random_state=42):
    """Same result type as RandomForestRegressor(...).fit(X, y).

    same: table with the columns that X is made from. Rows that are equal here
    are also equal in X.
    """
    y = np.asarray(y, dtype=float)
    # Number of the group that each row belongs to, in order of first appearance.
    keys = same.groupby(list(same.columns), sort=False).ngroup().to_numpy()
    groups = X[~same.duplicated().to_numpy()]

    model = RandomForestRegressor(n_estimators=n_estimators, n_jobs=-1, random_state=random_state)
    # A tiny fit sets up the scikit-learn object; its trees are replaced below.
    model.fit(groups, np.zeros(len(groups)))
    features = groups.to_numpy(dtype=np.float32)

    def grow(tree, seed):
        sample = np.random.default_rng(seed).integers(0, len(y), len(y))
        group = keys[sample]
        count = np.bincount(group, minlength=len(groups))
        total = np.bincount(group, weights=y[sample], minlength=len(groups))
        used = count > 0
        return tree.fit(features[used], total[used] / count[used], sample_weight=count[used])

    seeds = np.random.SeedSequence(random_state).spawn(n_estimators)
    model.estimators_ = Parallel(n_jobs=-1, prefer='threads')(
        delayed(grow)(tree, seed) for tree, seed in zip(model.estimators_, seeds)
    )
    return model
