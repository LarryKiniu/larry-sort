# Larry sort: recursive shearsort with a pluggable block

Larry Kiniu

## Summary

Larry sort is a sorting network built from one kind of part: a sorter for about √n values, called the block. It puts n values on a √n × √n grid, then sorts the rows and the columns with the block, a fixed number of times. The block can be larry sort itself, applied recursively down to a single comparator, or any other sorting network, such as bitonic sort or an existing hardware sorter.

The outer loop is shearsort (Sen, Scherson and Shamir, 1986). This note does not claim a new sorting network. It contributes:

- a clean construction of recursive shearsort for any n, with padding resolved at build time, so the network for n inputs uses exactly n wires
- the number of row and column rounds, `ceil(log2(rows)) + 1` row sorts, with a proof that it is correct for every n, and exhaustive checks showing it is minimal for small n
- a pluggable block, so any sorter for about √n values can be scaled up to n values
- measured depth and comparator counts against bitonic sort and Batcher's odd-even merge sort
- an open-source implementation, with exhaustive 0-1 tests: https://github.com/LarryKiniu/larry-sort

## 1. The algorithm

Given n values:

1. Lay them out row by row on a grid with `cols = ceil(sqrt(n))` and `rows = ceil(n / cols)`. Empty cells hold +∞.
2. Sort even rows ascending and odd rows descending. This is snake order.
3. Sort every column ascending.
4. Repeat steps 2–3 so there are `ceil(log2(rows)) + 1` row sorts in total, with a column sort between each pair.
5. Read the grid in snake order: left to right on even rows, right to left on odd rows.

Every row sort and column sort in steps 2–3 is done by the block. All rows in a round are independent, and so are all columns, so a round runs as one parallel step of blocks.

The final column sort is left out. After the last row sort the grid is already sorted in snake order, and sorting the columns again changes nothing.

## 2. Why it is correct

**Shearsort.** For a grid with `rows` rows, `ceil(log2(rows))` passes of (snake row sort, column sort), followed by one more snake row sort, sort the grid in snake order. This holds whenever each row sort and column sort is correct. The usual proof uses the 0-1 principle. After each pass, the number of rows that mix 0s and 1s at least halves.

**Induction.** With the default block, each row and column sort is larry sort on at most `cols < n` values (for n > 2), so it is correct by induction. The base case n = 2 is a single comparator, and n ≤ 1 needs nothing. With any other block, correctness follows directly from shearsort, provided the block sorts correctly.

**Padding.** Empty cells hold +∞. A comparator whose upper wire is +∞ never swaps. A comparator whose lower wire is +∞ always swaps, which is a fixed relabeling of wires rather than a real comparison. Both kinds are removed when the network is built. So the network for n inputs uses exactly n wires, 0 to n−1, and it can be reused unchanged as a block inside a larger grid.

**Exhaustive checks.** A comparator network sorts every input if and only if it sorts every 0/1 input. The test suite runs all 2^n binary inputs at once (one bit per input) and checks:

- every n from 0 to 20 sorts, with the default block, the bitonic block and the odd-even block
- one row sort fewer fails for every n from 3 to 16, so the round count is the minimum for those sizes

## 3. Measurements

Depth is the number of parallel layers, which is pipeline stages or clock cycles when fully unrolled. Comparators is the number of compare-exchange units. Every network is padded with +∞ and pruned the same way, so sizes that are not powers of two are compared fairly. Run `npm run bench` to reproduce.

| n | larry depth | larry + bitonic block depth | bitonic depth | odd-even depth |
|---|---|---|---|---|
| 16 | 15 | 15 | 10 | 10 |
| 100 | 135 | 90 | 28 | 28 |
| 1,024 | 539 | 165 | 55 | 55 |
| 4,096 | 1,365 | 273 | 78 | 78 |
| 10,000 | 2,025 | 420 | 105 | 105 |

| n | larry comparators | larry + bitonic block comparators | bitonic comparators | odd-even comparators |
|---|---|---|---|---|
| 16 | 120 | 120 | 80 | 63 |
| 100 | 5,580 | 3,780 | 1,334 | 1,104 |
| 1,024 | 187,264 | 84,480 | 28,160 | 24,063 |
| 4,096 | 1,863,680 | 559,104 | 159,744 | 139,263 |
| 10,000 | 8,370,000 | 2,001,000 | 515,216 | 456,229 |

