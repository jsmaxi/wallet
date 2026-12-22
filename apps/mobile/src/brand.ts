// The brand drawings this app shows, as text. Copied from the files in the repository's brand folder:
// change them there first, then here. Kept as text so that nothing is loaded from another address
// and no drawing library is needed.

/** One drawing: its text and its width divided by its height. */
export type Drawing = { svg: string; ratio: number };

/** Symbol and wordmark side by side, for dark ground. Not below 24 px high. Source: brand/jayx-logo-horizontal-on-dark.svg */
export const LOGO_HORIZONTAL: Drawing = {
  ratio: 560.55 / 128,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560.55 128" width="560.55" height="128" role="img" aria-label="JAYX"><g transform="translate(20 0)"><path fill-rule="evenodd" fill="#F2495C" d="M-5.85 16.51Q-20 0 -1.91 12.06L96.96 77.97Q100 80 97.41 82.59L52.88 127.12Q52 128 50.76 128L15.24 128Q8 128 13.12 122.88L50.04 85.96Q52 84 50.19 81.89ZM40.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/><path fill-rule="evenodd" fill="#4C8DFF" d="M62.15 16.51Q48 0 66.09 12.06L164.96 77.97Q168 80 165.41 82.59L120.88 127.12Q120 128 118.76 128L83.24 128Q76 128 81.12 122.88L118.04 85.96Q120 84 118.19 81.89ZM108.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/></g><g transform="translate(232 24.32) scale(0.79)"><path fill="#FFFFFF" d="M54 0H76V62A38 38 0 0 1 0 62H22A16 16 0 0 0 54 62ZM102.11 100Q100 100 100.82 98.06L141.64 0.86Q142 0 142.93 0L161.07 0Q162 0 162.36 0.86L203.18 98.06Q204 100 201.89 100L180.93 100Q180 100 179.64 99.14L153.29 36.38Q152 33.3 150.71 36.38L124.36 99.14Q124 100 123.07 100ZM207.53 2.2Q206 0 208.68 0L231.27 0Q232 0 232.42 0.6L254.85 32.85Q256 34.5 257.15 32.85L279.58 0.6Q280 0 280.73 0L303.32 0Q306 0 304.47 2.2L267.25 55.64Q267 56 267 56.44L267 98.6Q267 100 265.6 100L246.4 100Q245 100 245 98.6L245 56.44Q245 56 244.75 55.64ZM315.62 2.23Q314 0 316.76 0L340.29 0Q341 0 341.42 0.57L362.87 29.95Q364 31.5 365.13 29.95L386.58 0.57Q387 0 387.71 0L411.24 0Q414 0 412.38 2.23L378.1 49.17Q377.5 50 378.1 50.83L412.38 97.77Q414 100 411.24 100L387.71 100Q387 100 386.58 99.43L365.13 70.05Q364 68.5 362.87 70.05L341.42 99.43Q341 100 340.29 100L316.76 100Q314 100 315.62 97.77L349.9 50.83Q350.5 50 349.9 49.17Z"/></g></svg>',
};

/** Symbol above the wordmark, for dark ground. Source: brand/jayx-logo-stacked-on-dark.svg */
export const LOGO_STACKED: Drawing = {
  ratio: 207 / 218,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 207 218" width="207" height="218" role="img" aria-label="JAYX"><g transform="translate(29.5 0)"><path fill-rule="evenodd" fill="#F2495C" d="M-5.85 16.51Q-20 0 -1.91 12.06L96.96 77.97Q100 80 97.41 82.59L52.88 127.12Q52 128 50.76 128L15.24 128Q8 128 13.12 122.88L50.04 85.96Q52 84 50.19 81.89ZM40.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/><path fill-rule="evenodd" fill="#4C8DFF" d="M62.15 16.51Q48 0 66.09 12.06L164.96 77.97Q168 80 165.41 82.59L120.88 127.12Q120 128 118.76 128L83.24 128Q76 128 81.12 122.88L118.04 85.96Q120 84 118.19 81.89ZM108.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/></g><g transform="translate(0 168) scale(0.5)"><path fill="#FFFFFF" d="M54 0H76V62A38 38 0 0 1 0 62H22A16 16 0 0 0 54 62ZM102.11 100Q100 100 100.82 98.06L141.64 0.86Q142 0 142.93 0L161.07 0Q162 0 162.36 0.86L203.18 98.06Q204 100 201.89 100L180.93 100Q180 100 179.64 99.14L153.29 36.38Q152 33.3 150.71 36.38L124.36 99.14Q124 100 123.07 100ZM207.53 2.2Q206 0 208.68 0L231.27 0Q232 0 232.42 0.6L254.85 32.85Q256 34.5 257.15 32.85L279.58 0.6Q280 0 280.73 0L303.32 0Q306 0 304.47 2.2L267.25 55.64Q267 56 267 56.44L267 98.6Q267 100 265.6 100L246.4 100Q245 100 245 98.6L245 56.44Q245 56 244.75 55.64ZM315.62 2.23Q314 0 316.76 0L340.29 0Q341 0 341.42 0.57L362.87 29.95Q364 31.5 365.13 29.95L386.58 0.57Q387 0 387.71 0L411.24 0Q414 0 412.38 2.23L378.1 49.17Q377.5 50 378.1 50.83L412.38 97.77Q414 100 411.24 100L387.71 100Q387 100 386.58 99.43L365.13 70.05Q364 68.5 362.87 70.05L341.42 99.43Q341 100 340.29 100L316.76 100Q314 100 315.62 97.77L349.9 50.83Q350.5 50 349.9 49.17Z"/></g></svg>',
};

