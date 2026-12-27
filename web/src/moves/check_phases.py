"""Offline cross-check of movement phases on local traces. See CHECKED.md."""

import json
import math
import statistics
import sys
from pathlib import Path


# Film number, left-side joints, then hand-labelled start and turn times in seconds.
# Right-side joints follow their left-side counterparts in the pose landmark list.
TRAIN = {
    "pushup": (2, (11, 13, 15), [4.3, 9.6, 12.3, 17.1, 20.3, 26.1, 28.3, 34.1, 36.3],
               [6.9, 7.5, 14.9, 15.5, 22.9, 23.5, 31, 31.5]),
    "squat": (9, (23, 25, 27), [.5, 1.1, 3.7, 4.3, 6.9], [2.1, 2.7, 5.3, 5.9]),
    "situp": (11, (11, 23, 25), [3.7, 4.3, 5.9, 7.5], [2.7, 4.8, 6.9, 8.5]),
    "pullup": (14, (11, 13, 15), [2.7, 3.2, 3.7, 5.9], [1.1, 1.6, 4.8]),
}
CHECK = (10, [0, 3.2, 3.7, 6.9, 10.1, 10.7, 13.9], [1.6, 4.8, 5.3, 8.5, 12.3])


def compression(joints, indices):
    ratios = []
    for side in (0, 1):
        a, b, c = (joints[3 * (i + side):3 * (i + side + 1)] for i in indices)
        if any(len(p) != 3 or None in p or not all(map(math.isfinite, p)) for p in (a, b, c)):
            return None
        ab, bc = math.dist(a, b), math.dist(b, c)
        if min(ab, bc) <= 0.03:
            return None
        ratios.append(math.dist(a, c) / (ab + bc))
    return statistics.mean(ratios)


def trace(folder, film, indices):
    data = json.loads((folder / f"{film}.json").read_text())
    if data["n"] != film:
        raise ValueError(f"Wrong film in {film}.json")
    return [((f["t"] - 1000) / 1000, compression(f["joints"], indices)) for f in data["frames"]]


def samples(series, labels):
    for t in labels:
        time, value = min(series, key=lambda point: abs(point[0] - t))
        if abs(time - t) > 0.05 or value is None:
            raise ValueError(f"Missing labelled pose at {t} s")
        yield value


def cycles(series, start, turn):
    # Ignore the middle half between the fitted medians to avoid boundary chatter.
    ready, lowest, previous = False, None, None
    for time, value in series:
        if value is None:
            continue
        if previous is not None and time - previous > 0.6:
            ready, lowest = False, None
        previous = time
        if value >= (3 * start + turn) / 4:
            if lowest is not None:
                yield round(lowest[1], 2)
            ready, lowest = True, None
        elif ready and value <= (start + 3 * turn) / 4:
            if lowest is None or value < lowest[0]:
                lowest = (value, time)


def main(folder):
    fitted = {}
    for move, (film, indices, starts, turns) in TRAIN.items():
        series = trace(folder, film, indices)
        fitted[move] = tuple(statistics.median(samples(series, labels)) for labels in (starts, turns))
        print(move, len(starts) + len(turns), "labels, medians", *fitted[move])

    film, starts, turns = CHECK
    series = trace(folder, film, TRAIN["squat"][1])
    start, turn = fitted["squat"]
    midpoint = (start + turn) / 2
    print("Starts correct", sum(v > midpoint for v in samples(series, starts)), "of", len(starts))
    print("Turns correct", sum(v <= midpoint for v in samples(series, turns)), "of", len(turns))
    for stride in (1, 2, 3):
        print(f"{15 / stride:g} Hz, complete cycles at", list(cycles(series[::stride], start, turn)))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 check_phases.py TRACE_DIRECTORY")
    main(Path(sys.argv[1]))
