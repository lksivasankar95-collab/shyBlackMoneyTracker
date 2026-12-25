/**
 * Single entry point for pdf.js. The "legacy" build is used because the default
 * one needs browser features that older Android WebViews do not have.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

// Without this, getDocument() fails in the browser and no PDF can be read.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export async function openPdf(arrayBuffer, password) {
  return pdfjs.getDocument({
    // pdf.js takes ownership of the buffer; hand it a copy so the caller can
    // open the same file again (password retry, OCR fallback).
    data: new Uint8Array(arrayBuffer.slice(0)),
    password: password || undefined,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise
}
