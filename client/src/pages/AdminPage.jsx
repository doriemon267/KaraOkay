'use client';

import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Input, Button, Box, Table, TableRow, TableCell, TableHead, Typography, Alert } from '@mui/material';
import { useApi } from '../api/http';
import { parseMidi } from '../audio/midiParser';

const useStyles = {
  root: { py: 2, px: 3 },
  card: { p: 3, marginBottom: 2, background: 'var(--mui-palette-neutral-channel)', borderRadius: 1 },
  table: { minWidth: 400 },
};

export default function AdminPage() {
  const navigate = useNavigate();
  const classes = useStyles;
  const [adminToken, setAdminToken] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/admin/me', {
          headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
          credentials: 'same-origin',
        });
        if (res.ok) {
          const { token } = await res.json();
          setAdminToken(token);
        }
      } catch (e) {
        // no admin session yet
      }
    };
    load();
  }, []);

  const { mutate: login } = useApi.adminLogin({ password: '' });

  const handleLogin = async (pwd) => {
    const { data, error } = await login({ password: pwd });
    if (error) {
      alert(`Admin login failed: ${error.message || error}`);
      return;
    }
    setAdminToken(data.token);
    navigate('/', { replace: true });
  };

  return (
    <Box sx={classes.root}>
      {!adminToken && (
        <form onSubmit={(e) => { e.preventDefault(); handleLogin(e.target.password.value); }}>
          <Input label="Admin password" type="password" required />
          <Button type="submit" variant="contained">Sign in</Button>
        </form>
      )}
      {adminToken && <Typography variant="h6">Admin panel</Typography>}
    </Box>
  );
}