'use strict';

const { buildNetwork } = require('./network');

function defaultCompare(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Sorts an array with the larry-sort network. Returns a new array and leaves
 * the input untouched.
 *
 * @param {Array} array
 * @param {(a, b) => number} [compare] standard comparator, ascending
 */
function sort(array, compare = defaultCompare) {
    const network = buildNetwork(array.length);
    const wires = array.slice();
    for (const layer of network.layers) {
        for (const [lo, hi] of layer) {
            if (compare(wires[lo], wires[hi]) > 0) {
                const tmp = wires[lo];
                wires[lo] = wires[hi];
                wires[hi] = tmp;
            }
        }
    }
    return network.order.map(i => wires[i]);
}

module.exports = sort;
module.exports.sort = sort;
module.exports.buildNetwork = buildNetwork;
module.exports.blocks = require('./blocks');