As a single flat network, larry sort is deeper and larger than bitonic or odd-even merge sort, and the gap grows with n. With the default block, the depth follows D(n) ≈ (log₂n + 1) · D(√n). Each level of recursion multiplies the depth by another log factor. Plugging in a bitonic block removes the recursion and gives depth (2⌈log₂ rows⌉ + 1) · D_bitonic(√n), roughly log³n.

Wire length is not an advantage of the flat network. Each sub-sort leaves its outputs on relabeled wires, so on a fixed 2D layout only about 55–66% of larry sort's comparators lie in one row or column. For bitonic sort the figure is about 80–94%. The block form below, with fixed routing between rounds, is the one that keeps each block inside a single row or column.

## 4. Where it is useful

Larry sort is worth using for its structure, not its size:

- **Only a small sorter is available.** Merge-based networks scale up by adding merge stages. Larry sort scales a k-input sorter up to about k² values using only that sorter, in `2⌈log₂ k⌉ + 1` rounds. Examples are a fixed sorter core on an FPGA, a GPU warp-level sort, or a sort instruction in an accelerator.
- **Area/time trade-off.** You can place √n blocks and run a round in one step, or place a single block and stream every row and column through it. For n = 1,024 with a 32-input block, that is 11 rounds of 32 blocks, or 352 uses of one block.
- **Row and column hardware.** Processor meshes, systolic arrays, and memories with cheap row or column access (or transpose units) match the access pattern directly. Each round reads whole rows or whole columns.
- **Any size.** The grid adapts to n directly. There is no rounding up to a power of two.
- **Data-oblivious.** The comparisons never depend on the data, so timing is constant. That suits side-channel-resistant code.
- **Teaching.** It has a short proof, a visual explanation, and exhaustive tests that are easy to run.

## 5. Where it is not the right choice

- **Smallest fully unrolled network.** Use bitonic or odd-even merge sort.
- **Oblivious sorting in MPC, secure enclaves or ORAM.** There every comparator has a cost, and larry sort uses several times more.
- **Sorting with k-sorters when k can be larger than √n.** Leighton's columnsort sorts in a constant number of sorting passes once the columns are large enough (column length k ≥ 2(s − 1)² for s columns, so roughly k ≥ 1.26 · n^(2/3)). Larry sort needs about log k rounds, but it works when k is only about √n.

## 6. Related work

- K. E. Batcher, "Sorting networks and their applications", AFIPS Spring Joint Computer Conference, 1968. Bitonic and odd-even merge sort.
- I. D. Scherson, S. Sen and A. Shamir, "Shear sort: A true two-dimensional sorting technique for VLSI networks", International Conference on Parallel Processing, 1986. The outer loop used here.
- F. T. Leighton, "Tight bounds on the complexity of parallel sorting", IEEE Transactions on Computers, 1985. Columnsort.
- J. M. Marberg and E. Gafni, "Sorting in constant number of row and column phases on a mesh", Algorithmica, 1988. Rotatesort.
- S. Olariu, M. C. Pinotti et al., ["An optimal hardware-algorithm for sorting using a fixed-size parallel sorting device"](https://scispace.com/pdf/an-optimal-hardware-algorithm-for-sorting-using-a-fixed-size-k33ve58vf5.pdf), IEEE Transactions on Computers. Sorting N values with a fixed p-sorter in hardware.
- F. Shi et al., ["An Enhanced Multiway Sorting Network Based on n-Sorters"](https://arxiv.org/abs/1407.0961), arXiv:1407.0961, 2014. Sorting networks built from n-sorters, based on a modified columnsort (SS-Mk).
- D. E. Knuth, *The Art of Computer Programming, Vol. 3: Sorting and Searching*, section 5.3.4. Sorting networks and the 0-1 principle.

## 7. Open questions

- **Fewer rounds.** After the first pass the grid is nearly sorted. Can later rounds be cheaper than a full sort, for example a merge?
- **Rounds with a √n block.** How does the round count compare with rotatesort and other mesh sorts when the block size is fixed at √n?
- **Real hardware.** What are the area, clock speed and latency on an FPGA, compared with bitonic and n-sorter networks?

## Reproducing

```shell
git clone https://github.com/LarryKiniu/larry-sort
cd larry-sort
npm test          # correctness, including exhaustive 0-1 checks for n <= 20
npm run bench     # tables in section 3
```
