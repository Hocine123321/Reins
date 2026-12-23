/** Read the pixel size from a PNG's IHDR chunk, so a frame reports its real size. */
export function pngSize(buffer: Buffer): { width: number; height: number } {
  if (buffer.length >= 24 && buffer.toString('latin1', 1, 4) === 'PNG') {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  return { width: 0, height: 0 }
}
