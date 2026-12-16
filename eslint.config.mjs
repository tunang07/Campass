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
                  types: ['actions', 'app', 'components'],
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
                    types: ['module-internal', 'app', 'components'],
                  },
                },
              },
              message:
                'Module chỉ được phép import file nội bộ của chính domain mình; gọi domain khác bắt buộc đi qua "@/modules/<other-domain>" và cấm import ngược từ "@/app/**" hoặc "@/components/**".',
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
    files: ['src/app/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/db',
              message:
                'Cấm src/app/** và src/components/** import runtime trực tiếp từ "@/db"; mọi truy vấn dữ liệu bắt buộc đi qua "@/modules/<domain>" hoặc "@/lib/dal/*".',
              allowTypeImports: true,
            },
          ],
          patterns: [
            {
              group: ['@/db/*', '../**/db', '../**/db/*'],
              message:
                'Cấm src/app/** và src/components/** import runtime trực tiếp từ "@/db/*"; chỉ cho phép `import type` khi cần kiểu dữ liệu.',
              allowTypeImports: true,
            },
            {
              group: ['@/services', '@/services/*'],
              message:
                'Tầng legacy "@/services/*" đã bị giải thể; hãy import từ barrel "@/modules/<domain>".',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/app/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/services', '@/services/*'],
              message:
                'Tầng legacy "@/services/*" đã bị giải thể; hãy import từ barrel "@/modules/<domain>".',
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
