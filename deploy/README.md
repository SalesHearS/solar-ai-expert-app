# Official (Spark) deployment

`firebase.web.json` here holds the Firebase **web** config of the company's project (public values that every
browser receives; not a secret). When it exists, `.github/workflows/deploy-spark.yml` builds the app for the free
Spark plan and deploys Firestore rules (`firestore.spark.rules`), indexes and Hosting with the
`FIREBASE_SERVICE_ACCOUNT` repository secret, then invites `OWNER_EMAIL` (secret) as the first admin.

Expected shape:

```json
{ "apiKey": "…", "authDomain": "<project>.firebaseapp.com", "projectId": "<project>", "storageBucket": "<project>.firebasestorage.app", "messagingSenderId": "…", "appId": "…" }
```

Never put the service-account JSON in this folder or anywhere in the repository.
