// QR codes for UPI intents, rendered as a compact SVG path (no inline styles, so the
// hosted page's CSP stays strict). Colours come from the page's stylesheet via classes.
import qrcode from 'qrcode-generator';

export interface QrOptions {
  /** Quiet-zone width in modules. NPCI asks for at least 4. */
  margin?: number;
  /** Accessible label for screen readers. */
  label?: string;
}

/** The QR module matrix: true = dark. */
export function qrMatrix(data: string): boolean[][] {
  const code = qrcode(0, 'M');
  code.addData(data, 'Byte');
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => code.isDark(row, col)));
}

/** SVG markup for a QR code; one path of unit squares, scaled by the viewBox. */
export function qrSvg(data: string, options: QrOptions = {}): string {
  const margin = options.margin ?? 4;
  const matrix = qrMatrix(data);
  const size = matrix.length + margin * 2;
  let path = '';
  matrix.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) path += `M${x + margin} ${y + margin}h1v1h-1z`;
    });
  });
  const label = (options.label ?? 'UPI QR code').replace(/[<>&"]/g, '');
  return `<svg class="sp-qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect class="sp-qr-bg" width="${size}" height="${size}" fill="#fff"/><path class="sp-qr-fg" fill="#072654" d="${path}"/></svg>`;
}
