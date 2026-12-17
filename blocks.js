'use strict';

/**
 * Sorter blocks that can be plugged into larry sort's rows and columns.
 *
 * A block is a function k => { layers, order } returning a sorting network on
 * exactly k wires (0..k-1): `layers` is a list of layers of [lo, hi]
 * compare-exchange pairs, and order[i] is the wire holding the i-th smallest
 * value at the end.
 *
 * Bitonic and odd-even merge sort are defined for powers of two. Here missing
 * inputs are +infinity and every comparator (i, j) has i < j with the minimum
 * on i, so padding at indices >= k never moves and comparators touching it
 * are dropped exactly. The result works for any k on exactly k wires.
 */

function pow2(n) {
    let p = 1;
    while (p < n) p <<= 1;
    return p;
}

const identity = k => Array.from({ length: k }, (_, i) => i);

// Bitonic sort, all-ascending form: the first merge step of each block pairs
// i with its mirror (i ^ (k - 1)) instead of reversing the direction.
function bitonic(n) {
    const N = pow2(n);
    const layers = [];
    for (let k = 2; k <= N; k <<= 1) {
        for (let j = k >> 1; j > 0; j >>= 1) {
            const layer = [];
            for (let i = 0; i < N; i++) {
                const p = j === k >> 1 ? i ^ (k - 1) : i ^ j;
                if (p > i && p < n) layer.push([i, p]);
            }
            if (layer.length) layers.push(layer);
        }
    }
    return { layers, order: identity(n) };
}

// Batcher's odd-even merge sort.
function oddEvenMerge(n) {
    const N = pow2(n);
    const layers = [];
    for (let p = 1; p < N; p <<= 1) {
        for (let k = p; k >= 1; k >>= 1) {
            const layer = [];
            for (let j = k % p; j + k < N; j += 2 * k) {
                for (let i = 0; i < k; i++) {
                    const a = i + j;
                    const b = a + k;
                    if (Math.floor(a / (2 * p)) === Math.floor(b / (2 * p)) && b < n) {
                        layer.push([a, b]);
                    }
                }
            }
            if (layer.length) layers.push(layer);
        }
    }
    return { layers, order: identity(n) };
}

module.exports = { bitonic, oddEvenMerge };
