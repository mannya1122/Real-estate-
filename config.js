/* =============================================================================
   RealEstateCRM — Configuration
   -----------------------------------------------------------------------------
   This is the ONLY file you must edit before deploying. Fill in your Google
   OAuth Client ID below, then read README.md for the step-by-step setup.

   Get your Client ID from:
     https://console.cloud.google.com/apis/credentials
   (Create an OAuth 2.0 Client ID of type "Web application".)
   ============================================================================= */

const APP_CONFIG = {
  // Your Google OAuth 2.0 Client ID (Web application type).
  // Looks like: 123456789-abcdefg.apps.googleusercontent.com
  CLIENT_ID: "YOUR_CLIENT_ID.apps.googleusercontent.com",

  // Drive API scope. This app needs to create/read/update files in the user's
  // Drive. drive.file scopes to files the app creates (safest); use
  // https://www.googleapis.com/auth/drive if you also want to pick an existing
  // folder, but drive.file is recommended.
  SCOPE: "https://www.googleapis.com/auth/drive.file",

  // Name of the folder this app creates in Google Drive to hold all data.
  // All JSON data files live inside this single folder.
  DRIVE_FOLDER_NAME: "RealEstateCRM",

  // File names inside the drive folder.
  FILES: {
    CLIENTS: "clients.json",
    PROPERTIES: "properties.json",
    ASSIGNMENTS: "assignments.json" // clientId -> [propertyId,...]
  },

  // Broker email addresses. Anyone signed in with one of these emails is
  // treated as the broker (full access). Everyone else lands in Client mode.
  // Put YOUR email here.
  BROKER_EMAILS: [
    "you@example.com"
  ]
};

window.APP_CONFIG = APP_CONFIG;
