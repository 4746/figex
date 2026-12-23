import eslint from '@eslint/js'
import perfectionist from 'eslint-plugin-perfectionist'
import {defineConfig, globalIgnores} from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig(
  globalIgnores(['dist', 'tmp', 'package']),
  {
    extends: [eslint.configs.recommended, tseslint.configs.recommended, perfectionist.configs['recommended-natural']],
    files: ['src/**/*.ts'],
    rules: {
      'perfectionist/sort-modules': 'off',
      'perfectionist/sort-classes': [
        'error',
        {
          groups: [
            'index-signature',
            'static-property',
            'private-property',
            'property',
            'constructor',
            'method',
            'static-method',
            'private-method',
          ],
          order: 'asc',
          type: 'natural',
        },
      ],
    },
  },
)
