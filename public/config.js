/* AB LIVE Screwball Scramble — hosted settings.
   databaseURL: the Firebase Realtime Database URL (Firebase console → Realtime Database → Data, top of the page).
   Leave it empty to run without a database (the page then needs the local server: node server.js).
   vMix reads <databaseURL>/scramble/output.json */
window.SCRAMBLE_CONFIG = {
  databaseURL: 'https://ab-live-timesheets-default-rtdb.europe-west1.firebasedatabase.app',
  path: 'scramble',
};
