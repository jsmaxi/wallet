# Wallet engine

Plain TypeScript with no dependencies. No React, no React Native, no network code yet. The app imports it from source.

| Module | Does |
|---|---|
| `address` | Reads a typed or pasted address, checks it against the Stellar address format (SEP-23) and says what it is or what is wrong. Accepts account (`G`) and contract (`C`) addresses. Recognises a pasted secret key and warns |
| `amount` | Turns typed amounts into whole units and back. No floating point. Extra decimals are cut off, never rounded up |
| `network` | The test network's addresses and constants, the token list and explorer links. There is no mainnet entry |
| `errors` | Turns a failure into what happened, what to do next and whether trying again is safe |

## Tests

No install needed. Node 22.13 or newer runs them directly:

```sh
node --experimental-strip-types --test "packages/*/src/**/*.test.ts"
```

Run it from the repository root. The address tests use the valid and invalid examples published in the SEP-23 specification.

## Rules for code in this package

- Import other files with the full file name, for example `./strkey.ts`
- Use `import type` for types
- No enums, namespaces or constructor parameter properties. Node removes types but does not translate these
- No dependency without a decision recorded in `docs/`
