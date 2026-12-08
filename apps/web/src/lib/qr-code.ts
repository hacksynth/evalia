/**
 * Zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, Error Correction Level M, Versions 1–10).
 * Produces an exact boolean module matrix and crisp SVG markup for client pairing URIs.
 */

interface VersionSpec {
  version: number;
  maxBytes: number;
  ecCodewordsPerBlock: number;
  groups: ReadonlyArray<{ blocks: number; dataCodewords: number }>;
  alignmentCenters: readonly number[];
}

// ISO/IEC 18004 Table 9 (Error Correction Level M) & Annex E alignment coordinates
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, maxBytes: 14, ecCodewordsPerBlock: 10, groups: [{ blocks: 1, dataCodewords: 16 }], alignmentCenters: [] },
  { version: 2, maxBytes: 26, ecCodewordsPerBlock: 16, groups: [{ blocks: 1, dataCodewords: 28 }], alignmentCenters: [6, 18] },
  { version: 3, maxBytes: 42, ecCodewordsPerBlock: 26, groups: [{ blocks: 1, dataCodewords: 44 }], alignmentCenters: [6, 22] },
  { version: 4, maxBytes: 62, ecCodewordsPerBlock: 18, groups: [{ blocks: 2, dataCodewords: 32 }], alignmentCenters: [6, 26] },
  { version: 5, maxBytes: 84, ecCodewordsPerBlock: 24, groups: [{ blocks: 2, dataCodewords: 43 }], alignmentCenters: [6, 30] },
  { version: 6, maxBytes: 106, ecCodewordsPerBlock: 16, groups: [{ blocks: 4, dataCodewords: 27 }], alignmentCenters: [6, 34] },
  { version: 7, maxBytes: 122, ecCodewordsPerBlock: 18, groups: [{ blocks: 4, dataCodewords: 31 }], alignmentCenters: [6, 22, 38] },
  {
    version: 8,
    maxBytes: 152,
    ecCodewordsPerBlock: 22,
    groups: [
      { blocks: 2, dataCodewords: 38 },
      { blocks: 2, dataCodewords: 39 },
    ],
    alignmentCenters: [6, 24, 42],
  },
  {
    version: 9,
    maxBytes: 180,
    ecCodewordsPerBlock: 22,
    groups: [
      { blocks: 3, dataCodewords: 36 },
      { blocks: 2, dataCodewords: 37 },
    ],
    alignmentCenters: [6, 26, 46],
  },
  {
    version: 10,
    maxBytes: 213,
    ecCodewordsPerBlock: 26,
    groups: [
      { blocks: 4, dataCodewords: 43 },
      { blocks: 1, dataCodewords: 44 },
    ],
    alignmentCenters: [6, 28, 50],
  },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] = rem[j]! ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

export function computeFormatBits(maskPattern: number): number {
  // EC Level M = 0b00
  const data = (0b00 << 3) | (maskPattern & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

export function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const totalDataCodewords = spec.groups.reduce((sum, g) => sum + g.blocks * g.dataCodewords, 0);
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for V1-9, 16 bits for V10+
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const byte of bytes) {
    pushBits(byte, 8);
  }

  const maxBits = totalDataCodewords * 8;
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, maxBits - bits.length);
  pushBits(0, terminatorLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataCodewords = new Uint8Array(totalDataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j]!;
    }
    dataCodewords[i] = b;
  }

  // Alternating pad codewords 0xEC, 0x11
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  for (let i = bits.length / 8; i < totalDataCodewords; i++) {
    dataCodewords[i] = padBytes[padIdx % 2]!;
    padIdx++;
  }

  // Split into RS blocks
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const group of spec.groups) {
    for (let b = 0; b < group.blocks; b++) {
      const block = dataCodewords.subarray(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      dataBlocks.push(block);
      ecBlocks.push(rsComputeRemainder(block, spec.ecCodewordsPerBlock));
    }
  }

  // Interleave data codewords, then EC codewords
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  const totalCodewords = totalDataCodewords + ecBlocks.length * spec.ecCodewordsPerBlock;
  const result = new Uint8Array(totalCodewords);
  let outIdx = 0;

  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        result[outIdx++] = block[i]!;
      }
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i++) {
    for (const block of ecBlocks) {
      result[outIdx++] = block[i]!;
    }
  }

  return result;
}