/** Symbol and wordmark side by side, for light ground. Source: brand/jayx-logo-horizontal.svg */
export const LOGO_HORIZONTAL_ON_LIGHT: Drawing = {
  ratio: 560.55 / 128,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560.55 128" width="560.55" height="128" role="img" aria-label="JAYX"><g transform="translate(20 0)"><path fill-rule="evenodd" fill="#D7263D" d="M-5.85 16.51Q-20 0 -1.91 12.06L96.96 77.97Q100 80 97.41 82.59L52.88 127.12Q52 128 50.76 128L15.24 128Q8 128 13.12 122.88L50.04 85.96Q52 84 50.19 81.89ZM40.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/><path fill-rule="evenodd" fill="#1F64E5" d="M62.15 16.51Q48 0 66.09 12.06L164.96 77.97Q168 80 165.41 82.59L120.88 127.12Q120 128 118.76 128L83.24 128Q76 128 81.12 122.88L118.04 85.96Q120 84 118.19 81.89ZM108.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/></g><g transform="translate(232 24.32) scale(0.79)"><path fill="#0B1426" d="M54 0H76V62A38 38 0 0 1 0 62H22A16 16 0 0 0 54 62ZM102.11 100Q100 100 100.82 98.06L141.64 0.86Q142 0 142.93 0L161.07 0Q162 0 162.36 0.86L203.18 98.06Q204 100 201.89 100L180.93 100Q180 100 179.64 99.14L153.29 36.38Q152 33.3 150.71 36.38L124.36 99.14Q124 100 123.07 100ZM207.53 2.2Q206 0 208.68 0L231.27 0Q232 0 232.42 0.6L254.85 32.85Q256 34.5 257.15 32.85L279.58 0.6Q280 0 280.73 0L303.32 0Q306 0 304.47 2.2L267.25 55.64Q267 56 267 56.44L267 98.6Q267 100 265.6 100L246.4 100Q245 100 245 98.6L245 56.44Q245 56 244.75 55.64ZM315.62 2.23Q314 0 316.76 0L340.29 0Q341 0 341.42 0.57L362.87 29.95Q364 31.5 365.13 29.95L386.58 0.57Q387 0 387.71 0L411.24 0Q414 0 412.38 2.23L378.1 49.17Q377.5 50 378.1 50.83L412.38 97.77Q414 100 411.24 100L387.71 100Q387 100 386.58 99.43L365.13 70.05Q364 68.5 362.87 70.05L341.42 99.43Q341 100 340.29 100L316.76 100Q314 100 315.62 97.77L349.9 50.83Q350.5 50 349.9 49.17Z"/></g></svg>',
};

