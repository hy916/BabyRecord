/**
 * 轻量 QR 码矩阵生成器（Alphanumeric mode, Version 2, Error correction L）
 * 适用于微信小程序中生成包含短文本的二维码
 */

// GF(256) 运算表
const EXP_TABLE: number[] = []
const LOG_TABLE: number[] = new Array(256)
;(function initGaloisField () {
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP_TABLE[i] = x
    LOG_TABLE[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    EXP_TABLE[i] = EXP_TABLE[i - 255]
  }
})()

function gfMul (a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return EXP_TABLE[(LOG_TABLE[a] + LOG_TABLE[b]) % 255]
}

function gfPolyMul (p1: number[], p2: number[]): number[] {
  const result = new Array(p1.length + p2.length - 1).fill(0)
  for (let i = 0; i < p1.length; i++) {
    for (let j = 0; j < p2.length; j++) {
      result[i + j] ^= gfMul(p1[i], p2[j])
    }
  }
  return result
}

function gfPolyRest (dividend: number[], divisor: number[]): number[] {
  const result = [...dividend]
  for (let i = 0; i < dividend.length - (divisor.length - 1); i++) {
    const coef = result[i]
    if (coef !== 0) {
      for (let j = 1; j < divisor.length; j++) {
        result[i + j] ^= gfMul(divisor[j], coef)
      }
    }
  }
  return result.slice(result.length - divisor.length + 1)
}

function rsGenerator (nsym: number): number[] {
  let g = [1]
  for (let i = 0; i < nsym; i++) {
    g = gfPolyMul(g, [1, EXP_TABLE[i]])
  }
  return g
}

// 编码字符集 (alphanumeric)
const ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'

function encodeAlphanumeric (text: string): number[] {
  const bits: number[] = []
  let i = 0
  for (; i + 1 < text.length; i += 2) {
    const v = ALPHA.indexOf(text[i]) * 45 + ALPHA.indexOf(text[i + 1])
    for (let b = 10; b >= 0; b--) bits.push((v >> b) & 1)
  }
  if (i < text.length) {
    const v = ALPHA.indexOf(text[i])
    for (let b = 5; b >= 0; b--) bits.push((v >> b) & 1)
  }
  return bits
}

// Version 2 (25x25) with error correction L
const VERSION = 2
const MODULE_COUNT = 25
const EC_CODEWORDS = 7 // error correction codewords for version 2, level L
const DATA_CODEWORDS = 22 // data codewords for version 2, level L (44 - 7*2)
const REMAINDER_BITS = 7 // version 2 remainder bits

// 位操作模式指示符
const MODE_INDICATOR = [0, 0, 1, 0] // alphanumeric

// Version 2 字符计数指示符长度 (9 bits)
const CHAR_COUNT_LEN = 9

export function generateQrMatrix (text: string): number[][] {
  const upperText = text.toUpperCase()
  // 编码
  const dataBits = [
    ...MODE_INDICATOR,
    ...numberToBits(upperText.length, CHAR_COUNT_LEN),
    ...encodeAlphanumeric(upperText),
  ]

  // 终止符 (最多4位)
  const terminatorLen = Math.min(4, DATA_CODEWORDS * 8 - dataBits.length)
  for (let i = 0; i < terminatorLen; i++) dataBits.push(0)

  // 补齐到 8 的倍数
  while (dataBits.length % 8 !== 0) dataBits.push(0)

  // 补齐字节
  const padBytes = [0xec, 0x11]
  let padIdx = 0
  while (dataBits.length < DATA_CODEWORDS * 8) {
    const b = padBytes[padIdx % 2]
    for (let i = 7; i >= 0; i--) dataBits.push((b >> i) & 1)
    padIdx++
  }

  // 转换为码字
  const dataCodewords: number[] = []
  for (let i = 0; i < dataBits.length; i += 8) {
    let w = 0
    for (let b = 0; b < 8; b++) w = (w << 1) | dataBits[i + b]
    dataCodewords.push(w)
  }

  // 纠错码字
  const generator = rsGenerator(EC_CODEWORDS)
  const message = [...dataCodewords, ...new Array(EC_CODEWORDS).fill(0)]
  const ecCodewords = gfPolyRest(message, generator)

  // 最终码字序列
  const finalCodewords = [...dataCodewords, ...ecCodewords]

  // 转为位流
  const bitStream: number[] = []
  for (const cw of finalCodewords) {
    for (let b = 7; b >= 0; b--) bitStream.push((cw >> b) & 1)
  }

  // 添加剩余位
  for (let i = 0; i < REMAINDER_BITS; i++) bitStream.push(0)

  // 创建空矩阵
  const matrix: (number | null)[][] = Array.from(
    { length: MODULE_COUNT },
    () => new Array(MODULE_COUNT).fill(null),
  )

  // 放置定位图案
  placeFinderPattern(matrix, 0, 0)
  placeFinderPattern(matrix, 0, MODULE_COUNT - 7)
  placeFinderPattern(matrix, MODULE_COUNT - 7, 0)
  placeTimingPatterns(matrix)
  placeAlignmentPattern(matrix, 18, 18)
  placeDarkModule(matrix)
  reserveFormatArea(matrix)

  // 填充数据
  let bitIdx = 0
  let goingUp = true
  for (let col = MODULE_COUNT - 1; col > 0; col -= 2) {
    if (col === 6) col = 5 // 跳过垂直时序列

    for (let row = 0; row < MODULE_COUNT; row++) {
      const r = goingUp ? MODULE_COUNT - 1 - row : row
      for (let c = 0; c < 2; c++) {
        const cc = col - c
        if (matrix[r][cc] === null) {
          matrix[r][cc] = bitIdx < bitStream.length ? bitStream[bitIdx] : 0
          bitIdx++
        }
      }
    }
    goingUp = !goingUp
  }

  // 掩码评估与选择 (使用模式 2)
  applyMask(matrix, 2)
  applyFormatInfo(matrix, 2)

  // 转为 number[][]
  return matrix.map((row) => row.map((v) => (v === null || v === 0 ? 0 : 1)))
}

