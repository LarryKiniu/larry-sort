# larry-sort
Larry sort is a **recursive shearsort with a pluggable block**. It is a sorting network for hardware, written in JavaScript, that builds a sorter for n values out of one smaller sorter for about √n values.

The outer loop is shearsort (Sen, Scherson and Shamir, 1986). What this project adds is the recursive construction for any n, a proven and minimal number of rounds, pluggable blocks, exhaustive correctness checks and benchmarks. The full write-up is in [docs/recursive-shearsort.md](./docs/recursive-shearsort.md).

# Weird name?
Yes - I thought of naming it grid sort. But I like larry sort, because it has my name 

# How does it work?
If you have an array of numbers of size m like this:

![array](./assets/array.png)

You can put the numbers in a grid of size ![formula](./assets/sqrt-sqrt.png) like this:

&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;![grid](./assets/grid-1.png)

## Step 1

If you sort all even numbered rows in ascending order and all odd numbered rows in descending order like so:

![grid](./assets/grid-2.png)

You will end up with this:

&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;![grid](./assets/grid-3.png)

## Step 2

Next, sort all the columns in ascending order like this: 

&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;![grid](./assets/grid-4.png)

## Repeat

Repeat the above steps, ending with a row sort. The original rule was ![grid](./assets/sqrt-1.png) times. That always works, but fewer rounds are enough: `ceil(log2(rows)) + 1` row sorts, with a column sort between each pair (see [How many repeats?](#how-many-repeats)). Rows and columns are sorted with larry sort itself:  

1.  &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;![grid](./assets/grid-5.png) 

2.  &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;![grid](./assets/grid-6.png)  

3.  &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;![grid](./assets/grid-7.png)  

## Walk the grid 
Now walk the grid from left to right for even numbered rows and right to left for odd numbered rows like so:

![grid](./assets/grid-8.png) 

You will end up with your sorted array:

![grid](./assets/array2.png) 

# Installation
You can test the implementation of this algorithm by installing this package via npm or yarn.
```shell
npm install larry-sort
```

# Usage
```JavaScript
let sort = require('larry-sort');
let unsortedArray = [13,1,90,102,4,7,4,59,100,201,3,77,20,62];
let sortedArray = sort(unsortedArray);
console.log(sortedArray); //[1,3,4,4,7,13,20,59,62,77,90,100,102,201]
```

# Built for hardware
Larry sort is a sorting network: a fixed arrangement of compare-exchange units that depends only on the input size, never on the values. There are no branches, no data-dependent memory access and no variable timing. That makes it a good fit for chips, FPGAs and GPUs, and it is also constant-time, which matters for side-channel resistance.

What sets it apart from other sorting networks is its structure. The whole sorter is built from one kind of block.

## One block, reused everywhere
To sort n values, larry sort only needs a sorter for sqrt(n) values. It sorts every row with that block, then every column, and repeats. The block can be anything that sorts sqrt(n) inputs:

- **Larry sort itself**, recursively, down to a single comparator. This is the default.
- **A bitonic or odd-even block**, if you want a shallower sub-sorter. For n = 1,024 that gives 11 rounds of a 32-input bitonic sorter, depth 165 instead of 539.
- **An existing hardware sorter** you already have, such as a vendor IP core or a tested 32-input sorter. Larry sort scales it up to 1,024 inputs without redesigning it.

```JavaScript
const { buildNetwork } = require('larry-sort');
buildNetwork(1024);                        // recursive larry sort (default)
buildNetwork(1024, { block: 'bitonic' });  // bitonic sorter for each row/column
buildNetwork(1024, { block: 'odd-even' }); // Batcher odd-even merge sort block
buildNetwork(1024, { block: k => mySorter(k) }); // your own { layers, order } for k wires
```

This gives hardware designers several useful properties:

- **Design once, verify once.** You only design and verify one small block. The rest is fixed wiring that moves values between rows and columns.
- **Area/time trade-off.** You can place sqrt(n) blocks and sort a whole round at once, or place one block and stream the rows and columns through it. For n = 1,024 that is 32 blocks for 11 rounds, or 1 block used 352 times. Anything in between also works.
- **Any size.** The grid adapts to n directly. There is no need to round up to a power of two, as bitonic and odd-even merge sort do.
- **Fits 2D memory.** Each round reads whole rows or whole columns. That matches SRAM banks, DRAM rows, GPU tiles and matrix-transpose units, and it also works for external sorting where only sqrt(n) values fit in fast memory at once.
- **Pipelines naturally.** Every round has the same shape, so a pipeline of identical stages can keep new data flowing in while earlier data finishes.

`npm run bench` prints the block figures for any size:

| n | block size | rounds | blocks (all in parallel) | uses of 1 block |
|---|---|---|---|---|
| 16 | 4 | 5 | 4 | 20 |
| 100 | 10 | 9 | 10 | 90 |
| 1,024 | 32 | 11 | 32 | 352 |
| 4,096 | 64 | 13 | 64 | 832 |
| 10,000 | 100 | 15 | 100 | 1,500 |

## The flat network
`buildNetwork(n)` unrolls the recursion into a flat list of layers. Each layer is a set of compare-exchange units on separate wires, so one layer maps to one parallel hardware stage or clock cycle.

```JavaScript
const { buildNetwork } = require('larry-sort');
const net = buildNetwork(100);
// net.layers: array of layers, each a list of [lo, hi] compare-exchange pairs
// on disjoint wires, so one layer = one parallel hardware stage.
// net.order[k]: the wire holding the k-th smallest value at the end.
// net.depth, net.comparators
```

Empty grid cells hold +infinity, so any comparator touching one has a known outcome. It is either a no-op or a fixed rewire, and it is removed at build time. The network for n inputs therefore uses exactly n wires, which is what lets it be reused inside a bigger grid. Comparators are packed into the earliest layer they can run in.

## How many repeats?
The grid needs `ceil(log2(rows)) + 1` row sorts, with a column sort between each pair. The final column sort would be a no-op, so it is skipped. This answers the open question about the repeat count, and it is proven:

- Shearsort proves that `ceil(log2(rows))` passes of (snake row sort, column sort), plus one more snake row sort, sort the grid, as long as each row and column sort is correct.
- Each row and column sort is larry sort on fewer elements, so by induction it is correct. The base case is a single comparator. With any other block, correctness follows directly from shearsort, as long as the block sorts correctly.

`test.js` also checks this with the 0-1 principle. The network sorts all 2^n binary inputs for every n up to 20, with the default, bitonic and odd-even blocks. One pass fewer fails for every n from 3 to 16, so the count is also the minimum.

## Trade-offs compared with bitonic and odd-even merge sort
Larry sort trades raw size for structure. Fully unrolled down to single comparators, it is deeper and uses more comparators than bitonic sort or Batcher's odd-even merge sort, and the gap grows with n. Pick larry sort for its block structure. If the smallest possible network is the only goal, bitonic or odd-even merge sort is the better choice.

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

Using a bitonic block inside larry sort narrows the gap, but does not close it. Wire length is not an advantage of the flat network. Its comparators connect wires that a sub-sort has already relabeled, so laid out on a fixed 2D grid it is no more local than bitonic (`npm run bench` reports the share of row/column-aligned comparators and the longest wire). The block design, with fixed routing between rounds, is the form that keeps every block inside one row or one column.

Run on a CPU in JavaScript, any sorting network is slower than a native sort. The value is the parallel, fixed structure, not single-threaded speed.

# BigO stuff
## Space complexity
For an array of size m, the space complexity is **m**.
## Depth and size
With r = ceil(log2(sqrt(m))), depth follows D(m) ≈ (2r + 1) · D(sqrt(m)), and comparator count follows C(m) ≈ (2r + 1) · sqrt(m) · C(sqrt(m)).

# Testing and benchmarks
```shell
npm test        # correctness, including exhaustive 0-1 proofs for n <= 20
npm run bench   # compare with bitonic and odd-even merge sort
node bench.js 64 1000   # specific sizes
```

# Future
In the near future, I'm planning to:
1. Calculate the time complexity - ✅ (depth and comparator count above)
2. Improving the efficiency of the algorithm using memoization - replaced by a fixed network with cached layouts
3. Rows can be sorted in parallel (same applies to columns) - ✅ every layer is a set of independent comparators, and rows/columns can use any sorter block (`bitonic`, `odd-even` or your own). Next: emit Verilog/VHDL for both the flat network and the block design
4. If an array is nearly sorted, it would make more sense to add the elements to the grid the same way you walk the grid (instead of adding the default way) to reduce the number of operations - no longer applies: a sorting network does the same fixed work for every input, which is what makes it suitable for hardware. Reducing the number of rounds after the first pass is the open question instead (see the [write-up](./docs/recursive-shearsort.md#7-open-questions))
5. It would be nice to have implementations in other languages :  
    | Language | Link | Author |
    | -------- | --- | ------- |
    | c#       | [c#](https://gist.github.com/Cryru/baa09ba4c4792d33e2730acdeaf0df52) | [Vlad Abadzhiev](https://github.com/Cryru) |
6. And most importantly, I would love to prove the mathematical hypothesis this algorithm is based on (repeating the steps ![formula](./assets/sqrt-1.png) times) - ✅ sqrt(m) + 1 repeats always works but is more than needed; `ceil(log2(rows)) + 1` row sorts is proven and minimal (see "How many repeats?")

# Credits and related work
Larry sort builds on shearsort (Scherson, Sen and Shamir, 1986) and is checked with the 0-1 principle (Knuth, TAOCP Vol. 3, section 5.3.4). For sorting with fixed-size sorters, also see Leighton's columnsort (1985) and the n-sorter networks in [arXiv:1407.0961](https://arxiv.org/abs/1407.0961). The [write-up](./docs/recursive-shearsort.md) has the full list and explains how larry sort relates to each.

# License
MIT, see [LICENSE](./LICENSE).

# Get in touch
You can reach out to me on ngethelawrence@gmail.com