import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitepress';

const REPOSITORY_URL = 'https://github.com/vinyasa-org/vinyasa';
const HOMEPAGE_URL = 'https://vinyasa-org.github.io/vinyasa/';
const ICON = `data:image/svg+xml,${encodeURIComponent(readFileSync(new URL('../../site/icon.svg', import.meta.url), 'utf8'))}`;

export default defineConfig({
  title: 'Vinyasa',
  description: 'The documentation of Vinyasa, a fast, keyboard-first client for the task tracker that you already have.',
  base: '/vinyasa/docs/',
  srcDir: '../../docs',
  rewrites: { 'README.md': 'index.md' },
  ignoreDeadLinks: 'localhostLinks',
  cleanUrls: true,
  lastUpdated: true,
  head: [['link', { rel: 'icon', href: ICON }]],
  themeConfig: {
    logo: { src: ICON, alt: '' },
    nav: [
      { text: 'Home', link: HOMEPAGE_URL, target: '_self', noIcon: true },
      { text: 'GitHub', link: REPOSITORY_URL },
    ],
    sidebar: [
      {
        text: 'Start here',
        items: [
          { text: 'Overview', link: '/' },
          { text: 'Getting started', link: '/getting-started' },
          { text: 'Using Vinyasa', link: '/using-vinyasa' },
          { text: 'Coding agents', link: '/agents' },
        ],
      },
      {
        text: 'Run it',
        items: [
          { text: 'For your organization', link: '/hosting' },
          { text: 'Settings', link: '/configuration' },
        ],
      },
      {
        text: 'Task trackers',
        items: [
          { text: 'The built-in tracker', link: '/providers/vinyasa' },
          { text: 'Asana', link: '/providers/asana' },
        ],
      },
      {
        text: 'Pull requests',
        items: [{ text: 'GitHub', link: '/code-hosts/github' }],
      },
      {
        text: 'Change it',
        items: [
          { text: 'What we are building', link: '/product' },
          { text: 'How it works', link: '/architecture' },
          { text: 'Development', link: '/development' },
        ],
      },
    ],
    outline: { level: [2, 3] },
    search: { provider: 'local' },
    editLink: { pattern: `${REPOSITORY_URL}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    docFooter: { prev: 'Previous', next: 'Next' },
  },
});