function evaluateMask(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function computePenaltyScore(matrix: boolean[][]): number {
  const n = matrix.length;
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in row or column
  for (let r = 0; r < n; r++) {
    let runColor = matrix[r]![0]!;
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (matrix[r]![c]! === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = matrix[r]![c]!;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = matrix[0]![c]!;
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (matrix[r]![c]! === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = matrix[r]![c]!;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const color = matrix[r]![c]!;
      if (
        matrix[r]![c + 1]! === color &&
        matrix[r + 1]![c]! === color &&
        matrix[r + 1]![c + 1]! === color
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns with 4-module light margin
  const checkPattern = (arr: boolean[]) => {
    for (let i = 0; i <= arr.length - 11; i++) {
      const p1 =
        arr[i] &&
        !arr[i + 1] &&
        arr[i + 2] &&
        arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        !arr[i + 7] &&
        !arr[i + 8] &&
        !arr[i + 9] &&
        !arr[i + 10];
      const p2 =
        !arr[i] &&
        !arr[i + 1] &&
        !arr[i + 2] &&
        !arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        arr[i + 7] &&
        arr[i + 8] &&
        !arr[i + 9] &&
        arr[i + 10];
      if (p1 || p2) penalty += 40;
    }
  };
  for (let r = 0; r < n; r++) {
    checkPattern(matrix[r]!);
  }
  for (let c = 0; c < n; c++) {
    const colArr: boolean[] = [];
    for (let r = 0; r < n; r++) colArr.push(matrix[r]![c]!);
    checkPattern(colArr);
  }

  // Rule 4: Dark/light balance
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r]![c]) darkCount++;
    }
  }
  const percent = (darkCount * 100) / (n * n);
  const k = Math.floor(Math.abs(percent - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export interface QrMatrixResult {
  version: number;
  size: number;
  modules: boolean[][];
}

export function encodeQrMatrix(text: string): QrMatrixResult {
  const bytes = new TextEncoder().encode(text);
  const spec = VERSION_SPECS.find((v) => bytes.length <= v.maxBytes);
  if (!spec) {
    throw new Error(`QR payload too long (${bytes.length} bytes; max 213 bytes).`);
  }

  const size = 17 + spec.version * 4;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );

  const setFunctionModule = (r: number, c: number, dark: boolean) => {
    modules[r]![c] = dark;
    isFunction[r]![c] = true;
  };

  // Finder patterns + 1-module white separator
  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const isBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const isDark =
          !isBorder &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunctionModule(r, c, isDark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunctionModule(6, i, i % 2 === 0);
    setFunctionModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (isCorner) continue;
      const cr = centers[i]!;
      const cc = centers[j]!;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunctionModule(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info strips + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunction[8]![i] = true;
      isFunction[i]![8] = true;
    }
  }
  for (let i = size - 8; i < size; i++) {
    isFunction[8]![i] = true;
    isFunction[i]![8] = true;
  }
  setFunctionModule(4 * spec.version + 9, 8, true);

  // Version info blocks (V7+)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunctionModule(a, b, dark);
      setFunctionModule(b, a, dark);
    }
  }

  // Place data + EC bits in standard upward/downward 2-column zigzag
  const codewords = buildCodewords(bytes, spec);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunction[r]![c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          const byte = codewords[bitIdx >> 3]!;
          dark = ((byte >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        modules[r]![c] = dark;
      }
    }
    upward = !upward;
  }

  const writeFormatInfo = (target: boolean[][], mask: number) => {
    const bits = computeFormatBits(mask);
    // Bit 0 is LSB, bit 14 is MSB
    const getBit = (idx: number) => ((bits >> idx) & 1) === 1;

    // Top-left around finder
    for (let i = 0; i <= 5; i++) target[i]![8] = getBit(i);
    target[7]![8] = getBit(6);
    target[8]![8] = getBit(7);
    target[8]![7] = getBit(8);
    for (let i = 9; i < 15; i++) target[8]![14 - i] = getBit(i);

    // Bottom-left & top-right
    for (let i = 0; i < 8; i++) target[8]![size - 1 - i] = getBit(i);
    for (let i = 8; i < 15; i++) target[size - 15 + i]![8] = getBit(i);
  };

  // Evaluate all 8 masks and pick the lowest penalty
  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestMatrix: boolean[][] = modules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row, r) =>
      row.map((val, c) => (isFunction[r]![c] ? val : evaluateMask(mask, r, c) ? !val : val)),
    );
    writeFormatInfo(candidate, mask);
    const score = computePenaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  // Ensure format info matches bestMask
  void bestMask;
  return {
    version: spec.version,
    size,
    modules: bestMatrix,
  };
}

/**
 * Generates a single-path SVG data string (with 4-module quiet zone) for crisp rendering.
 */
export function buildQrSvgPath(matrix: boolean[][], quietZone = 4): {
  viewBoxSize: number;
  pathData: string;
} {
  const size = matrix.length;
  const viewBoxSize = size + quietZone * 2;
  const parts: string[] = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r]![c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return {
    viewBoxSize,
    pathData: parts.join(""),
  };
}
