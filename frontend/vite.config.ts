import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { realpathSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const repository = fileURLToPath(new URL('../', import.meta.url));
const fromRepo = (file: string) =>
  fileURLToPath(new URL('../' + file, import.meta.url));

const cacheDir = fromRepo('work/cache/vite');

export default defineConfig(({ command, mode, isSsrBuild }) => {
  const env = loadEnv(mode, repository, 'VITE_');
  // Vite variables are public. Fail closed instead of embedding a model credential.
  if (Object.keys(env).some((key) => /^(?:VITE_(?:GIGACHAT|ASSISTANT).*(?:KEY|TOKEN|SECRET|CREDENTIALS))$/i.test(key))) {
    throw new Error('ИИ-ключи разрешены только на сервере. Уберите секрет из переменных VITE_*.');
  }
  if (
    command === 'build' &&
    mode !== 'demo' &&
    !env.VITE_API_URL &&
    env.VITE_API_MODE !== 'demo'
  ) {
    throw new Error(
      'Set VITE_API_URL for the service, or VITE_API_MODE=demo for an explicit demo build.',
    );
  }
  return {
    root,
    cacheDir,
    envDir: repository,
    base: env.VITE_BASE_PATH || '/',
    plugins: [react()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src/', import.meta.url)) },
    },
    server: {
      host: '127.0.0.1',
      fs: {
        // Do not expose the entire pnpm workspace to the dev server.
        allow: [
          root,
          cacheDir,
          realpathSync(fromRepo('node_modules')),
          fromRepo('backend/tutors/catalog_subjects.json'),
          fromRepo('backend/learning/fixtures/study_examples.json'),
        ],
      },
    },
    build: {
      outDir: fromRepo(isSsrBuild ? 'dist-server' : 'dist'),
      copyPublicDir: !isSsrBuild,
      manifest: true,
      target: 'es2022',
      cssCodeSplit: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'react-vendor',
                test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
              },
              // Всё ниже нужно только админке блога и грузится лениво.
              { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
              {
                name: 'editor',
                test: /node_modules[\\/](@tiptap|prosemirror[^\\/]*|@floating-ui|linkifyjs|orderedmap|rope-sequence|w3c-keyname|markdown-it|entities)[\\/]/,
              },
              {
                name: 'transliteration',
                test: /node_modules[\\/]transliteration[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
