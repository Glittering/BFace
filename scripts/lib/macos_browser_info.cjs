'use strict';

// macOS Launch Services only offers an app for "Default web browser" when its
// Info.plist claims the http/https URL schemes. CFBundleDocumentTypes is for
// file association, not for the default-browser selector.
const BROWSER_URL_TYPES = [
  {
    CFBundleURLName: 'Web site URL',
    CFBundleURLSchemes: ['http', 'https'],
  },
];

module.exports = { BROWSER_URL_TYPES };
