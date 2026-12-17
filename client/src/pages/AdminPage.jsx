import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';

import tokens from '../styles/tokens';
import {
  adminApi,
  getAdminToken,
  setAdminToken,
  songsApi,
  soundfontsApi,
  uploadsApi,
} from '../api/http';
import { parseMidi } from '../audio/midiParser';

/** "My Way - Frank Sinatra.kar" → { title: "My Way", artist: "Frank Sinatra" }. */
const deriveMeta = (filename) => {
  const base = filename.replace(/\.[^/.]+$/, '').replace(/_/g, ' ');
  const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase()).trim();
  const parts = base.split(/\s*[-–]\s*/);
  if (parts.length >= 2) {
    return { title: titleCase(parts[0]), artist: titleCase(parts.slice(1).join(' ')) };
  }
  return { title: titleCase(base), artist: 'Unknown Artist' };
};

export default function AdminPage() {
  const [authed, setAuthed] = useState(Boolean(getAdminToken()));

  return (
    <Box
      sx={{
        minHeight: '100dvh',
        backgroundColor: tokens.color.bg,
        color: tokens.color.text,
        px: { xs: 2, md: 3 },
        py: 3,
      }}
    >
      <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
        <Typography variant="h5" sx={{ mb: 2, fontWeight: 800 }}>
          Admin
        </Typography>
        {!authed ? <LoginGate onAuthed={() => setAuthed(true)} /> : <AdminDashboard />}
      </Box>
    </Box>
  );
}

function LoginGate({ onAuthed }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = await adminApi.login(password);
      setAdminToken(body.data.token);
      onAuthed();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack component="form" onSubmit={submit} spacing={2} sx={{ maxWidth: 360 }}>
      <Typography variant="body2" color="text.secondary">
        Enter the admin password to manage the songbook and SoundFonts.
      </Typography>
      <TextField
        size="small"
        type="password"
        label="Admin password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoFocus
      />
      {error && <Alert severity="error">{error}</Alert>}
      <Button type="submit" variant="contained" disabled={busy || !password}>
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
    </Stack>
  );
}

function AdminDashboard() {
  const [songbookTick, setSongbookTick] = useState(0);

  const signOut = () => {
    setAdminToken(null);
    window.location.reload();
  };

  return (
    <Stack spacing={3}>
      <MidiUploader onUploaded={() => setSongbookTick((n) => n + 1)} />
      <Divider sx={{ borderColor: tokens.color.border }} />
      <SoundfontPanel />
      <Divider sx={{ borderColor: tokens.color.border }} />
      <Songbook refreshKey={songbookTick} onChanged={() => setSongbookTick((n) => n + 1)} />
      <Button size="small" color="inherit" onClick={signOut} sx={{ alignSelf: 'flex-start' }}>
        Sign out
      </Button>
    </Stack>
  );
}

function MidiUploader({ onUploaded }) {
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);

  const updateRow = (id, patch) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const addFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    const fresh = files.map((file, i) => {
      const meta = deriveMeta(file.name);
      return {
        id: `${Date.now()}-${i}-${file.name}`,
        file,
        title: meta.title,
        artist: meta.artist,
        language: 'en',
        genre: 'OPM',
        songCode: '',
        preview: null,
        status: 'idle', // idle | uploading | created | duplicate | error
        message: null,
        progress: 0,
        allowDuplicate: false,
      };
    });
    setRows((prev) => [...prev, ...fresh]);

    // Parse each file for a cheap pre-upload preview (track count, key, etc.).
    for (const row of fresh) {
      try {
        const buffer = await row.file.arrayBuffer();
        const parsed = parseMidi(buffer);
        updateRow(row.id, {
          preview: {
            tracks: parsed.tracks?.length ?? 0,
            durationSec: parsed.durationSec ?? 0,
            tempoBpm: parsed.tempoBpm ?? 120,
            keySignature: parsed.keySignature ?? null,
            hasLyrics: Boolean(parsed.hasLyrics),
          },
        });
      } catch (err) {
        updateRow(row.id, { preview: { error: err.message } });
      }
    }
  };

  const uploadRow = async (row) => {
    updateRow(row.id, { status: 'uploading', message: null, progress: 0 });
    try {
      await uploadsApi.midi(
        row.file,
        {
          title: row.title,
          artist: row.artist,
          language: row.language,
          genre: row.genre,
          songCode: row.songCode || undefined,
          allowDuplicate: row.allowDuplicate ? 'true' : undefined,
        },
        (e) => {
          if (e.total) updateRow(row.id, { progress: Math.round((e.loaded / e.total) * 100) });
        }
      );
      updateRow(row.id, { status: 'created', message: 'Added to songbook', progress: 100 });
      onUploaded?.();
    } catch (err) {
      if (err.code === 'DUPLICATE_SONG') {
        updateRow(row.id, { status: 'duplicate', message: err.message });
      } else {
        updateRow(row.id, { status: 'error', message: err.message });
      }
    }
  };

  const uploadAll = async () => {
    setBusy(true);
    // One at a time, so a single bad file does not abort the rest.
    for (const row of rows) {
      if (row.status === 'created' || row.status === 'duplicate') continue;
      await uploadRow(row);
    }
    setBusy(false);
  };

  const pending = rows.filter((r) => r.status !== 'created' && r.status !== 'duplicate');

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 1 }}>
        Upload MIDI / KAR
      </Typography>
      <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap' }}>
        <Button variant="outlined" component="label">
          Choose files
          <input hidden type="file" accept=".mid,.midi,.kar" multiple onChange={(e) => addFiles(e.target.files)} />
        </Button>
        <Button variant="contained" disabled={busy || pending.length === 0} onClick={uploadAll}>
          {busy ? 'Uploading…' : `Upload ${pending.length || ''}`.trim()}
        </Button>
      </Stack>

      <Stack spacing={1.5}>
        {rows.map((row) => (
          <MidiRow
            key={row.id}
            row={row}
            onChange={(patch) => updateRow(row.id, patch)}
            onUpload={() => uploadRow(row)}
            onRemove={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
          />
        ))}
      </Stack>
    </Box>
  );
}

