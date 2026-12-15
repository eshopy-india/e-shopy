import type { ComponentType, MouseEvent } from 'react';
import { Browser } from '@capacitor/browser';
import { Box, IconButton, Tooltip, Typography, useTheme, type SvgIconProps } from '@mui/material';
import YouTubeIcon from '@mui/icons-material/YouTube';
import LinkedInIcon from '@mui/icons-material/LinkedIn';
import FacebookIcon from '@mui/icons-material/Facebook';
import InstagramIcon from '@mui/icons-material/Instagram';
import { isNativeApp } from '../utils/platform';

export interface SocialLinkItem {
  id: 'youtube' | 'linkedin' | 'facebook' | 'instagram';
  label: string;
  url: string;
  Icon: ComponentType<SvgIconProps>;
}

export const SOCIAL_LINKS: readonly SocialLinkItem[] = [
  {
    id: 'youtube',
    label: 'YouTube',
    url: 'https://www.youtube.com/@eshopy_blr',
    Icon: YouTubeIcon,
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    url: 'https://www.linkedin.com/in/eshopy-blr-b25609455',
    Icon: LinkedInIcon,
  },
  {
    id: 'facebook',
    label: 'Facebook',
    url: 'https://www.facebook.com/profile.php?id=61597120873847',
    Icon: FacebookIcon,
  },
  {
    id: 'instagram',
    label: 'Instagram',
    url: 'https://www.instagram.com/eshopy_blr/',
    Icon: InstagramIcon,
  },
];

interface SocialLinksProps {
  variant?: 'footer' | 'surface';
  size?: 'small' | 'medium';
  label?: string;
  justifyContent?: 'flex-start' | 'center' | 'space-between';
}

export default function SocialLinks({
  variant = 'surface',
  size = 'medium',
  label,
  justifyContent = 'flex-start',
}: SocialLinksProps) {
  const theme = useTheme();
  const isLight = theme.palette.mode === 'light';
  const isFooter = variant === 'footer';
  const buttonSize = size === 'small' ? 36 : 40;
  const iconSize = size === 'small' ? 19 : 21;

  const handleClick = (e: MouseEvent<HTMLAnchorElement>, url: string) => {
    if (!isNativeApp()) return;
    e.preventDefault();
    void Browser.open({ url }).catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  };

  const buttonSx = isFooter
    ? {
      width: buttonSize,
      height: buttonSize,
      borderRadius: '10px',
      bgcolor: 'rgba(255, 255, 255, 0.08)',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      color: '#FF7900',
      transition: 'all 0.2s ease',
      '&:hover': {
        bgcolor: '#FF7900',
        borderColor: '#FF7900',
        color: '#FFFFFF',
        transform: 'translateY(-2px)',
        boxShadow: '0 6px 14px rgba(255, 121, 0, 0.35)',
      },
    }
    : {
      width: buttonSize,
      height: buttonSize,
      borderRadius: '10px',
      bgcolor: isLight ? 'rgba(255, 121, 0, 0.08)' : 'rgba(255, 121, 0, 0.14)',
      border: `1px solid ${isLight ? 'rgba(255, 121, 0, 0.24)' : 'rgba(255, 121, 0, 0.34)'}`,
      color: isLight ? '#E85D04' : '#FFA04D',
      transition: 'all 0.2s ease',
      '&:hover': {
        bgcolor: '#FF7900',
        borderColor: '#FF7900',
        color: '#FFFFFF',
        transform: 'translateY(-1px)',
        boxShadow: '0 4px 12px rgba(255, 121, 0, 0.28)',
      },
    };

  return (
    <Box>
      {label && (
        <Typography
          variant="caption"
          sx={{
            display: 'block',
            mb: 1,
            fontWeight: 800,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            fontSize: '0.7rem',
            textAlign: justifyContent === 'center' ? 'center' : 'left',
            color: isFooter ? '#CBD5E1' : isLight ? '#64748B' : '#94A3B8',
          }}
        >
          {label}
        </Typography>
      )}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 1.1,
          justifyContent,
        }}
      >
        {SOCIAL_LINKS.map(({ id, label: name, url, Icon }) => (
          <Tooltip key={id} title={`Follow E-Shopy on ${name}`}>
            <IconButton
              component="a"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Follow E-Shopy on ${name}`}
              onClick={(e) => handleClick(e, url)}
              size="small"
              sx={buttonSx}
            >
              <Icon sx={{ fontSize: iconSize }} />
            </IconButton>
          </Tooltip>
        ))}
      </Box>
    </Box>
  );
}
