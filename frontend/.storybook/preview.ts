import type { Preview } from '@storybook/react-vite';
import '@/design-system/tokens.css';

const preview: Preview = {
  parameters: { a11y: { test: 'error' }, layout: 'fullscreen' },
};
export default preview;
