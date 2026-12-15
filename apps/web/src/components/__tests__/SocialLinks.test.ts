import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { ThemeProvider } from '@mui/material/styles';
import { describe, it, expect } from 'vitest';
import SocialLinks, { SOCIAL_LINKS } from '../SocialLinks';
import Footer from '../Footer';
import { getTheme } from '../../styles/theme';

describe('SocialLinks component & Footer integration', () => {
  it('exposes the exact 4 E-Shopy social URLs', () => {
    expect(SOCIAL_LINKS.map((item) => ({ id: item.id, url: item.url }))).toEqual([
      { id: 'youtube', url: 'https://www.youtube.com/@eshopy_blr' },
      { id: 'linkedin', url: 'https://www.linkedin.com/in/eshopy-blr-b25609455' },
      { id: 'facebook', url: 'https://www.facebook.com/profile.php?id=61597120873847' },
      { id: 'instagram', url: 'https://www.instagram.com/eshopy_blr/' },
    ]);
  });

  it('renders all 4 social links with theme-based icons in light and dark modes', () => {
    for (const mode of ['light', 'dark'] as const) {
      const html = renderToStaticMarkup(
        createElement(
          ThemeProvider,
          { theme: getTheme(mode) },
          createElement(SocialLinks, { variant: 'surface', label: 'Follow Us', justifyContent: 'center' }),
        ),
      );

      expect(html).toContain('Follow Us');
      expect(html).toContain('text-align:center');
      expect(html).toContain('justify-content:center');
      for (const item of SOCIAL_LINKS) {
        expect(html).toContain(item.url);
        expect(html).toContain(`Follow E-Shopy on ${item.label}`);
      }
    }
  });

  it('renders social links inside the web Footer', () => {
    const html = renderToStaticMarkup(
      createElement(
        ThemeProvider,
        { theme: getTheme('light') },
        createElement(MemoryRouter, null, createElement(Footer)),
      ),
    );

    expect(html).toContain('Follow Us');
    for (const item of SOCIAL_LINKS) {
      expect(html).toContain(item.url);
    }
  });
});
