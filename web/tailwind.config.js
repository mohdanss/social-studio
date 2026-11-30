import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Colours read "R G B" channels from styles.css, so one set of tokens serves both themes. */
const channel = (name) => `rgb(var(${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: [path.join(here, 'index.html'), path.join(here, 'src/**/*.{js,jsx}')],
  theme: {
    extend: {
      transitionDuration: { DEFAULT: '300ms' },
      fontFamily: {
        sans: ['"Manrope Variable"', 'Manrope', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Fraunces', 'ui-serif', 'Georgia', 'serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        primary: channel('--c-accent'), // accent fill, both modes
        lime: channel('--c-accent'), // the accent fill, for the always-dark sidebar (name kept from the original lime theme)
        'on-accent': channel('--c-on-accent'), // text on an accent fill
        'accent-ink': channel('--c-accent-ink'), // lime on dark, black on light
        dark: channel('--c-ground'), // page ground
        white: channel('--c-contrast'), // opposite of the ground: tints and hairlines flip with the theme
        ink: channel('--c-ink'), // fixed near-black
        chrome: channel('--c-chrome'), // sidebar, log panel, tooltips, overlays: a deep tint of the accent
        'chrome-fg': channel('--c-chrome-fg'), // text and hairlines on chrome
        gray: { 300: channel('--c-fg-2'), 400: channel('--c-fg-3'), 500: channel('--c-muted') },
        surface: { 1: channel('--c-surface-1'), 2: channel('--c-surface-2'), hover: channel('--c-surface-hover') },
        warn: channel('--c-warn'), // mustard fill
        'warn-ink': channel('--c-warn-ink'), // mustard as text
        danger: channel('--c-danger'),
      },
      textColor: { primary: channel('--c-accent-ink') },
      borderColor: { primary: channel('--c-accent-ink') },
      ringColor: { primary: channel('--c-accent-ink') },
      keyframes: {
        slidein: { from: { transform: 'translateX(24px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        dialog: { from: { transform: 'translateY(8px) scale(.98)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        fadein: { from: { opacity: '0' }, to: { opacity: '1' } },
        stepin: { from: { transform: 'translateX(20px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        stepback: { from: { transform: 'translateX(-20px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        pop: { '0%': { transform: 'scale(.4)', opacity: '0' }, '60%': { transform: 'scale(1.15)', opacity: '1' }, '100%': { transform: 'scale(1)' } },
        rise: { from: { transform: 'translate(-50%, 8px)', opacity: '0' }, to: { transform: 'translate(-50%, 0)', opacity: '1' } },
      },
      animation: { slidein: 'slidein .3s ease-out', fadein: 'fadein .3s ease-out', rise: 'rise .3s ease-out', stepin: 'stepin .3s ease-out', stepback: 'stepback .3s ease-out', pop: 'pop .3s ease-out', dialog: 'dialog .3s ease-out' },
      // Sharp corners everywhere; only rounded-full (pills, dots, swatches, step markers, progress bars) stays round.
      borderRadius: { none: '0', sm: '4px', DEFAULT: '0', md: '0', lg: '0', xl: '0', '2xl': '0', '3xl': '0', full: '9999px' },
      boxShadow: {
        card: '0 1px 2px rgb(var(--c-ink) / .08), 0 2px 8px rgb(var(--c-ink) / .06)',
        pop: '0 2px 6px rgb(var(--c-ink) / .1), 0 18px 48px rgb(var(--c-ink) / .28)',
      },
    },
  },
  plugins: [],
};
