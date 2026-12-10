'use strict';

const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const res = require('../utils/respond');
const SoundFont = require('../models/SoundFont');

/**
 * SoundFont banks are what make MIDI playback sound like a videoke machine
 * instead of a ringtone. The host screen asks for the default bank before the
 * first note; the admin can promote a different one at any time.
 */

/** GET /api/soundfonts */
const listSoundfonts = asyncHandler(async (req, res_) => {
  const fonts = await SoundFont.find({ isActive: true }).sort({ isDefault: -1, createdAt: -1 });
  return res.ok(res_, fonts);
});

/** GET /api/soundfonts/default — what the client should load at startup. */
const getDefaultSoundfont = asyncHandler(async (req, res_) => {
  const font = await SoundFont.getDefault();
  if (!font) {
    throw ApiError.notFound(
      'No SoundFont uploaded yet — upload a .sf2/.sf3 to enable MIDI playback',
      { code: 'NO_SOUNDFONT' }
    );
  }
  return res.ok(res_, font);
});

/** POST /api/soundfonts/:id/default */
const setDefaultSoundfont = asyncHandler(async (req, res_) => {
  const font = await SoundFont.setDefault(req.params.id);
  if (!font) throw ApiError.notFound('SoundFont not found');
  return res.ok(res_, font);
});

/** PATCH /api/soundfonts/:id */
const updateSoundfont = asyncHandler(async (req, res_) => {
  const allowed = ['name', 'description', 'isActive', 'notes', 'presetCount', 'instrumentCount'];
  const updates = {};
  allowed.forEach((key) => {
    if (req.body?.[key] !== undefined) updates[key] = req.body[key];
  });

  const font = await SoundFont.findByIdAndUpdate(req.params.id, updates, { new: true });
  if (!font) throw ApiError.notFound('SoundFont not found');
  return res.ok(res_, font);
});

/** DELETE /api/soundfonts/:id — deactivate; the file stays for existing rooms. */
const deactivateSoundfont = asyncHandler(async (req, res_) => {
  const font = await SoundFont.findByIdAndUpdate(
    req.params.id,
    { isActive: false, isDefault: false },
    { new: true }
  );
  if (!font) throw ApiError.notFound('SoundFont not found');
  return res.ok(res_, { id: font._id, isActive: false });
});

module.exports = {
  listSoundfonts,
  getDefaultSoundfont,
  setDefaultSoundfont,
  updateSoundfont,
  deactivateSoundfont,
};
