const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const multer = require('multer');
const { fail } = require('./util');
const UPLOADS = path.join(__dirname, '../uploads');
const FILES = path.join(__dirname, '../files'); // PDFs: not public, sent only after an access check
const upload = (mb) => multer({ storage: multer.memoryStorage(), limits: { fileSize: mb * 1024 * 1024, files: 6 } });
const name = (ext) => `${crypto.randomBytes(12).toString('hex')}.${ext}`;

async function saveImage(file) {
  if (!file) return undefined;
  const b = file.buffer;
  const ext = b.length < 12 ? null : b.readUInt32BE(0) === 0x89504e47 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.toString('latin1', 0, 4) === 'GIF8' ? 'gif'
    : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null;
  if (!ext) fail(400, 'Images must be PNG, JPG, WEBP or GIF.');
  const n = name(ext);
  await fs.writeFile(path.join(UPLOADS, n), b);
  return `/uploads/${n}`;
}
async function savePdf(file) {
  if (!file) return undefined;
  if (file.buffer.toString('latin1', 0, 5) !== '%PDF-') fail(400, 'Upload a PDF file.');
  const n = name('pdf');
  await fs.mkdir(FILES, { recursive: true });
  await fs.writeFile(path.join(FILES, n), file.buffer);
  return n;
}
module.exports = { upload, saveImage, savePdf, FILES, UPLOADS };
