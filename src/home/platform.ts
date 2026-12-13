// iPhone / iPad (iPadOS reports itself as a Mac, but with touch).
// There the back swipe already animates the page, so our own close animation would play twice.
export const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
