import { createTheme, alpha } from '@mui/material/styles';
import tokens from './styles/tokens';

/**
 * Single dark theme for both surfaces. The host screen is full-bleed and
 * overrides this with stage styles; the remote is a normal MUI dark app.
 */
const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: tokens.color.primary, dark: tokens.color.primaryDark },
    secondary: { main: tokens.color.secondary },
    warning: { main: tokens.color.accent },
    error: { main: tokens.color.danger },
    background: {
      default: tokens.color.bg,
      paper: tokens.color.surface,
    },
    text: {
      primary: tokens.color.text,
      secondary: tokens.color.textMuted,
      disabled: tokens.color.textDim,
    },
    divider: tokens.color.border,
  },

  shape: { borderRadius: tokens.radius.md },

  typography: {
    fontFamily: [
      'Inter',
      '-apple-system',
      'BlinkMacSystemFont',
      'Segoe UI',
      'Roboto',
      'Helvetica Neue',
      'sans-serif',
    ].join(','),
    h1: { fontWeight: 800, letterSpacing: '-0.02em' },
    h2: { fontWeight: 800, letterSpacing: '-0.01em' },
    h3: { fontWeight: 700 },
    button: { fontWeight: 700, textTransform: 'none', letterSpacing: 0.2 },
  },

  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: tokens.color.bg,
          overscrollBehavior: 'none',
          WebkitTapHighlightColor: 'transparent',
        },
        // The remote is used in a dark room; a bright scrollbar is jarring.
        '*::-webkit-scrollbar': { width: 8, height: 8 },
        '*::-webkit-scrollbar-thumb': {
          backgroundColor: tokens.color.border,
          borderRadius: tokens.radius.pill,
        },
        '*::-webkit-scrollbar-track': { backgroundColor: 'transparent' },
      },
    },

    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none' },
      },
    },

    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: tokens.radius.pill, paddingInline: 20, minHeight: 44 },
        containedPrimary: {
          background: `linear-gradient(135deg, ${tokens.color.primary}, ${tokens.color.primaryDark})`,
          '&:hover': { boxShadow: tokens.shadow.glow },
        },
      },
    },

    MuiTextField: {
      defaultProps: { variant: 'outlined', size: 'small' },
    },

    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: alpha(tokens.color.bgElevated, 0.7),
          '& fieldset': { borderColor: tokens.color.border },
          '&:hover fieldset': { borderColor: alpha(tokens.color.primary, 0.6) },
        },
      },
    },

    MuiChip: {
      styleOverrides: {
        root: { borderRadius: tokens.radius.pill, fontWeight: 600 },
      },
    },

    MuiListItemButton: {
      styleOverrides: {
        root: {
          borderRadius: tokens.radius.md,
          '&.Mui-selected': {
            backgroundColor: alpha(tokens.color.primary, 0.16),
            '&:hover': { backgroundColor: alpha(tokens.color.primary, 0.24) },
          },
        },
      },
    },

    MuiDialog: {
      styleOverrides: {
        paper: { backgroundColor: tokens.color.bgElevated, backgroundImage: 'none' },
      },
    },

    MuiTooltip: {
      styleOverrides: {
        tooltip: { backgroundColor: tokens.color.surfaceHover, fontSize: 12 },
      },
    },
  },
});

export default theme;
