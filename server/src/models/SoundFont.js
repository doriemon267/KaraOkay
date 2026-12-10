'use strict';

const mongoose = require('mongoose');

const { Schema } = mongoose;

/**
 * A General MIDI bank (.sf2 / .sf3) the host screen loads to turn a .mid into
 * videoke-quality audio. Kept in the DB so rooms can reference a bank by id
 * and the client can pick the right one before the first note.
 */
const soundfontSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, index: true },
    description: String,

    url: { type: String, required: true }, // /uploads/soundfonts/xxx.sf2
    originalName: String,
    fileSize: Number,
    format: { type: String, enum: ['sf2', 'sf3'], default: 'sf2' },
    checksum: { type: String, index: true },

    // Parsed from the RIFF `INFO`/`LIST` chunk when available.
    soundEngine: String, // e.g. "EMU8000", "FluidSynth"
    bankName: String,
    romName: String,
    presetCount: Number,
    instrumentCount: Number,

    isDefault: { type: Boolean, default: false, index: true },
    isActive: { type: Boolean, default: true, index: true },
    uploadedBy: { type: String, default: 'system' },
    notes: String,
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true, versionKey: false },
  }
);

soundfontSchema.index(
  { checksum: 1 },
  { unique: true, partialFilterExpression: { checksum: { $type: 'string' } }, name: 'unique_sf_checksum' }
);

/** Exactly one bank may be flagged default; promoting one demotes the rest. */
soundfontSchema.statics.setDefault = async function setDefault(id) {
  const target = await this.findById(id);
  if (!target) return null;
  await this.updateMany({ _id: { $ne: target._id } }, { $set: { isDefault: false } });
  target.isDefault = true;
  await target.save();
  return target;
};

soundfontSchema.statics.getDefault = function getDefault() {
  return this.findOne({ isDefault: true, isActive: true }).sort({ createdAt: -1 });
};

module.exports = mongoose.models.SoundFont || mongoose.model('SoundFont', soundfontSchema);
