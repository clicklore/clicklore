import clickloreAnnotate from '@clicklore/annotate/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [clickloreAnnotate({ root: import.meta.dirname }), react()],
  server: { port: 7003, strictPort: true },
});