/** Symbol above the wordmark, for light ground. Source: brand/jayx-logo-stacked.svg */
export const LOGO_STACKED_ON_LIGHT: Drawing = {
  ratio: 207 / 218,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 207 218" width="207" height="218" role="img" aria-label="JAYX"><g transform="translate(29.5 0)"><path fill-rule="evenodd" fill="#D7263D" d="M-5.85 16.51Q-20 0 -1.91 12.06L96.96 77.97Q100 80 97.41 82.59L52.88 127.12Q52 128 50.76 128L15.24 128Q8 128 13.12 122.88L50.04 85.96Q52 84 50.19 81.89ZM40.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/><path fill-rule="evenodd" fill="#1F64E5" d="M62.15 16.51Q48 0 66.09 12.06L164.96 77.97Q168 80 165.41 82.59L120.88 127.12Q120 128 118.76 128L83.24 128Q76 128 81.12 122.88L118.04 85.96Q120 84 118.19 81.89ZM108.8 59a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0Z"/></g><g transform="translate(0 168) scale(0.5)"><path fill="#0B1426" d="M54 0H76V62A38 38 0 0 1 0 62H22A16 16 0 0 0 54 62ZM102.11 100Q100 100 100.82 98.06L141.64 0.86Q142 0 142.93 0L161.07 0Q162 0 162.36 0.86L203.18 98.06Q204 100 201.89 100L180.93 100Q180 100 179.64 99.14L153.29 36.38Q152 33.3 150.71 36.38L124.36 99.14Q124 100 123.07 100ZM207.53 2.2Q206 0 208.68 0L231.27 0Q232 0 232.42 0.6L254.85 32.85Q256 34.5 257.15 32.85L279.58 0.6Q280 0 280.73 0L303.32 0Q306 0 304.47 2.2L267.25 55.64Q267 56 267 56.44L267 98.6Q267 100 265.6 100L246.4 100Q245 100 245 98.6L245 56.44Q245 56 244.75 55.64ZM315.62 2.23Q314 0 316.76 0L340.29 0Q341 0 341.42 0.57L362.87 29.95Q364 31.5 365.13 29.95L386.58 0.57Q387 0 387.71 0L411.24 0Q414 0 412.38 2.23L378.1 49.17Q377.5 50 378.1 50.83L412.38 97.77Q414 100 411.24 100L387.71 100Q387 100 386.58 99.43L365.13 70.05Q364 68.5 362.87 70.05L341.42 99.43Q341 100 340.29 100L316.76 100Q314 100 315.62 97.77L349.9 50.83Q350.5 50 349.9 49.17Z"/></g></svg>',
};

/**
 * The page icon: the small symbol on no ground at all. It carries both pairs of colours and picks
 * by the browser's own dark or light setting, since a tab can be either. Source: brand/jayx-favicon-clear.svg
 */
export const FAVICON: Drawing = {
  ratio: 1,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -30 188 188" width="188" height="188" role="img" aria-label="JAYX"><style>.c{fill:#D7263D}.j{fill:#1F64E5}@media (prefers-color-scheme:dark){.c{fill:#F2495C}.j{fill:#4C8DFF}}</style><path class="c" fill-rule="evenodd" d="M-5.85 16.51Q-20 0 -1.91 12.06L96.96 77.97Q100 80 97.41 82.59L52.88 127.12Q52 128 50.76 128L15.24 128Q8 128 13.12 122.88L50.04 85.96Q52 84 50.19 81.89Z"/><path class="j" fill-rule="evenodd" d="M62.15 16.51Q48 0 66.09 12.06L164.96 77.97Q168 80 165.41 82.59L120.88 127.12Q120 128 118.76 128L83.24 128Q76 128 81.12 122.88L118.04 85.96Q120 84 118.19 81.89Z"/></svg>',
};

/** The small symbol alone, in a square, for dark ground. Drawn from brand/jayx-symbol-small.svg with the on-dark colours. */
export const SYMBOL_ON_DARK: Drawing = {
  ratio: 1,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -30 188 188" width="188" height="188" role="img" aria-label="JAYX"><path fill-rule="evenodd" fill="#F2495C" d="M-5.85 16.51Q-20 0 -1.91 12.06L96.96 77.97Q100 80 97.41 82.59L52.88 127.12Q52 128 50.76 128L15.24 128Q8 128 13.12 122.88L50.04 85.96Q52 84 50.19 81.89Z"/><path fill-rule="evenodd" fill="#4C8DFF" d="M62.15 16.51Q48 0 66.09 12.06L164.96 77.97Q168 80 165.41 82.59L120.88 127.12Q120 128 118.76 128L83.24 128Q76 128 81.12 122.88L118.04 85.96Q120 84 118.19 81.89Z"/></svg>',
};

/** The small symbol alone, in a square, for light ground. Drawn from brand/jayx-symbol-small.svg. */
export const SYMBOL_ON_LIGHT: Drawing = {
  ratio: 1,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -30 188 188" width="188" height="188" role="img" aria-label="JAYX"><path fill-rule="evenodd" fill="#D7263D" d="M-5.85 16.51Q-20 0 -1.91 12.06L96.96 77.97Q100 80 97.41 82.59L52.88 127.12Q52 128 50.76 128L15.24 128Q8 128 13.12 122.88L50.04 85.96Q52 84 50.19 81.89Z"/><path fill-rule="evenodd" fill="#1F64E5" d="M62.15 16.51Q48 0 66.09 12.06L164.96 77.97Q168 80 165.41 82.59L120.88 127.12Q120 128 118.76 128L83.24 128Q76 128 81.12 122.88L118.04 85.96Q120 84 118.19 81.89Z"/></svg>',
};

/** The drawing as an address an image can show. Base64, because the image part rewrites the plain form. */
export const drawingUri = (drawing: Drawing): string => `data:image/svg+xml;base64,${(globalThis as any).btoa(drawing.svg)}`;
