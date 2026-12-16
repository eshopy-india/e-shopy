import { createElement, forwardRef, type ReactElement, type Ref } from 'react';
import { createTheme, type Theme } from '@mui/material/styles';
import { Fade, Slide } from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';

const MobileBottomSheetTransition = forwardRef(function MobileBottomSheetTransition(
  props: TransitionProps & { children: ReactElement },
  ref: Ref<unknown>,
) {
  const isMobileViewport =
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767.95px)').matches;
  return isMobileViewport
    ? createElement(Slide, { direction: 'up', ref, ...props })
    : createElement(Fade, { ref, ...props });
});

export const deliveryTheme: Theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#FF7900',
      dark: '#E85D04',
      light: '#FFA04D',
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#172B30',
      light: '#2D4C54',
      dark: '#0E1C20',
      contrastText: '#FFFFFF',
    },
    background: {
      default: '#F8FAFC',
      paper: '#FFFFFF',
    },
    text: {
      primary: '#0F172A',
      secondary: '#475569',
    },
    divider: '#E2E8F0',
    success: {
      main: '#059669',
      light: '#ECFDF5',
      dark: '#047857',
    },
    warning: {
      main: '#D97706',
      light: '#FFFBEB',
      dark: '#B45309',
    },
    error: {
      main: '#DC2626',
      light: '#FEF2F2',
      dark: '#B91C1C',
    },
    info: {
      main: '#2563EB',
      light: '#EFF6FF',
      dark: '#1D4ED8',
    },
  },
  typography: {
    fontFamily: '"Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, sans-serif',
    h4: { fontWeight: 800, letterSpacing: '-0.025em', color: '#0F172A' },
    h5: { fontWeight: 800, letterSpacing: '-0.02em', color: '#0F172A' },
    h6: { fontWeight: 700, letterSpacing: '-0.015em', color: '#0F172A' },
    subtitle1: { fontWeight: 700, letterSpacing: '-0.01em', color: '#0F172A' },
    subtitle2: { fontWeight: 600, color: '#475569' },
    body2: { lineHeight: 1.4 },
    button: { fontWeight: 700, textTransform: 'none', letterSpacing: '0.005em' },
  },
  shape: {
    borderRadius: 10,
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          minHeight: 40,
          padding: '7px 14px',
          boxShadow: 'none',
        },
        sizeSmall: {
          minHeight: 32,
          padding: '4px 10px',
          fontSize: '0.78rem',
        },
        containedPrimary: {
          backgroundColor: '#FF7900',
          '&:hover': {
            backgroundColor: '#EA580C',
            boxShadow: 'none',
          },
        },
        containedSuccess: {
          backgroundColor: '#059669',
          '&:hover': {
            backgroundColor: '#047857',
            boxShadow: 'none',
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
        },
      },
    },
    MuiTextField: {
      defaultProps: {
        size: 'small',
      },
    },
    MuiDialog: {
      defaultProps: {
        TransitionComponent: MobileBottomSheetTransition,
      },
      styleOverrides: {
        container: {
          '@media (max-width: 767.95px)': {
            alignItems: 'flex-end !important',
            justifyContent: 'center !important',
          },
        },
        paper: {
          '@media (max-width: 767.95px)': {
            margin: '0px !important',
            width: '100% !important',
            maxWidth: '100% !important',
            borderRadius: '20px 20px 0 0 !important',
            maxHeight: '90vh !important',
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            boxShadow: '0 -12px 36px rgba(15, 23, 42, 0.22) !important',
          },
        },
      },
    },
  },
});
