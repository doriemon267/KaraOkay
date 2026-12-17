import { resolveAssetUrl } from '../config/serverUrl';

/**
 * Fetches a binary asset (a .mid/.kar chart or an .sf2 bank) as an ArrayBuffer.
 *
 * The URL from the API is relative (`/uploads/midi/...`); in the browser the
 * same origin (or Vite proxy) serves it, and inside the Capacitor APK
 * `resolveAssetUrl` prefixes the configured host-PC address. A 404 here
 * usually means the upload folder was wiped, which is worth saying plainly
 * rather than surfacing as a generic parse failure.
 */
export async function ytFetchBinary(url) {
  if (!url) throw new Error('No file URL was provided');

  let response;
  try {
    response = await fetch(resolveAssetUrl(url), { credentials: 'same-origin' });
  } catch (err) {
    throw new Error(`Could not reach the file server (${err.message})`);
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error('That song file is missing from the server — re-upload it');
    }
    throw new Error(`Could not download the song file (HTTP ${response.status})`);
  }

  return response.arrayBuffer();
}

/**
 * Reads the first bytes of a MIDI file without keeping it, used by the upload
 * form to reject a bad file before a 2 MB round trip.
 */
export async function peekMidiHeader(file) {
  const slice = file.slice(0, 14);
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const tag = String.fromCharCode(...bytes.subarray(0, 4));
  if (tag !== 'MThd') return { valid: false, reason: `Not a MIDI file (found "${tag}")` };

  const view = new DataView(buffer);
  const division = view.getUint16(12);
  return {
    valid: true,
    formatType: view.getUint16(8),
    trackCount: view.getUint16(10),
    ticksPerBeat: division & 0x8000 ? null : division,
    smpte: Boolean(division & 0x8000),
  };
}

export default ytFetchBinary;
