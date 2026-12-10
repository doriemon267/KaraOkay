'use strict';

const path = require('path');
const fs = require('fs');
const multer = require('multer');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const {
  ALLOWED_MIDI_MIME,
  ALLOWED_MIDI_EXT,
  ALLOWED_SOUNDFONT_EXT,
} = require('../config/constants');

/**
 * Disk storage. Files land in uploads/<bucket>/ and are served read-only by
 * express.static from app.js. Names are randomised so two guests uploading
 * "myway.mid" never clobber each other.
 */

const ROOT = path.resolve(process.cwd(), env.uploadDir);

const ensureDir = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const BUCKETS = {
  midi: ensureDir(path.join(ROOT, 'midi')),
  soundfonts: ensureDir(path.join(ROOT, 'soundfonts')),
  covers: ensureDir(path.join(ROOT, 'covers')),
};

const safeBase = (original = 'file') =>
  path
    .basename(original, path.extname(original))
    .normalize('NFKD')
    .replace(/[^\w\-. ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60) || 'file';

const storageFor = (bucket) =>
  multer.diskStorage({
    destination: (req, file, cb) => cb(null, BUCKETS[bucket]),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      cb(null, `${safeBase(file.originalname)}-${unique}${ext}`);
    },
  });

/** Multer's `fileFilter` runs before the file is written, so a bad type costs nothing. */
const midiFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const extOk = ALLOWED_MIDI_EXT.includes(ext);
  const mimeOk = ALLOWED_MIDI_MIME.includes(file.mimetype);

  // Some browsers report an empty or generic mime for .mid — trust the extension then.
  if (!extOk) {
    return cb(
      ApiError.badRequest(
        `Unsupported file type "${ext || 'unknown'}". Allowed: ${ALLOWED_MIDI_EXT.join(', ')}`,
        { code: 'UNSUPPORTED_FILE_TYPE' }
      )
    );
  }
  if (!mimeOk && file.mimetype && !file.mimetype.startsWith('application/')) {
    return cb(ApiError.badRequest(`Unsupported mime type "${file.mimetype}"`));
  }
  return cb(null, true);
};

const soundfontFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_SOUNDFONT_EXT.includes(ext)) {
    return cb(
      ApiError.badRequest(
        `Unsupported SoundFont type "${ext}". Allowed: ${ALLOWED_SOUNDFONT_EXT.join(', ')}`,
        { code: 'UNSUPPORTED_FILE_TYPE' }
      )
    );
  }
  return cb(null, true);
};

const makeUploader = ({ bucket, filter, maxSizeMb }) =>
  multer({
    storage: storageFor(bucket),
    fileFilter: filter,
    limits: { fileSize: maxSizeMb * 1024 * 1024, files: 1 },
  });

const uploadMidi = makeUploader({
  bucket: 'midi',
  filter: midiFilter,
  maxSizeMb: env.maxMidiSizeMb,
});

const uploadSoundfont = makeUploader({
  bucket: 'soundfonts',
  filter: soundfontFilter,
  maxSizeMb: env.maxSoundfontSizeMb,
});

const uploadCover = makeUploader({
  bucket: 'covers',
  filter: (req, file, cb) =>
    /^image\/(png|jpe?g|webp)$/.test(file.mimetype)
      ? cb(null, true)
      : cb(ApiError.badRequest('Cover must be a PNG, JPEG or WebP image')),
  maxSizeMb: 4,
});

/**
 * Wraps multer so its own errors (size limit, unexpected field) become normal
 * ApiErrors and the client always gets the same JSON error envelope.
 */
const runUpload = (uploader, field, { optional = false } = {}) => (req, res, next) =>
  uploader.single(field)(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          const mb = field === 'soundfont' ? env.maxSoundfontSizeMb : env.maxMidiSizeMb;
          return next(
            new ApiError(413, `File is larger than the ${mb} MB limit`, {
              code: 'FILE_TOO_LARGE',
            })
          );
        }
        return next(ApiError.badRequest(`Upload failed: ${err.message}`, { code: err.code }));
      }
      return next(err);
    }
    if (!req.file && !optional) {
      return next(ApiError.badRequest(`No file received in field "${field}"`, { code: 'NO_FILE' }));
    }
    return next();
  });

/** Public URL for a stored file, resolvable by the browser. */
const publicUrlFor = (bucket, filename) => `/uploads/${bucket}/${filename}`;

module.exports = {
  BUCKETS,
  ROOT,
  uploadMidi,
  uploadSoundfont,
  uploadCover,
  runUpload,
  publicUrlFor,
  uploadMidiMiddleware: runUpload(uploadMidi, 'midi'),
  uploadSoundfontMiddleware: runUpload(uploadSoundfont, 'soundfont'),
  uploadCoverMiddleware: runUpload(uploadCover, 'cover', { optional: true }),
};