function MidiRow({ row, onChange, onUpload, onRemove }) {
  const p = row.preview;
  return (
    <Box
      sx={{
        p: 1.5,
        borderRadius: tokens.radius.md,
        border: `1px solid ${tokens.color.border}`,
        backgroundColor: tokens.color.surface,
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="body2" sx={{ flex: 1, fontWeight: 700 }} noWrap>
          {row.file.name}
        </Typography>
        <StatusChip status={row.status} />
        <Button size="small" color="error" onClick={onRemove}>
          remove
        </Button>
      </Stack>

      {p && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          {p.error
            ? `Preview failed: ${p.error}`
            : `${p.tracks} tracks · ${Math.round(p.durationSec)}s · ${p.tempoBpm} BPM · key ${p.keySignature || '—'} · lyrics ${p.hasLyrics ? 'yes' : 'no'}`}
        </Typography>
      )}

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField size="small" label="Title" value={row.title} onChange={(e) => onChange({ title: e.target.value })} />
        <TextField size="small" label="Artist" value={row.artist} onChange={(e) => onChange({ artist: e.target.value })} />
        <TextField size="small" label="Language" value={row.language} onChange={(e) => onChange({ language: e.target.value })} sx={{ width: 100 }} />
        <TextField size="small" label="Genre" value={row.genre} onChange={(e) => onChange({ genre: e.target.value })} sx={{ width: 100 }} />
        <TextField
          size="small"
          label="5-digit code"
          value={row.songCode}
          onChange={(e) => onChange({ songCode: e.target.value.replace(/\D/g, '').slice(0, 5) })}
          sx={{ width: 120 }}
        />
        <Button size="small" variant="outlined" disabled={row.status === 'uploading'} onClick={onUpload}>
          Upload
        </Button>
      </Stack>

      {row.status === 'uploading' && <LinearProgress variant="determinate" value={row.progress} sx={{ mt: 1 }} />}

      {row.message && (
        <Alert
          severity={row.status === 'created' ? 'success' : row.status === 'duplicate' ? 'warning' : 'error'}
          sx={{ mt: 1 }}
          action={
            row.status === 'duplicate' ? (
              <Button size="small" onClick={() => onChange({ allowDuplicate: true, status: 'idle' })}>
                Override
              </Button>
            ) : null
          }
        >
          {row.message}
        </Alert>
      )}
    </Box>
  );
}

function StatusChip({ status }) {
  const map = {
    idle: { label: 'ready', color: 'default' },
    uploading: { label: 'uploading', color: 'info' },
    created: { label: 'created', color: 'success' },
    duplicate: { label: 'duplicate', color: 'warning' },
    error: { label: 'invalid', color: 'error' },
  };
  const s = map[status] || map.idle;
  return <Chip size="small" label={s.label} color={s.color} variant="outlined" />;
}

function SoundfontPanel() {
  const [banks, setBanks] = useState([]);
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const body = await soundfontsApi.list();
      setBanks(body.data || []);
    } catch (err) {
      setMessage({ severity: 'error', text: err.message });
    }
  };

  useEffect(() => {
    load();
  }, []);

  const upload = async (fileList) => {
    const file = fileList?.[0];
    if (!file) return;
    setBusy(true);
    setProgress(0);
    setMessage(null);
    try {
      // Large files: the API helper already uses a 5-minute timeout.
      await uploadsApi.soundfont(file, {}, (e) => {
        if (e.total) setProgress(Math.round((e.loaded / e.total) * 100));
      });
      setMessage({ severity: 'success', text: `Uploaded ${file.name}` });
      await load();
    } catch (err) {
      setMessage({ severity: 'error', text: err.message });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const makeDefault = async (id) => {
    try {
      await soundfontsApi.setDefault(id);
      setMessage({ severity: 'success', text: 'Default bank updated' });
      await load();
    } catch (err) {
      setMessage({ severity: 'error', text: err.message });
    }
  };

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 1 }}>
        SoundFont
      </Typography>
      <Button variant="outlined" component="label" disabled={busy}>
        {busy ? 'Uploading…' : 'Upload .sf2 / .sf3'}
        <input hidden type="file" accept=".sf2,.sf3" onChange={(e) => upload(e.target.files)} />
      </Button>

      {progress !== null && <LinearProgress variant="determinate" value={progress} sx={{ mt: 1 }} />}
      {message && (
        <Alert severity={message.severity} sx={{ mt: 1 }}>
          {message.text}
        </Alert>
      )}

      <Stack spacing={1} sx={{ mt: 2 }}>
        {banks.length === 0 && (
          <Typography variant="caption" color="text.disabled">
            No banks uploaded yet.
          </Typography>
        )}
        {banks.map((b) => (
          <Stack
            key={b._id}
            direction="row"
            spacing={1}
            alignItems="center"
            sx={{
              px: 1.5,
              py: 1,
              borderRadius: tokens.radius.md,
              border: `1px solid ${tokens.color.border}`,
              backgroundColor: tokens.color.surface,
            }}
          >
            <Typography variant="body2" sx={{ flex: 1, fontWeight: 600 }} noWrap>
              {b.name || b.originalName}
            </Typography>
            <Typography variant="caption" color="text.disabled">
              {b.format?.toUpperCase()} · {Math.round((b.fileSize || 0) / 1024 / 1024)} MB
            </Typography>
            {b.isDefault ? (
              <Chip size="small" color="success" variant="outlined" label="default" />
            ) : (
              <Button size="small" onClick={() => makeDefault(b._id)}>
                Set default
              </Button>
            )}
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

function Songbook({ refreshKey, onChanged }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      const q = query.trim();
      const params = q ? (/^\d{1,5}$/.test(q) ? { code: q } : { q }) : {};
      const body = await songsApi.list({ ...params, limit: 50 });
      setItems(Array.isArray(body.data) ? body.data : []);
    } catch (err) {
      setError(err.message);
      setItems([]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const remove = async (song) => {
    if (!window.confirm(`Soft-delete "${song.title}"? Existing queues keep playing; it just leaves the songbook.`)) {
      return;
    }
    try {
      await songsApi.remove(song._id);
      onChanged?.();
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 1 }}>
        Songbook
      </Typography>
      <Stack component="form" direction="row" spacing={1} onSubmit={(e) => { e.preventDefault(); load(); }} sx={{ mb: 1.5 }}>
        <TextField
          size="small"
          fullWidth
          placeholder="Search title / artist / 5-digit code"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button type="submit" variant="outlined" disabled={busy}>
          Search
        </Button>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      {busy && <LinearProgress sx={{ mb: 1 }} />}
      {!busy && items.length === 0 && (
        <Typography variant="caption" color="text.disabled">
          No songs found.
        </Typography>
      )}

      <Stack spacing={1}>
        {items.map((s) => (
          <Stack
            key={s._id}
            direction="row"
            spacing={1}
            alignItems="center"
            sx={{
              px: 1.5,
              py: 1,
              borderRadius: tokens.radius.md,
              border: `1px solid ${tokens.color.border}`,
              backgroundColor: tokens.color.surface,
            }}
          >
            <Typography variant="body2" sx={{ flex: 1, fontWeight: 600 }} noWrap>
              {s.title}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ maxWidth: 200 }}>
              {s.artist}
            </Typography>
            {s.songCode && <Chip size="small" variant="outlined" label={s.songCode} />}
            <Chip
              size="small"
              variant="outlined"
              color={s.engine === 'youtube' ? 'secondary' : 'primary'}
              label={s.engine === 'youtube' ? 'YT' : 'MIDI'}
            />
            {s.midi?.hasLyrics && <Chip size="small" variant="outlined" label="lyrics" />}
            <Button size="small" color="error" onClick={() => remove(s)}>
              delete
            </Button>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

