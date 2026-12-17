import { useCallback, useEffect, useState } from 'react';
import { Button, IconButton, Tooltip } from '@mui/material';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';

/**
 * Browser fullscreen toggle.
 *
 * The Fullscreen API only applies to the page the button was clicked on, so a
 * phone cannot fullscreen the TV: each surface toggles its own window. iOS
 * Safari does not support fullscreen for non-video elements, so there the tap
 * is a silent no-op rather than an error.
 */
const currentElement = () =>
  document.fullscreenElement || document.webkitFullscreenElement || null;

export default function FullscreenButton({ withLabel = false }) {
  const [active, setActive] = useState(Boolean(currentElement()));

  useEffect(() => {
    const onChange = () => setActive(Boolean(currentElement()));
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggle = useCallback(async () => {
    try {
      if (currentElement()) {
        await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.());
      } else {
        const el = document.documentElement;
        await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.());
      }
    } catch {
      // Refused (no user gesture, iframe, unsupported device) — nothing to do.
    }
  }, []);

  const label = active ? 'Exit fullscreen' : 'Fullscreen';
  const icon = active ? <FullscreenExitIcon /> : <FullscreenIcon />;

  if (withLabel) {
    return (
      <Button variant="outlined" size="small" startIcon={icon} onClick={toggle}>
        {label}
      </Button>
    );
  }

  return (
    <Tooltip title={label}>
      <IconButton size="small" onClick={toggle} aria-label={label}>
        {icon}
      </IconButton>
    </Tooltip>
  );
}
