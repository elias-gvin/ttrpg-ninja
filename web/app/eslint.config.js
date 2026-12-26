// Only the two rules for React hooks. TypeScript checks the rest (strict, no unused names),
// and the comments "eslint-disable-next-line react-hooks/exhaustive-deps" in the source say
// why a dependency list is shorter than the rule wants; without this file nothing read them.
import parser from '@typescript-eslint/parser';
import hooks from 'eslint-plugin-react-hooks';

export default [
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'react-hooks': hooks },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
];
