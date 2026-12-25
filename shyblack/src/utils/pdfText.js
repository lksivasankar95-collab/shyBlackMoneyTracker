/**
 * jsPDF's built-in fonts only cover Latin-1. The rupee sign is outside it and
 * prints as a stray "¹", so amounts in PDFs are written as "Rs. 1,250".
 */
export function pdfSafe(text) {
  return String(text ?? '')
    .replace(/₹\s*/g, 'Rs. ')
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/[\u2212\u2011]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
}

/** True when a built-in PDF font can print every character. */
export function isPdfPrintable(text) {
  // eslint-disable-next-line no-control-regex
  return /^[\x00-\xff–—•…]*$/.test(pdfSafe(text))
}
