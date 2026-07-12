/**
 * QR 码矩阵生成器（基于 qrcode-generator 库）
 * 支持任意文本（Byte 模式），自动选择版本，EC Level L
 */

import createQrcode from 'qrcode-generator'

export function generateQrMatrix (text: string): number[][] {
  const qr = createQrcode(0, 'L')
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  const matrix: number[][] = []
  for (let r = 0; r < count; r++) {
    const row: number[] = []
    for (let c = 0; c < count; c++) {
      row.push(qr.isDark(r, c) ? 1 : 0)
    }
    matrix.push(row)
  }
  return matrix
}