function placeFinderPattern (matrix: (number | null)[][], row: number, col: number) {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r
      const cc = col + c
      if (rr < 0 || rr >= MODULE_COUNT || cc < 0 || cc >= MODULE_COUNT) continue
      const inFinder = r >= 0 && r <= 6 && c >= 0 && c <= 6
      const inBorder = (r === -1 || r === 7 || c === -1 || c === 7) && inOuter(r, c, r, c)
      matrix[rr][cc] = inFinder
        ? finderValue(r, c) ? 1 : 0
        : inBorder ? 0 : null
    }
  }
}

function inOuter (r: number, c: number, ...args: number[]): boolean {
  // 简化：整个外围都是分隔符
  return r === 7 || r === -1 || c === 7 || c === -1
}

function finderValue (r: number, c: number): boolean {
  // 7x7 定位图案
  if (r === 0 || r === 6 || c === 0 || c === 6) return true
  if (r >= 2 && r <= 4 && c >= 2 && c <= 4) return true
  return false
}

function placeTimingPatterns (matrix: (number | null)[][]) {
  // 水平 & 垂直时序
  for (let i = 8; i < MODULE_COUNT - 8; i++) {
    if (matrix[6][i] === null) matrix[6][i] = i % 2 === 0 ? 1 : 0
    if (matrix[i][6] === null) matrix[i][6] = i % 2 === 0 ? 1 : 0
  }
}

function placeAlignmentPattern (matrix: (number | null)[][], row: number, col: number) {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const rr = row + r
      const cc = col + c
      if (rr < 0 || rr >= MODULE_COUNT || cc < 0 || cc >= MODULE_COUNT) continue
      if (matrix[rr][cc] !== null && matrix[rr][cc] !== undefined) continue
      matrix[rr][cc] = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0) ? 1 : 0
    }
  }
}

function placeDarkModule (matrix: (number | null)[][]) {
  matrix[MODULE_COUNT - 8][8] = 1
}

function reserveFormatArea (matrix: (number | null)[][]) {
  for (let i = 0; i <= 8; i++) {
    if (matrix[i][8] === null) matrix[i][8] = -1
    if (matrix[8][i] === null) matrix[8][i] = -1
  }
  for (let i = MODULE_COUNT - 8; i < MODULE_COUNT; i++) {
    if (matrix[8][i] === null) matrix[8][i] = -1
  }
}

function applyMask (matrix: (number | null)[][], maskPattern: number) {
  for (let r = 0; r < MODULE_COUNT; r++) {
    for (let c = 0; c < MODULE_COUNT; c++) {
      if (matrix[r][c] === null || matrix[r][c] === -1) continue
      const invert =
        maskPattern === 2
          ? c % 3 === 0
          : false
      if (invert) matrix[r][c] = matrix[r][c] === 1 ? 0 : 1
    }
  }
}

function applyFormatInfo (matrix: (number | null)[][], maskPattern: number) {
  // Error correction level L (01), mask pattern 2 (010)
  const formatBits = [0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 1]
  const positions = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8],
    [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
    [8, MODULE_COUNT - 1], [8, MODULE_COUNT - 2], [8, MODULE_COUNT - 3],
    [8, MODULE_COUNT - 4], [8, MODULE_COUNT - 5], [8, MODULE_COUNT - 6], [8, MODULE_COUNT - 7],
    [MODULE_COUNT - 1, 8], [MODULE_COUNT - 2, 8], [MODULE_COUNT - 3, 8],
    [MODULE_COUNT - 4, 8], [MODULE_COUNT - 5, 8], [MODULE_COUNT - 6, 8], [MODULE_COUNT - 7, 8],
  ]
  for (let i = 0; i < formatBits.length; i++) {
    const [r, c] = positions[i]
    if (r < MODULE_COUNT && c < MODULE_COUNT) {
      matrix[r][c] = (matrix[r][c] === null || matrix[r][c] === -1 ? formatBits[i] : matrix[r][c])
    }
  }
}

function numberToBits (n: number, len: number): number[] {
  const bits: number[] = []
  for (let i = len - 1; i >= 0; i--) bits.push((n >> i) & 1)
  return bits
}

export function getModuleCount (): number {
  return MODULE_COUNT
}
