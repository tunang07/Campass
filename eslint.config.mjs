import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      '.local-pgdata/**',
      'playwright-report/**',
      'test-results/**',
      'next-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: {
      boundaries,
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          project: './tsconfig.json',
        },
      },
      'boundaries/legacy-warnings': false,
      'boundaries/elements': [
        {
          type: 'module-public',
          pattern: 'src/modules/*/index.ts',
          mode: 'full',
          capture: ['domain'],
        },
        {
          type: 'module-internal',
          pattern: 'src/modules/*/**',
          mode: 'full',
          capture: ['domain'],
        },
        {
          type: 'actions',
          pattern: 'src/actions/**',
          mode: 'full',
        },
        {
          type: 'app',
          pattern: 'src/app/**',
          mode: 'full',
        },
        {
          type: 'services',
          pattern: 'src/services/**',
          mode: 'full',
        },
        {
          type: 'components',
          pattern: 'src/components/**',
          mode: 'full',
        },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'allow',
          policies: [
            {
              from: {
                element: {
                  types: ['actions', 'app', 'services', 'components'],
                },
              },
              disallow: {
                to: {
                  element: {
                    type: 'module-internal',
                  },
                },
              },
              message:
                'Không được import trực tiếp file nội bộ của module domain; bắt buộc đi qua barrel công khai "@/modules/<domain>".',
            },
            {
              from: {
                element: {
                  types: ['module-internal', 'module-public'],
                },
              },
              disallow: {
                to: {
                  element: {
                    type: 'module-internal',
                  },
                },
              },
              message:
                'Module chỉ được phép import file nội bộ của chính domain mình; gọi domain khác bắt buộc đi qua "@/modules/<other-domain>".',
            },
            {
              from: {
                element: {
                  types: ['module-internal', 'module-public'],
                },
              },
              allow: {
                to: {
                  element: {
                    type: 'module-internal',
                    captured: {
                      domain: '{{ from.domain }}',
                    },
                  },
                },
              },
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        fetch: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        URL: 'readonly',
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-expect-error': 'allow-with-description',
        },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
    },
  }
);
