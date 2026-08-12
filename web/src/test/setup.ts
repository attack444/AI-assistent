import '@testing-library/jest-dom/vitest'

// jsdom implements neither matchMedia nor element scrolling APIs that the
// theme provider and the chat transcript rely on.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
}

if (!Element.prototype.scrollTo) {
  Element.prototype.scrollTo = () => {}
}

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {}
}
