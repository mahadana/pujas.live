"use strict";

// Identify an image by its first bytes, never by the file name or the
// client-supplied mime type. Returns { mime, ext } or null.
//
// Only formats a browser renders as an image and that cannot carry script are
// allowed. SVG, HTML, PDF and everything else return null.

function startsWith(buffer, bytes, offset = 0) {
  if (buffer.length < offset + bytes.length) return false;
  return bytes.every((byte, i) => buffer[offset + i] === byte);
}

const ascii = (text) => Array.from(text).map((c) => c.charCodeAt(0));

function detectImage(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) {
    return { mime: "image/jpeg", ext: [".jpg", ".jpeg"] };
  }
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mime: "image/png", ext: [".png"] };
  }
  if (
    startsWith(buffer, ascii("GIF87a")) ||
    startsWith(buffer, ascii("GIF89a"))
  ) {
    return { mime: "image/gif", ext: [".gif"] };
  }
  if (
    startsWith(buffer, ascii("RIFF")) &&
    startsWith(buffer, ascii("WEBP"), 8)
  ) {
    return { mime: "image/webp", ext: [".webp"] };
  }
  return null;
}

module.exports = { detectImage };
